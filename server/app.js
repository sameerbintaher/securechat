import crypto from 'node:crypto';
import http from 'node:http';
import express from 'express';
import helmet from 'helmet';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { parseCookie } from 'cookie';
import { Server } from 'socket.io';
import { z } from 'zod';
import sodium from 'libsodium-wrappers-sumo';
import { User, Session, Invite, Message, File } from './models.js';
import { token, sha256, hashAuth, equal, fakeSalt } from './security.js';
import { verifyEnvelope } from '../shared/crypto.js';
import { createInvite, removeAccount } from './accounts.js';

export const MAX_FILE = 10 * 1024 * 1024;
const QUOTA = 200 * 1024 * 1024;
const SESSION_MS = 12 * 60 * 60 * 1000;

const username = z.string().regex(/^[a-z0-9_]{3,24}$/);
const b64 = (bytes) => z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/)
  .refine((s) => Buffer.from(s, 'base64').length === bytes);
const text = (max) => z.string().max(max).regex(/^[A-Za-z0-9+/]+={0,2}$/);

const Register = z.strictObject({
  username, invite: z.string().max(100), salt: b64(16), authKey: b64(32),
  signPublic: b64(32), boxPublic: b64(32),
  keyBundle: z.strictObject({ nonce: b64(24), ct: text(600) }),
});
const Login = z.strictObject({ username, authKey: b64(32) });
const Envelope = z.strictObject({
  v: z.literal(1), id: text(24), from: username, to: username, ts: z.number().int(),
  nonce: b64(24), ct: text(24000),
  keys: z.strictObject({ from: b64(80), to: b64(80) }), sig: b64(64),
});

const publicUser = (u) => ({ username: u.username, signPublic: u.signPublic, boxPublic: u.boxPublic });

export async function createServer({ origin, secret, production = false, staticDir, authLimit = 20, clientIpHeader, adminUsername }) {
  await sodium.ready;
  const app = express();
  const server = http.createServer(app);
  const cookieName = production ? '__Host-sid' : 'sid';
  const cookieOptions = { httpOnly: true, secure: production, sameSite: 'strict', path: '/' };

  app.disable('x-powered-by');
  if (production) app.set('trust proxy', 1); // exactly one proxy (Caddy)
  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'none'"],
        scriptSrc: ["'self'", "'wasm-unsafe-eval'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'blob:'],
        connectSrc: ["'self'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    referrerPolicy: { policy: 'no-referrer' },
  }));

  const api = express.Router();
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    // CSRF defence on top of SameSite=Strict
    if (req.method !== 'GET' && req.get('origin') !== origin) return res.status(403).json({ error: 'bad origin' });
    next();
  });
  // clientIpHeader: set only when a proxy we trust always overwrites that header with the visitor's address.
  const keyGenerator = (req) => ipKeyGenerator((clientIpHeader && req.get(clientIpHeader)) || req.ip);
  api.use(rateLimit({ windowMs: 60_000, limit: 300, keyGenerator }));
  api.use(express.json({ limit: '16kb' }));
  const authLimiter = rateLimit({ windowMs: 15 * 60_000, limit: authLimit, keyGenerator });

  async function sessionFrom(cookieHeader) {
    const raw = parseCookie(cookieHeader || '')[cookieName];
    if (!raw) return null;
    return Session.findOne({ tokenHash: sha256(raw), expiresAt: { $gt: new Date() } }).lean();
  }
  const auth = async (req, res, next) => {
    const s = await sessionFrom(req.headers.cookie);
    if (!s) return res.status(401).json({ error: 'not signed in' });
    req.user = s.username;
    req.session = s;
    next();
  };
  const isAdmin = (name) => !!adminUsername && name === adminUsername;
  const adminOnly = (req, res, next) => isAdmin(req.user) ? next() : res.status(403).json({ error: 'not allowed' });
  async function startSession(res, user) {
    const raw = token();
    await Session.create({ tokenHash: sha256(raw), username: user.username, expiresAt: new Date(Date.now() + SESSION_MS) });
    res.cookie(cookieName, raw, { ...cookieOptions, maxAge: SESSION_MS });
    res.json({ username: user.username, keyBundle: user.keyBundle, admin: isAdmin(user.username) });
  }

  api.get('/salt', authLimiter, async (req, res) => {
    const name = username.parse(req.query.username);
    const u = await User.findOne({ username: name }).lean();
    res.json({ salt: u ? u.salt : fakeSalt(secret, name) });
  });

  api.post('/register', authLimiter, async (req, res) => {
    const { invite, authKey, ...fields } = Register.parse(req.body);
    const claimed = await Invite.findOneAndUpdate(
      { codeHash: sha256(invite), used: false, expiresAt: { $gt: new Date() } }, { used: true });
    if (!claimed) return res.status(403).json({ error: 'invalid or used invite' });
    try {
      const authSalt = crypto.randomBytes(16);
      const user = await User.create({ ...fields, authSalt, authHash: await hashAuth(authKey, authSalt) });
      await startSession(res, user);
    } catch (err) {
      await Invite.updateOne({ _id: claimed._id }, { used: false });
      if (err.code === 11000) return res.status(409).json({ error: 'username taken' });
      throw err;
    }
  });

  api.post('/login', authLimiter, async (req, res) => {
    const body = Login.parse(req.body);
    const u = await User.findOne({ username: body.username });
    const hash = await hashAuth(body.authKey, u ? u.authSalt : Buffer.alloc(16));
    if (!u || !equal(hash, u.authHash)) return res.status(401).json({ error: 'wrong username or password' });
    await startSession(res, u);
  });

  api.post('/logout', auth, async (req, res) => {
    await Session.deleteOne({ _id: req.session._id });
    io.in(`session:${req.session.tokenHash}`).disconnectSockets(true);
    res.clearCookie(cookieName, cookieOptions).json({ ok: true });
  });

  api.get('/users', auth, async (req, res) => {
    const users = await User.find({ username: { $ne: req.user } }).sort({ username: 1 }).limit(200).lean();
    res.json(users.map(publicUser));
  });

  api.post('/admin/invites', auth, adminOnly, async (req, res) => {
    res.json({ code: await createInvite() });
  });

  api.get('/admin/users', auth, adminOnly, async (req, res) => {
    const users = await User.find().sort({ username: 1 }).select('username').lean();
    res.json(users.map((u) => ({ username: u.username, admin: isAdmin(u.username) })));
  });

  api.delete('/admin/users/:username', auth, adminOnly, async (req, res) => {
    const name = username.parse(req.params.username);
    if (name === req.user) return res.status(400).json({ error: 'you cannot remove yourself' });
    if (!await removeAccount(name)) return res.status(404).json({ error: 'no such user' });
    io.in(`user:${name}`).disconnectSockets(true);
    res.json({ ok: true });
  });

  api.get('/messages/:peer', auth, async (req, res) => {
    const peer = username.parse(req.params.peer);
    const list = await Message.find({ $or: [{ from: req.user, to: peer }, { from: peer, to: req.user }] })
      .sort({ ts: -1 }).limit(200).select('-_id').lean();
    res.json(list.reverse());
  });

  api.post('/files', auth, express.raw({ type: 'application/octet-stream', limit: MAX_FILE + 64 }), async (req, res) => {
    const recipient = username.parse(req.query.to);
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'empty file' });
    if (!await User.exists({ username: recipient })) return res.status(404).json({ error: 'no such user' });
    const size = req.body.length;
    const ok = await User.findOneAndUpdate(
      { username: req.user, storageUsed: { $lte: QUOTA - size } }, { $inc: { storageUsed: size } });
    if (!ok) return res.status(413).json({ error: 'storage quota reached' });
    const fileId = token(18);
    await File.create({ fileId, owner: req.user, recipient, data: req.body });
    res.json({ fileId });
  });

  api.get('/files/:id', auth, async (req, res) => {
    const id = z.string().regex(/^[\w-]{24}$/).parse(req.params.id);
    const f = await File.findOne({ fileId: id, $or: [{ owner: req.user }, { recipient: req.user }] });
    if (!f) return res.status(404).json({ error: 'not found' });
    res.type('application/octet-stream').set('Content-Disposition', 'attachment').send(f.data);
  });

  api.use((req, res) => res.status(404).json({ error: 'not found' }));
  app.use('/api', api);
  if (staticDir) app.use(express.static(staticDir));
  app.use((err, req, res, next) => {
    const status = err instanceof z.ZodError ? 400 : err.status || 500;
    if (status === 500) console.error(err);
    res.status(status).json({ error: status === 500 ? 'server error' : 'bad request' });
  });

  const io = new Server(server, {
    maxHttpBufferSize: 64 * 1024,
    allowRequest: (req, cb) => {
      // Browsers omit Origin on same-origin polling GETs, but always send Sec-Fetch-Site.
      const o = req.headers.origin;
      cb(null, o ? o === origin : req.headers['sec-fetch-site'] === 'same-origin');
    },
  });
  io.use(async (socket, next) => {
    const s = await sessionFrom(socket.request.headers.cookie);
    if (!s) return next(new Error('not signed in'));
    socket.data = { username: s.username, sessionId: s._id, tokenHash: s.tokenHash };
    next();
  });
  io.on('connection', (socket) => {
    const me = socket.data.username;
    socket.join([`user:${me}`, `session:${socket.data.tokenHash}`]);
    let windowStart = Date.now(), count = 0;

    socket.on('send', async (raw, ack) => {
      if (typeof ack !== 'function') return;
      try {
        if (Date.now() - windowStart > 10_000) { windowStart = Date.now(); count = 0; }
        if (++count > 30) return ack({ error: 'slow down' });
        if (!await Session.exists({ _id: socket.data.sessionId, expiresAt: { $gt: new Date() } })) {
          ack({ error: 'session expired' });
          return socket.disconnect(true);
        }
        const e = Envelope.parse(raw);
        const sender = await User.findOne({ username: me }).lean();
        if (e.from !== me || e.to === me || Math.abs(Date.now() - e.ts) > 5 * 60_000
          || !sender || !verifyEnvelope(e, sender.signPublic)
          || !await User.exists({ username: e.to })) return ack({ error: 'rejected (check your clock)' });
        await Message.create(e);
        io.to([`user:${e.to}`, `user:${me}`]).emit('message', e);
        ack({ ok: true });
      } catch {
        ack({ error: 'rejected' });
      }
    });
  });

  await Promise.all([User, Session, Invite, Message, File].map((m) => m.init()));
  return { app, server, io };
}
