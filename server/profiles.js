// Profiles are NOT end-to-end encrypted: the server reads them so that it can apply the privacy settings.
import express from 'express';
import { z } from 'zod';
import { User, Photo } from './models.js';
import { areFriends, askedBy, circle } from './friends.js';

const line = (max) => z.string().trim().max(max);
const handle = z.string().trim().regex(/^[\w.-]{0,50}$/);
const webUrl = z.url({ protocol: /^https?$/ }).max(200); // no javascript: or data: links

const Profile = z.strictObject({
  displayName: line(40), bio: line(300), status: line(80), location: line(80),
  phone: line(24).regex(/^[+\d ()-]*$/),
  email: z.union([z.literal(''), z.email().max(120)]),
  birthday: z.union([z.literal(''), z.iso.date()]),
  websites: z.array(webUrl).max(3),
  social: z.strictObject({ instagram: handle, x: handle, github: handle, linkedin: handle, youtube: handle }),
  accent: z.enum(['yellow', 'blue', 'pink', 'green', 'purple']),
  visibility: z.enum(['members', 'private']),
  showPresence: z.boolean(),
  hideBirthYear: z.boolean().default(false),
});

const blank = {
  displayName: '', bio: '', status: '', location: '', phone: '', email: '', birthday: '', websites: [],
  social: { instagram: '', x: '', github: '', linkedin: '', youtube: '' },
  accent: 'yellow', visibility: 'members', showPresence: true, hideBirthYear: false,
};
// A custom status with a time limit reads as empty once it runs out.
const full = (u) => ({ ...blank, ...u.profile, ...(u.statusUntil && u.statusUntil <= new Date() && { status: '' }) });

const Status = z.strictObject({
  availability: z.enum(['available', 'busy', 'away', 'dnd']).optional(),
  text: line(80).optional(),
  minutes: z.union([z.literal(0), z.literal(30), z.literal(60), z.literal(240), z.literal(1440)]).optional(),
});

const Name = z.string().regex(/^[a-z0-9_]{3,24}$/);
const Kind = z.enum(['avatar', 'cover']);
const MAX_PHOTO = 400 * 1024;

export function presence(io, u) {
  // Availability is something you choose to announce, so it shows even when online status is hidden.
  const availability = u.availability || 'available';
  if (!full(u).showPresence) return { online: false, lastSeen: null, state: 'offline', devices: [], availability };
  const sockets = [...io.sockets.adapter.rooms.get(`user:${u.username}`) || []].map((id) => io.sockets.sockets.get(id)).filter(Boolean);
  const online = sockets.length > 0;
  return {
    online, availability,
    lastSeen: online ? null : u.lastSeen || null,
    state: !online ? 'offline' : sockets.every((s) => s.data.idle) ? 'idle' : 'active',
    devices: [...new Set(sockets.map((s) => s.data.device))],
  };
}

// What one member may see of another in the contact list.
export function card(io, u) {
  const p = full(u);
  const open = p.visibility === 'members';
  return {
    username: u.username, displayName: p.displayName, avatar: u.avatarVersion || 0,
    status: open ? p.status : '', statusUntil: open ? u.statusUntil || null : null, ...presence(io, u),
  };
}

function view(io, u, viewer) {
  const own = u.username === viewer;
  const p = full(u);
  const hidden = !own && p.visibility === 'private';
  return {
    ...card(io, u), own, private: hidden, accent: p.accent,
    cover: hidden ? 0 : u.coverVersion || 0,
    ...(own ? { profile: p } : hidden ? {} : {
      bio: p.bio, location: p.location, phone: p.phone, email: p.email,
      // The year is cut off here, so it never reaches anyone else.
      birthday: p.hideBirthYear && p.birthday ? '--' + p.birthday.slice(5) : p.birthday, websites: p.websites, social: p.social,
    }),
  };
}

export function profileRoutes(api, { auth, getIo }) {
  api.get('/profile/:username', auth, async (req, res) => {
    const u = await User.findOne({ username: Name.parse(req.params.username) }).lean();
    // To anyone but a friend, a member looks the same as a name that does not exist.
    if (!u || (u.username !== req.user && !await areFriends(req.user, u.username))) return res.status(404).json({ error: 'no such user' });
    res.json(view(getIo(), u, req.user));
  });

  api.put('/profile', auth, async (req, res) => {
    const profile = Profile.parse(req.body);
    const before = await User.findOne({ username: req.user }).lean();
    // A status typed here has no time limit.
    const changes = { profile, ...(before && full(before).status !== profile.status && { statusUntil: null }) };
    const u = await User.findOneAndUpdate({ username: req.user }, changes, { returnDocument: 'after' }).lean();
    getIo().to(await circle(req.user)).emit('profile', { username: req.user });
    res.json(view(getIo(), u, req.user));
  });

  api.put('/status', auth, async (req, res) => {
    const { availability, text, minutes } = Status.parse(req.body);
    await User.updateOne({ username: req.user }, {
      ...(availability && { availability }),
      ...(text !== undefined && { 'profile.status': text, statusUntil: text && minutes ? new Date(Date.now() + minutes * 60_000) : null }),
    });
    getIo().to(await circle(req.user)).emit('profile', { username: req.user });
    res.json({ ok: true });
  });

  // The browser crops and re-encodes photos first, which also strips camera metadata such as GPS.
  api.put('/photo/:kind', auth, express.raw({ type: 'image/jpeg', limit: MAX_PHOTO }), async (req, res) => {
    const kind = Kind.parse(req.params.kind);
    const b = req.body;
    if (!Buffer.isBuffer(b) || b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) {
      return res.status(400).json({ error: 'not a JPEG image' });
    }
    await Photo.updateOne({ username: req.user, kind }, { data: b }, { upsert: true });
    await User.updateOne({ username: req.user }, { [`${kind}Version`]: Date.now() });
    getIo().to(await circle(req.user)).emit('profile', { username: req.user });
    res.json({ ok: true });
  });

  api.delete('/photo/:kind', auth, async (req, res) => {
    const kind = Kind.parse(req.params.kind);
    await Photo.deleteOne({ username: req.user, kind });
    await User.updateOne({ username: req.user }, { [`${kind}Version`]: 0 });
    getIo().to(await circle(req.user)).emit('profile', { username: req.user });
    res.json({ ok: true });
  });

  api.get('/photo/:username/:kind', auth, async (req, res) => {
    const username = Name.parse(req.params.username);
    const kind = Kind.parse(req.params.kind);
    const u = await User.findOne({ username }).lean();
    // A private profile still shows its picture in the contact list, but not its cover.
    const own = username === req.user;
    const friend = !own && !!u && await areFriends(req.user, username);
    // Someone asking to be your friend may show you their picture, and nothing else.
    const allowed = u && (own || (friend && (kind === 'avatar' || full(u).visibility === 'members'))
      || (!friend && kind === 'avatar' && await askedBy(username, req.user)));
    const photo = allowed && await Photo.findOne({ username, kind });
    if (!photo) return res.status(404).json({ error: 'not found' });
    res.set('Cache-Control', 'no-store').type('image/jpeg').send(photo.data);
  });
}
