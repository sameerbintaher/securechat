// Who is here, on what, and what they are doing. Held in memory on the open sockets; nothing here is stored except last seen.
import { z } from 'zod';
import { User, Session } from './models.js';
import { presence } from './profiles.js';
import { areFriends, circle } from './friends.js';

const Activity = z.strictObject({ to: z.string().regex(/^[a-z0-9_]{3,24}$/), kind: z.enum(['typing', 'uploading', 'none']) });

const socketsOf = (io, username) => [...io.sockets.adapter.rooms.get(`user:${username}`) || []]
  .map((id) => io.sockets.sockets.get(id)).filter(Boolean);

export function presenceSocket(io, socket) {
  const me = socket.data.username;
  socket.data.device = socket.handshake.auth?.device === 'phone' ? 'phone' : 'computer';
  socket.data.idle = false;
  // Which push address belongs to this open window, so that it is not also sent a notification.
  const address = (v) => (typeof v === 'string' && v.length <= 600 ? v : null);
  socket.data.push = address(socket.handshake.auth?.push);

  // One announcement at a time, so an older one can never overwrite a newer one.
  let queue = Promise.resolve();
  const announce = (changes) => (queue = queue.then(() => publish(changes)));
  const publish = async (changes = {}) => {
    try {
      // Your own devices see each other even when you hide your status from everyone else.
      io.to(`user:${me}`).emit('devices', socketsOf(io, me).map((s) => ({ id: s.id, device: s.data.device, idle: s.data.idle })));
      const u = await User.findOneAndUpdate({ username: me }, changes, { returnDocument: 'after' }).lean();
      if (u) io.to(await circle(me)).emit('presence', { username: me, ...presence(io, u) });
    } catch { /* the server is shutting down */ }
  };

  let windowStart = Date.now(), count = 0;
  const on = (event, handler) => socket.on(event, async (raw) => {
    try {
      if (Date.now() - windowStart > 10_000) { windowStart = Date.now(); count = 0; }
      if (++count > 40) return;
      if (!await Session.exists({ _id: socket.data.sessionId, expiresAt: { $gt: new Date() } })) return socket.disconnect(true);
      await handler(raw);
    } catch { /* a malformed signal is simply dropped */ }
  });

  on('idle', async (raw) => {
    const idle = z.boolean().parse(raw);
    if (idle === socket.data.idle) return;
    socket.data.idle = idle;
    await announce();
  });

  on('push', async (raw) => { socket.data.push = address(raw); });

  on('activity', async (raw) => {
    const { to, kind } = Activity.parse(raw);
    const u = await User.findOne({ username: me }).lean();
    if (to !== me && u && u.profile?.showPresence !== false && await areFriends(me, to)) io.to(`user:${to}`).emit('activity', { from: me, kind });
  });

  announce();
  socket.on('disconnect', () => announce(socketsOf(io, me).length ? {} : { lastSeen: new Date() }));
}
