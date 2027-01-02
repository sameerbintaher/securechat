// The notification center. A notice says who it concerns and what happened, never what was said.
import { areFriends } from './friends.js';
import { Notice } from './models.js';

const HOUR = 3600_000;

// One notice per chat per hour of messages, shown once the whole hour's worth has disappeared.
export async function clearingLater(a, b, expiresAt) {
  const at = new Date(Math.ceil(expiresAt.getTime() / HOUR) * HOUR);
  for (const [username, peer] of [[a, b], [b, a]]) {
    await Notice.updateOne({ username, peer, kind: 'cleared', at }, { $setOnInsert: { sent: false, read: false } }, { upsert: true });
  }
}

export const accepted = (username, peer) => Notice.create({ username, peer, kind: 'accepted', at: new Date() });

// News about keeping a chat. Only the latest is kept, so switching back and forth cannot pile them up.
export const untell = (username, peer, ...kinds) => Notice.deleteMany({ username, peer, kind: { $in: kinds } });
export async function tell(username, peer, kind) {
  await untell(username, peer, 'keep', 'kept', 'unkept');
  await Notice.create({ username, peer, kind, at: new Date() });
}

export async function announceDue(io, notify) {
  for (;;) {
    const n = await Notice.findOneAndUpdate({ sent: false, at: { $lte: new Date() } }, { sent: true }).lean();
    if (!n) return;
    if (!await areFriends(n.username, n.peer)) { await Notice.deleteOne({ _id: n._id }); continue; }
    io.to(`user:${n.username}`).emit('notices', { fresh: true });
    notify(io, n.username, n.peer, n.kind);
  }
}

export function noticeRoutes(api, { auth, getIo }) {
  const due = (me) => ({ username: me, at: { $lte: new Date() } });
  api.get('/notices', auth, async (req, res) => {
    const list = await Notice.find(due(req.user)).sort({ at: -1 }).limit(50).lean();
    res.json(list.map((n) => ({ id: String(n._id), peer: n.peer, kind: n.kind, at: +n.at, read: n.read })));
  });
  api.post('/notices/read', auth, async (req, res) => {
    await Notice.updateMany(due(req.user), { read: true });
    getIo().to(`user:${req.user}`).emit('notices', {});
    res.json({ ok: true });
  });
  api.delete('/notices', auth, async (req, res) => {
    await Notice.deleteMany(due(req.user));
    getIo().to(`user:${req.user}`).emit('notices', {});
    res.json({ ok: true });
  });
}
