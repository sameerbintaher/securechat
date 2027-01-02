// Call set-up. The server passes along sealed, signed notes and never touches the audio or video,
// which travel between the two devices (or through a relay that only sees scrambled packets).
import { z } from 'zod';
import { User, Session, Notice } from './models.js';
import { areFriends, touched } from './friends.js';
import { Envelope } from './messages.js';
import { verifyEnvelope } from '../shared/crypto.js';

const Meta = z.strictObject({ kind: z.enum(['offer', 'answer', 'end']) });
const RING_MS = 45_000;

export function callDesk(io, notify) {
  const ringing = new Map(); // "caller|callee" -> the offer, while nobody has picked up
  const key = (from, to) => `${from}|${to}`;

  async function missed(from, to) {
    await Notice.create({ username: to, peer: from, kind: 'missed', at: new Date(), sent: true, read: false });
    io.to(`user:${to}`).emit('notices', {});
    notify(io, to, from, 'missed');
  }
  function stop(from, to) {
    const call = ringing.get(key(from, to));
    if (!call) return false;
    clearTimeout(call.timer);
    return ringing.delete(key(from, to));
  }

  function connect(socket) {
    const me = socket.data.username;
    let windowStart = Date.now(), count = 0;

    // Someone who opens the app from the notification still finds the phone ringing.
    for (const [pair, call] of ringing) if (pair.endsWith('|' + me)) socket.emit('call', call.envelope);

    socket.on('call', async (raw, rawMeta, ack) => {
      if (typeof ack !== 'function') return;
      try {
        if (Date.now() - windowStart > 10_000) { windowStart = Date.now(); count = 0; }
        if (++count > 30) return ack({ error: 'slow down' });
        if (!await Session.exists({ _id: socket.data.sessionId, expiresAt: { $gt: new Date() } })) return socket.disconnect(true);
        const e = Envelope.parse(raw);
        const { kind } = Meta.parse(rawMeta);
        const sender = await User.findOne({ username: me }).lean();
        if (e.from !== me || e.to === me || Math.abs(e.ts - Date.now()) > 5 * 60_000 || !sender || !verifyEnvelope(e, sender.signPublic)) return ack({ error: 'rejected (check your clock)' });
        if (!await areFriends(me, e.to)) return ack({ error: 'you are not friends' });

        if (kind === 'offer') {
          await touched(me, e.to, e.ts);
          const callee = await User.findOne({ username: e.to }).lean();
          if (callee.availability === 'dnd') { await missed(me, e.to); return ack({ error: 'dnd' }); }
          stop(me, e.to);
          const timer = setTimeout(() => { ringing.delete(key(me, e.to)); missed(me, e.to).catch(() => {}); }, RING_MS);
          timer.unref();
          ringing.set(key(me, e.to), { envelope: e, timer });
          notify(io, e.to, me, 'call');
        } else if (kind === 'answer') {
          stop(e.to, me);
        } else if (stop(me, e.to)) {
          await missed(me, e.to); // the caller gave up before anyone answered
        } else {
          stop(e.to, me);
        }
        io.to(`user:${e.to}`).emit('call', e);
        // Your other devices stop ringing once one of them has dealt with it.
        if (kind !== 'offer') socket.to(`user:${me}`).emit('call-taken', { peer: e.to });
        ack({ ok: true });
      } catch { ack({ error: 'rejected' }); }
    });
  }

  return { connect };
}
