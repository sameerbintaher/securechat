import crypto from 'node:crypto';
import http from 'node:http';
import express from 'express';
import helmet from 'helmet';
import { noticeRoutes, announceDue } from './notices.js';
import { isKept } from './keep.js';
import { callDesk } from './calls.js';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { parseCookie } from 'cookie';
import { Server } from 'socket.io';
import { z } from 'zod';
import sodium from 'libsodium-wrappers-sumo';
import { User, Session, Invite, Message, File, Photo, Report, PushSub, Friendship, Migration } from './models.js';
import { profileRoutes, card } from './profiles.js';
import { presenceSocket } from './presence.js';
import { createPush } from './push.js';
import { friendRoutes, friendNames, areFriends, befriend, migrateFriends, chatNames } from './friends.js';
import { token, sha256, hashAuth, equal, fakeSalt } from './security.js';
import { messageRoutes, messageSocket, deliverDue, TIMERS, MONTH, expiry, unreadCounts } from './messages.js';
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
export async function createServer({ origin, secret, production = false, staticDir, authLimit = 20, clientIpHeader, adminUsername, scheduleMs = 10_000, pushSend, turn }) {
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
        manifestSrc: ["'self'"],
        workerSrc: ["'self'"],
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
      // Only the admin creates invites, so a new member starts out as the admin's friend.
      if (adminUsername && user.username !== adminUsername && await User.exists({ username: adminUsername })) {
        await befriend(adminUsername, user.username);
        io.to(`user:${adminUsername}`).emit('friends');
      }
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

  // The key that unlocks what a remembered browser has stored. The server never receives the stored part.
  api.put('/remember', auth, async (req, res) => {
    const { key } = z.strictObject({ key: b64(32) }).parse(req.body);
    await Session.updateOne({ _id: req.session._id }, { deviceKey: key });
    res.json({ ok: true });
  });

  api.delete('/remember', auth, async (req, res) => {
    await Session.updateOne({ _id: req.session._id }, { $unset: { deviceKey: 1 } });
    res.json({ ok: true });
  });

  api.get('/resume', auth, (req, res) => {
    if (!req.session.deviceKey) return res.status(404).json({ error: 'not remembered' });
    res.json({ key: req.session.deviceKey, admin: isAdmin(req.user) });
  });

  api.get('/users', auth, async (req, res) => {
    const users = await User.find({ username: { $in: await friendNames(req.user) } }).sort({ username: 1 }).limit(200).lean();
    const [names, unread] = await Promise.all([chatNames(req.user), unreadCounts(req.user)]);
    res.json(users.map((u) => ({ ...card(io, u), ...names.get(u.username), unread: unread.get(u.username) || 0, signPublic: u.signPublic, boxPublic: u.boxPublic })));
  });

  profileRoutes(api, { auth, getIo: () => io });

  api.post('/admin/invites', auth, adminOnly, async (req, res) => {
    res.json({ code: await createInvite() });
  });

  api.get('/admin/users', auth, adminOnly, async (req, res) => {
    const users = await User.find().sort({ username: 1 }).select('username avatarVersion').lean();
    res.json(users.map((u) => ({ username: u.username, avatar: u.avatarVersion || 0, admin: isAdmin(u.username) })));
  });

  api.delete('/admin/users/:username', auth, adminOnly, async (req, res) => {
    const name = username.parse(req.params.username);
    if (name === req.user) return res.status(400).json({ error: 'you cannot remove yourself' });
    const friends = await friendNames(name);
    if (!await removeAccount(name)) return res.status(404).json({ error: 'no such user' });
    io.in(`user:${name}`).disconnectSockets(true);
    if (friends.length) io.to(friends.map((n) => `user:${n}`)).emit('friends');
    res.json({ ok: true });
  });

  const push = createPush({ secret, origin, send: pushSend });
  push.routes(api, { auth });
  friendRoutes(api, { auth, getIo: () => io, notify: push.notify });
  messageRoutes(api, { auth, adminOnly, getIo: () => io });
  noticeRoutes(api, { auth, getIo: () => io });
  // Free address discovery is enough on most networks; a relay (TURN) is needed on the strict ones.
  api.get('/ice', auth, (req, res) => res.json({ iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }, ...(turn?.urls ? [turn] : [])] }));

  api.post('/files', auth, express.raw({ type: 'application/octet-stream', limit: MAX_FILE + 64 }), async (req, res) => {
    const recipient = username.parse(req.query.to);
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'empty file' });
    if (!await areFriends(req.user, recipient)) return res.status(404).json({ error: 'no such user' });
    const size = req.body.length;
    const take = () => User.findOneAndUpdate(
      { username: req.user, storageUsed: { $lte: QUOTA - size } }, { $inc: { storageUsed: size } });
    let ok = await take();
    if (!ok) {
      // Files that expired on their own were never subtracted, so count what is really there.
      const [used] = await File.aggregate([
        { $match: { owner: req.user, $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] } },
        { $group: { _id: null, size: { $sum: { $binarySize: '$data' } } } },
      ]);
      await User.updateOne({ username: req.user }, { storageUsed: used?.size || 0 });
      ok = await take();
    }
    if (!ok) return res.status(413).json({ error: 'storage quota reached' });
    const fileId = token(18);
    const ttl = Number(req.query.ttl) || 0;
    // A file for a scheduled message gets its day from the time the message will be sent.
    const at = Number(req.query.at) || 0;
    const from = at > Date.now() && at <= Date.now() + MONTH ? at : Date.now();
    const timer = TIMERS.includes(ttl) ? ttl : 0;
    const daily = !timer || timer >= 86400;
    const kept = daily && await isKept(req.user, recipient);
    const expiresAt = kept ? null : expiry(from, timer);
    await File.create({ fileId, owner: req.user, recipient, data: req.body, expiresAt, daily: daily && !kept, once: req.query.once === '1' });
    res.json({ fileId });
  });

  api.get('/files/:id', auth, async (req, res) => {
    const id = z.string().regex(/^[\w-]{24}$/).parse(req.params.id);
    const f = await File.findOne({ fileId: id, $and: [
      { $or: [{ owner: req.user }, { recipient: req.user }] },
      { $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] },
    ] });
    if (!f) return res.status(404).json({ error: 'not found' });
    res.type('application/octet-stream').set('Content-Disposition', 'attachment').send(f.data);
  });

  api.use((req, res) => res.status(404).json({ error: 'not found' }));
  app.use('/api', api);
  // Built files carry a fingerprint in their names, so a browser can keep them for good. The page that names them is always checked.
  if (staticDir) app.use('/assets', express.static(`${staticDir}/assets`, { immutable: true, maxAge: '1y', fallthrough: true }));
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
  const calls = callDesk(io, push.notify);
  io.use(async (socket, next) => {
    const s = await sessionFrom(socket.request.headers.cookie);
    if (!s) return next(new Error('not signed in'));
    socket.data = { username: s.username, sessionId: s._id, tokenHash: s.tokenHash };
    next();
  });
  io.on('connection', (socket) => {
    socket.join([`user:${socket.data.username}`, `session:${socket.data.tokenHash}`]);
    presenceSocket(io, socket);
    messageSocket(io, socket, push.notify);
    calls.connect(socket);
  });

  const due = setInterval(() => {
    deliverDue(io, push.notify).catch(() => {});
    announceDue(io, push.notify).catch(() => {});
  }, scheduleMs);
  due.unref();
  server.on('close', () => clearInterval(due));

  await Promise.all([User, Session, Invite, Message, File, Photo, Report, PushSub, Friendship, Migration].map((m) => m.init()));
  await migrateFriends(adminUsername);
  return { app, server, io };
}
