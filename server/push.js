// Web push. The server knows who a message is from and for, never what it says, so that is all a notification carries.
import crypto from 'node:crypto';
import { z } from 'zod';
import { sendNotification } from 'web-push';
import { User, PushSub } from './models.js';
import { chatNames } from './friends.js';

// The server posts to whatever address a browser gives it, so only the real push services are accepted.
const HOSTS = /(^|\.)(fcm\.googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;
const endpoint = z.url({ protocol: /^https$/ }).max(600).refine((u) => { const url = new URL(u); return HOSTS.test(url.hostname) && !url.port; });
const key = z.string().regex(/^[\w-]{10,120}={0,2}$/);
const Subscription = z.strictObject({ endpoint, keys: z.strictObject({ p256dh: key, auth: key }) });

// Derived from SERVER_SECRET so that there is nothing new to configure.
export function vapidKeys(secret) {
  const privateKey = crypto.createHmac('sha256', secret).update('vapid').digest();
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.setPrivateKey(privateKey);
  return { publicKey: ecdh.getPublicKey().toString('base64url'), privateKey: privateKey.toString('base64url') };
}

export function createPush({ secret, origin, send = sendNotification }) {
  const keys = vapidKeys(secret);
  const vapidDetails = { subject: origin.startsWith('https:') ? origin : 'mailto:admin@example.com', ...keys };

  function routes(api, { auth }) {
    api.get('/push/key', auth, (req, res) => res.json({ key: keys.publicKey }));

    api.put('/push', auth, async (req, res) => {
      const { endpoint: address, keys: k } = Subscription.parse(req.body);
      await PushSub.updateOne({ endpoint: address }, { username: req.user, ...k }, { upsert: true });
      const extra = await PushSub.find({ username: req.user }).sort({ updatedAt: -1 }).skip(10).select('_id').lean();
      if (extra.length) await PushSub.deleteMany({ _id: { $in: extra.map((s) => s._id) } });
      res.json({ ok: true });
    });

    api.delete('/push', auth, async (req, res) => {
      const { endpoint: address } = z.strictObject({ endpoint }).parse(req.body);
      await PushSub.deleteOne({ endpoint: address, username: req.user });
      res.json({ ok: true });
    });
  }

  async function notify(io, to, from, kind) {
    try {
      const [recipient, sender] = await Promise.all([to, from].map((username) => User.findOne({ username }).lean()));
      if (!recipient || recipient.availability === 'dnd') return;
      // A device with the app open and in use plays its own sound instead.
      const busy = new Set([...io.sockets.adapter.rooms.get(`user:${to}`) || []]
        .map((id) => io.sockets.sockets.get(id)).filter((s) => s && !s.data.idle).map((s) => s.data.push));
      const payload = JSON.stringify({ from: (await chatNames(to)).get(from)?.nickname || sender?.profile?.displayName || from, peer: from, tag: kind === 'cleared' ? 'cleared-' + from : kind === 'call' || kind === 'missed' ? 'call-' + from : from, kind });
      for (const s of await PushSub.find({ username: to }).lean()) {
        if (busy.has(s.endpoint)) continue;
        send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { vapidDetails, TTL: kind === 'call' ? 45 : 86_400, urgency: 'high', timeout: 10_000 })
          // 404 and 410 mean the browser threw the subscription away.
          .catch((e) => (e.statusCode === 404 || e.statusCode === 410) && PushSub.deleteOne({ _id: s._id }).catch(() => {}));
      }
    } catch { /* a notification is never worth failing a message over */ }
  }

  return { routes, notify };
}
