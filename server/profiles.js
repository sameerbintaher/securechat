// Profiles are NOT end-to-end encrypted: the server reads them so that it can apply the privacy settings.
import express from 'express';
import { z } from 'zod';
import { User, Photo } from './models.js';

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
});

const blank = {
  displayName: '', bio: '', status: '', location: '', phone: '', email: '', birthday: '', websites: [],
  social: { instagram: '', x: '', github: '', linkedin: '', youtube: '' },
  accent: 'yellow', visibility: 'members', showPresence: true,
};
const full = (u) => ({ ...blank, ...u.profile });

const Name = z.string().regex(/^[a-z0-9_]{3,24}$/);
const Kind = z.enum(['avatar', 'cover']);
const MAX_PHOTO = 400 * 1024;

export function presence(io, u) {
  if (!full(u).showPresence) return { online: false, lastSeen: null };
  const online = !!io.sockets.adapter.rooms.get(`user:${u.username}`)?.size;
  return { online, lastSeen: online ? null : u.lastSeen || null };
}

// What one member may see of another in the contact list.
export function card(io, u) {
  const p = full(u);
  const open = p.visibility === 'members';
  return {
    username: u.username, displayName: p.displayName, avatar: u.avatarVersion || 0,
    status: open ? p.status : '', ...presence(io, u),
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
      birthday: p.birthday, websites: p.websites, social: p.social,
    }),
  };
}

export function profileRoutes(api, { auth, getIo }) {
  api.get('/profile/:username', auth, async (req, res) => {
    const u = await User.findOne({ username: Name.parse(req.params.username) }).lean();
    if (!u) return res.status(404).json({ error: 'no such user' });
    res.json(view(getIo(), u, req.user));
  });

  api.put('/profile', auth, async (req, res) => {
    const profile = Profile.parse(req.body);
    const u = await User.findOneAndUpdate({ username: req.user }, { profile }, { returnDocument: 'after' }).lean();
    getIo().emit('profile', { username: req.user });
    res.json(view(getIo(), u, req.user));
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
    getIo().emit('profile', { username: req.user });
    res.json({ ok: true });
  });

  api.delete('/photo/:kind', auth, async (req, res) => {
    const kind = Kind.parse(req.params.kind);
    await Photo.deleteOne({ username: req.user, kind });
    await User.updateOne({ username: req.user }, { [`${kind}Version`]: 0 });
    getIo().emit('profile', { username: req.user });
    res.json({ ok: true });
  });

  api.get('/photo/:username/:kind', auth, async (req, res) => {
    const username = Name.parse(req.params.username);
    const kind = Kind.parse(req.params.kind);
    const u = await User.findOne({ username }).lean();
    // A private profile still shows its picture in the contact list, but not its cover.
    const allowed = u && (kind === 'avatar' || username === req.user || full(u).visibility === 'members');
    const photo = allowed && await Photo.findOne({ username, kind });
    if (!photo) return res.status(404).json({ error: 'not found' });
    res.set('Cache-Control', 'no-store').type('image/jpeg').send(photo.data);
  });
}
