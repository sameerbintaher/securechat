// Everything the server does with messages. It only ever sees ciphertext and delivery bookkeeping.
import { areFriends, touched, forgetTouched } from './friends.js';
import { clearingLater } from './notices.js';
import { isKept } from './keep.js';
import { z } from 'zod';
import { User, Session, Message, File, Report, Notice } from './models.js';
import { verifyEnvelope } from '../shared/crypto.js';

export const TIMERS = [0, 30, 300, 3600, 86400, 604800];
export const MONTH = 30 * 86400_000;
// Nothing is kept longer than a day. A shorter disappearing timer still applies.
const DAY = 86400;
export const expiry = (from, ttl) => new Date(from + Math.min(ttl || DAY, DAY) * 1000);

const username = z.string().regex(/^[a-z0-9_]{3,24}$/);
const text = (max) => z.string().max(max).regex(/^[A-Za-z0-9+/]+={0,2}$/);
const b64 = (bytes) => z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/)
  .refine((s) => Buffer.from(s, 'base64').length === bytes);
export const Envelope = z.strictObject({
  v: z.literal(1), id: text(24), from: username, to: username, ts: z.number().int(),
  nonce: b64(24), ct: text(24000),
  keys: z.strictObject({ from: b64(80), to: b64(80) }), sig: b64(64),
});
const Meta = z.strictObject({
  ttl: z.number().refine((n) => TIMERS.includes(n)).optional(),
  once: z.boolean().optional(), later: z.boolean().optional(),
  quiet: z.boolean().optional(), // edits, reactions and pins: nothing new to announce
});
const Ids = z.array(text(24)).min(1).max(200);

const between = (a, b) => ({ $or: [{ from: a, to: b }, { from: b, to: a }] });
// Not expired, not hidden by this person, and not a message still waiting for its scheduled time.
const visibleTo = (me) => ({
  hiddenFor: { $ne: me }, deliverAt: null,
  $and: [{ $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] }],
});

function wire(m, me) {
  const { _id, hiddenFor, starredBy, expiresAt, deliverAt, daily, seenAt, quiet, ...e } = m; // seenAt is the reader's secret
  return {
    ...e, starred: !!starredBy?.includes(me), scheduled: !!deliverAt,
    expiresAt: expiresAt ? +expiresAt : null,
    deliveredAt: e.deliveredAt || null, readAt: e.readAt || null,
  };
}
// The signed fields only, as the recipient's browser expects them.
const envelopeOf = ({ v, id, from, to, ts, nonce, ct, keys, sig, once, expiresAt }) =>
  ({ v, id, from, to, ts, nonce, ct, keys, sig, once: !!once, expiresAt: expiresAt ? +expiresAt : null });

export function messageRoutes(api, { auth, adminOnly, getIo }) {
  // Clears a chat for both people: every message, scheduled and saved ones too, and every file between them.
  // Reports already sent to the admin stay, so that nobody can wipe the evidence against themselves.
  api.delete('/messages/:peer', auth, async (req, res) => {
    const peer = username.parse(req.params.peer);
    if (peer === req.user || !await areFriends(req.user, peer)) return res.status(404).json({ error: 'not found' });
    await Message.deleteMany(between(req.user, peer));
    await forgetTouched(req.user, peer);
    // Nothing is left to disappear, so the notices waiting for that go too.
    await Notice.deleteMany({ kind: 'cleared', at: { $gt: new Date() }, $or: [{ username: req.user, peer }, { username: peer, peer: req.user }] });
    const files = { $or: [{ owner: req.user, recipient: peer }, { owner: peer, recipient: req.user }] };
    const sizes = await File.aggregate([{ $match: files }, { $group: { _id: '$owner', size: { $sum: { $binarySize: '$data' } } } }]);
    await File.deleteMany(files);
    for (const { _id, size } of sizes) await User.updateOne({ username: _id }, { $inc: { storageUsed: -size } });
    getIo().to(`user:${req.user}`).emit('cleared', { peer });
    getIo().to(`user:${peer}`).emit('cleared', { peer: req.user });
    res.json({ ok: true });
  });

  api.get('/messages/:peer', auth, async (req, res) => {
    const peer = username.parse(req.params.peer);
    const v = visibleTo(req.user);
    const list = await Message.find({ ...v, $and: [...v.$and, between(req.user, peer)] }).sort({ ts: -1 }).limit(500).lean();
    res.json(list.reverse().map((m) => wire(m, req.user)));
  });

  api.get('/scheduled/:peer', auth, async (req, res) => {
    const peer = username.parse(req.params.peer);
    const list = await Message.find({ from: req.user, to: peer, deliverAt: { $ne: null } }).sort({ ts: 1 }).limit(50).lean();
    res.json(list.map((m) => wire(m, req.user)));
  });

  api.get('/starred', auth, async (req, res) => {
    const v = visibleTo(req.user);
    const list = await Message.find({ ...v, starredBy: req.user }).sort({ ts: -1 }).limit(200).lean();
    res.json(list.map((m) => wire(m, req.user)));
  });

  api.delete('/files/:id', auth, async (req, res) => {
    const id = z.string().regex(/^[\w-]{24}$/).parse(req.params.id);
    // The recipient may delete a view-once file after opening it.
    const f = await File.findOneAndDelete({ fileId: id, $or: [{ owner: req.user }, { recipient: req.user, once: true }] });
    if (f) await User.updateOne({ username: f.owner }, { $inc: { storageUsed: -f.data.length } });
    res.json({ ok: true });
  });

  // A report carries the text the reporter chose to reveal. The server cannot check it against the ciphertext.
  api.post('/reports', auth, async (req, res) => {
    const body = z.strictObject({ messageId: text(24), reason: z.string().max(300), text: z.string().max(2000) }).parse(req.body);
    const m = await Message.findOne({ id: body.messageId, to: req.user }).lean();
    if (!m) return res.status(404).json({ error: 'no such message' });
    await Report.updateOne({ reporter: req.user, messageId: m.id }, { ...body, author: m.from }, { upsert: true });
    res.json({ ok: true });
  });
  api.get('/admin/reports', auth, adminOnly, async (req, res) => {
    res.json(await Report.find().sort({ createdAt: -1 }).limit(100).lean());
  });
  api.delete('/admin/reports/:id', auth, adminOnly, async (req, res) => {
    await Report.deleteOne({ _id: z.string().regex(/^[a-f0-9]{24}$/).parse(req.params.id) });
    res.json({ ok: true });
  });
}

// How many new messages each person has sent you since you last opened their chat.
export async function unreadCounts(me) {
  const rows = await Message.aggregate([
    { $match: { to: me, quiet: false, seenAt: null, deliverAt: null, hiddenFor: { $ne: me }, $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] } },
    { $group: { _id: '$from', count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [r._id, r.count]));
}

export function messageSocket(io, socket, notify) {
  const me = socket.data.username;
  let windowStart = Date.now(), count = 0;

  // Every event is rate limited, needs a live session, and answers through the callback.
  const on = (event, handler) => socket.on(event, async (...args) => {
    const ack = typeof args.at(-1) === 'function' ? args.pop() : null;
    if (!ack) return;
    try {
      if (Date.now() - windowStart > 10_000) { windowStart = Date.now(); count = 0; }
      if (++count > 60) return ack({ error: 'slow down' });
      if (!await Session.exists({ _id: socket.data.sessionId, expiresAt: { $gt: new Date() } })) {
        ack({ error: 'session expired' });
        return socket.disconnect(true);
      }
      ack(await handler(...args) || { ok: true });
    } catch {
      ack({ error: 'rejected' });
    }
  });

  on('send', async (raw, rawMeta) => {
    const e = Envelope.parse(raw);
    const meta = Meta.parse(rawMeta || {});
    const ahead = e.ts - Date.now();
    const onTime = meta.later ? ahead > 0 && ahead <= MONTH : Math.abs(ahead) <= 5 * 60_000;
    const sender = await User.findOne({ username: me }).lean();
    if (e.from !== me || e.to === me || !onTime || !sender || !verifyEnvelope(e, sender.signPublic)
) return { error: 'rejected (check your clock)' };
    if (!await areFriends(me, e.to)) return { error: 'you are not friends' };
    // A short timer always applies. Otherwise the message lasts a day, unless both chose to keep the chat.
    const daily = !meta.ttl || meta.ttl >= DAY;
    const kept = daily && await isKept(me, e.to);
    const expiresAt = kept ? null : expiry(e.ts, meta.ttl); // a scheduled message counts from when it is delivered
    await Message.create({
      ...e, once: !!meta.once, quiet: !!meta.quiet,
      deliverAt: meta.later ? new Date(e.ts) : null,
      expiresAt, daily: daily && !kept,
    });
    // Only the daily clearing is worth announcing, not short timers, edits or reactions.
    if (!meta.ttl && !meta.quiet && !kept) await clearingLater(me, e.to, expiresAt);
    if (!meta.later) {
      if (!meta.quiet) await touched(me, e.to, e.ts);
      io.to([`user:${e.to}`, `user:${me}`]).emit('message', envelopeOf({ ...e, once: meta.once, expiresAt }));
      if (!meta.quiet) notify(io, e.to, me);
    }
  });

  on('delete', async (raw) => {
    const { ids, scope } = z.strictObject({ ids: Ids, scope: z.enum(['me', 'all']) }).parse(raw);
    const found = await Message.find({ id: { $in: ids }, $or: [{ from: me }, { to: me }] }).lean();
    if (scope === 'me') {
      await Message.updateMany({ id: { $in: found.map((m) => m.id) } }, { $addToSet: { hiddenFor: me } });
      io.to(`user:${me}`).emit('deleted', { ids: found.map((m) => m.id) });
      return;
    }
    // Only the author deletes for everyone. A view-once message is also removed by the person who opened it.
    const allowed = found.filter((m) => m.from === me || (m.to === me && m.once));
    if (allowed.length !== ids.length) return { error: 'you can only delete your own messages for everyone' };
    await Message.deleteMany({ id: { $in: ids } });
    for (const m of allowed) io.to(m.deliverAt ? [`user:${m.from}`] : [`user:${m.from}`, `user:${m.to}`]).emit('deleted', { ids: [m.id] });
  });

  // Only you are told; the sender learns nothing from this.
  on('seen', async (raw) => {
    const peer = username.parse(raw);
    const { modifiedCount } = await Message.updateMany({ from: peer, to: me, seenAt: null, deliverAt: null }, { seenAt: new Date() });
    if (modifiedCount) socket.to(`user:${me}`).emit('seen');
  });

  on('delivered', async (raw) => {
    const ids = Ids.parse(raw);
    const found = await Message.find({ id: { $in: ids }, to: me, deliveredAt: null }).lean();
    await mark(found, { deliveredAt: new Date() });
  });

  on('read', async (raw) => {
    const peer = username.parse(raw);
    const found = await Message.find({ from: peer, to: me, readAt: null, deliverAt: null }).limit(500).lean();
    const now = new Date();
    await mark(found, { deliveredAt: now, readAt: now });
  });

  async function mark(all, change) {
    // Someone you are no longer friends with learns nothing more about you.
    const friends = new Set();
    for (const from of new Set(all.map((m) => m.from))) if (await areFriends(me, from)) friends.add(from);
    const found = all.filter((m) => friends.has(m.from));
    if (!found.length) return;
    await Message.updateMany({ id: { $in: found.map((m) => m.id) } }, change);
    for (const from of new Set(found.map((m) => m.from))) {
      io.to(`user:${from}`).emit('status', { ids: found.filter((m) => m.from === from).map((m) => m.id), ...change });
    }
  }

  on('star', async (raw) => {
    const { ids, on: starred } = z.strictObject({ ids: Ids, on: z.boolean() }).parse(raw);
    await Message.updateMany({ id: { $in: ids }, $or: [{ from: me }, { to: me }] },
      starred ? { $addToSet: { starredBy: me } } : { $pull: { starredBy: me } });
  });
}

// Scheduled messages were encrypted and signed when written; the server only holds them until their time.
export async function deliverDue(io, notify) {
  for (;;) {
    const m = await Message.findOneAndUpdate({ deliverAt: { $ne: null, $lte: new Date() } }, { deliverAt: null }).lean();
    if (!m) return;
    if (!await areFriends(m.from, m.to)) {
      await Message.deleteOne({ _id: m._id });
      io.to(`user:${m.from}`).emit('deleted', { ids: [m.id] });
      continue;
    }
    if (!m.quiet) await touched(m.from, m.to, m.ts);
    io.to([`user:${m.to}`, `user:${m.from}`]).emit('message', envelopeOf(m));
    notify(io, m.to, m.from);
  }
}
