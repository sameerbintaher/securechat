// Who may see and reach whom. Nothing about a member is shown to anyone who is not their friend.
import { rateLimit } from 'express-rate-limit';
import { accepted, tell, untell } from './notices.js';
import { isKept, hold, release } from './keep.js';
import { z } from 'zod';
import { User, Friendship, Message, Migration } from './models.js';

const Name = z.string().regex(/^[a-z0-9_]{3,24}$/);
const Body = z.strictObject({ username: Name });
export const pair = (x, y) => [x, y].sort().join('|');
const other = (f, me) => (f.a === me ? f.b : f.a);
const mine = (me) => ({ $or: [{ a: me }, { b: me }] });

export const areFriends = async (x, y) => !!await Friendship.exists({ pair: pair(x, y), state: 'friends' });
export const friendNames = async (me) => (await Friendship.find({ ...mine(me), state: 'friends' }).lean()).map((f) => other(f, me));
// The socket rooms allowed to hear about someone: their own devices and their friends'.
export const circle = async (me) => [me, ...await friendNames(me)].map((n) => `user:${n}`);
// What each side of a friendship is called in their chat, keyed by username. Nobody else sees it.
export const chatNames = async (me) => new Map((await Friendship.find({ ...mine(me), state: 'friends' }).lean())
  .map((f) => { const peer = other(f, me); const of = (n) => (Object.hasOwn(f.names || {}, n) ? f.names[n] : ''); return [peer, { lastAt: f.lastAt || 0, nickname: of(peer), myNickname: of(me), keepMine: !!f.keep?.includes(me), keepTheirs: !!f.keep?.includes(peer) }]; }));
// Only the time is kept, so a chat stays near the top after its messages have disappeared.
export const touched = (x, y, at) => Friendship.updateOne({ pair: pair(x, y) }, { $max: { lastAt: at } });
export const forgetTouched = (x, y) => Friendship.updateOne({ pair: pair(x, y) }, { $unset: { lastAt: 1 } });
export const askedBy = async (from, me) => !!await Friendship.exists({ pair: pair(from, me), state: 'pending', by: from });

const pairDoc = (x, y) => { const [a, b] = [x, y].sort(); return { pair: `${a}|${b}`, a, b }; };
// Only ever creates; an existing block or request is left as it is.
export const befriend = (x, y) => Friendship.updateOne({ pair: pair(x, y) },
  { $setOnInsert: { ...pairDoc(x, y), state: 'friends', blockedBy: [] } }, { upsert: true });

// Runs once, for accounts made before friends existed: people who have chatted stay connected, and everyone keeps the admin.
export async function migrateFriends(adminUsername) {
  if (await Migration.exists({ name: 'friends' })) return;
  const names = new Set((await User.find().select('username').lean()).map((u) => u.username));
  const chats = await Message.aggregate([{ $group: { _id: { from: '$from', to: '$to' } } }]);
  for (const { _id: { from, to } } of chats) if (from !== to && names.has(from) && names.has(to)) await befriend(from, to);
  if (names.has(adminUsername)) for (const name of names) if (name !== adminUsername) await befriend(adminUsername, name);
  await Migration.updateOne({ name: 'friends' }, {}, { upsert: true });
}

export function friendRoutes(api, { auth, getIo, notify }) {
  const changed = (...names) => getIo().to(names.map((n) => `user:${n}`)).emit('friends');
  const asking = rateLimit({ windowMs: 60 * 60_000, limit: 20, keyGenerator: (req) => req.user });

  api.get('/friends', auth, async (req, res) => {
    const all = await Friendship.find(mine(req.user)).lean();
    const from = all.filter((f) => f.state === 'pending' && f.by !== req.user).map((f) => f.by);
    const people = await User.find({ username: { $in: from } }).lean();
    res.json({
      // Requests you sent are not listed: that would reveal which usernames exist.
      incoming: people.map((u) => ({ username: u.username, displayName: u.profile?.displayName || '', avatar: u.avatarVersion || 0 })),
      blocked: all.filter((f) => f.blockedBy.includes(req.user)).map((f) => other(f, req.user)),
    });
  });

  // The answer is the same whether the name exists, is blocked or was already asked.
  api.post('/friends/request', auth, asking, async (req, res) => {
    const { username } = Body.parse(req.body);
    if (username === req.user) return res.status(400).json({ error: 'that is you' });
    if (await User.exists({ username })) {
      const existing = await Friendship.findOne({ pair: pair(req.user, username) }).lean();
      if (!existing) {
        if (await Friendship.countDocuments({ by: req.user, state: 'pending' }) < 50) {
          await Friendship.create({ ...pairDoc(req.user, username), state: 'pending', by: req.user });
          changed(username);
          notify(getIo(), username, req.user, 'request');
        }
      } else if (existing.state === 'pending' && existing.by === username) {
        // They had already asked you, so this is a yes.
        await Friendship.updateOne({ _id: existing._id }, { state: 'friends', $unset: { by: 1 } });
        changed(req.user, username);
        await accepted(username, req.user);
      }
    }
    res.json({ ok: true });
  });

  api.post('/friends/accept', auth, async (req, res) => {
    const { username } = Body.parse(req.body);
    const f = await Friendship.findOneAndUpdate({ pair: pair(req.user, username), state: 'pending', by: username },
      { state: 'friends', $unset: { by: 1 } });
    if (!f) return res.status(404).json({ error: 'no such request' });
    changed(req.user, username);
    await accepted(username, req.user);
    res.json({ ok: true });
  });

  api.put('/friends/:username/name', auth, async (req, res) => {
    const username = Name.parse(req.params.username);
    const { name } = z.strictObject({ name: z.string().trim().max(40).regex(/^[^\p{Cc}]*$/u) }).parse(req.body);
    const done = await Friendship.updateOne({ pair: pair(req.user, username), state: 'friends' },
      name ? { $set: { [`names.${username}`]: name } } : { $unset: { [`names.${username}`]: 1 } });
    if (!done.matchedCount || username === req.user) return res.status(404).json({ error: 'not found' });
    changed(req.user, username);
    res.json({ ok: true });
  });

  api.put('/friends/:username/keep', auth, async (req, res) => {
    const username = Name.parse(req.params.username);
    const { on } = z.strictObject({ on: z.boolean() }).parse(req.body);
    const before = await Friendship.findOneAndUpdate({ pair: pair(req.user, username), state: 'friends' },
      on ? { $addToSet: { keep: req.user } } : { $pull: { keep: req.user } }).lean();
    if (!before || username === req.user) return res.status(404).json({ error: 'not found' });
    const theirs = !!before.keep?.includes(username), mine = !!before.keep?.includes(req.user);
    if (on && !mine) {
      if (theirs) await hold(req.user, username);
      await tell(username, req.user, theirs ? 'kept' : 'keep');
    } else if (!on && mine) {
      if (theirs) { await release(req.user, username); await tell(username, req.user, 'unkept'); }
      else await untell(username, req.user, 'keep');
    }
    changed(req.user, username);
    getIo().to(`user:${req.user}`).emit('keep', { peer: username });
    getIo().to(`user:${username}`).emit('keep', { peer: req.user });
    res.json({ ok: true });
  });

  // Declines a request or removes a friend. It never lifts a block.
  api.delete('/friends/:username', auth, async (req, res) => {
    const username = Name.parse(req.params.username);
    if (await isKept(req.user, username)) await release(req.user, username);
    const gone = await Friendship.deleteOne({ pair: pair(req.user, username), state: { $ne: 'blocked' } });
    if (gone.deletedCount) changed(req.user, username);
    res.json({ ok: true });
  });

  api.post('/friends/block', auth, async (req, res) => {
    const { username } = Body.parse(req.body);
    if (await isKept(req.user, username)) await release(req.user, username);
    const done = await Friendship.updateOne({ pair: pair(req.user, username) },
      { state: 'blocked', $unset: { by: 1, keep: 1 }, $addToSet: { blockedBy: req.user } });
    if (done.matchedCount) changed(req.user, username);
    res.json({ ok: true });
  });

  api.delete('/friends/block/:username', auth, async (req, res) => {
    const key = pair(req.user, Name.parse(req.params.username));
    await Friendship.updateOne({ pair: key }, { $pull: { blockedBy: req.user } });
    await Friendship.deleteOne({ pair: key, state: 'blocked', blockedBy: { $size: 0 } }); // unblocked is not friends again
    changed(req.user);
    res.json({ ok: true });
  });
}
