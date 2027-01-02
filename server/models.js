import mongoose from 'mongoose';
const { Schema, model } = mongoose;

export const User = model('User', new Schema({
  username: { type: String, unique: true, required: true },
  salt: String, authSalt: Buffer, authHash: Buffer,
  signPublic: String, boxPublic: String,
  keyBundle: { nonce: String, ct: String },
  storageUsed: { type: Number, default: 0 },
  profile: Schema.Types.Mixed, // validated in profiles.js
  avatarVersion: Number, coverVersion: Number, lastSeen: Date,
  availability: String, statusUntil: Date,
}));

export const Session = model('Session', new Schema({
  tokenHash: { type: String, unique: true },
  username: String,
  deviceKey: String, // only for "keep me signed in"; it dies with the session
  expiresAt: { type: Date, expires: 0 },
}));

export const Invite = model('Invite', new Schema({
  codeHash: { type: String, unique: true },
  used: { type: Boolean, default: false },
  expiresAt: { type: Date, expires: 0 },
}));

const message = new Schema({
  v: Number, id: { type: String, unique: true }, from: String, to: String, ts: Number,
  nonce: String, ct: String, keys: { from: String, to: String }, sig: String,
  // Server-side bookkeeping, outside the signed envelope.
  expiresAt: { type: Date, expires: 0 }, deliverAt: Date, once: Boolean, daily: Boolean, // daily: expires by the 24-hour rule
  deliveredAt: Date, readAt: Date, hiddenFor: [String], starredBy: [String],
  seenAt: Date, quiet: Boolean, // seenAt drives your own unread count, even with read receipts off
}, { versionKey: false });
message.index({ from: 1, to: 1, ts: -1 });
export const Message = model('Message', message);

export const Friendship = model('Friendship', new Schema({
  pair: { type: String, unique: true }, a: { type: String, index: true }, b: { type: String, index: true },
  state: String, by: String, blockedBy: [String], names: Schema.Types.Mixed, // names: what each is called in this chat
  lastAt: Number, // when the two last wrote or called, for ordering each other's chat list
  keep: [String], // who has chosen to keep this chat; it is kept only when both have // state: pending (by = who asked), friends or blocked
}));

const notice = new Schema({
  username: String, peer: String, kind: String, // 'cleared', 'accepted', 'keep', 'kept', 'unkept' or 'missed'
  at: { type: Date, expires: 7 * 86400 }, // not shown before this time, forgotten a week after it
  sent: { type: Boolean, default: false }, read: { type: Boolean, default: false },
});
notice.index({ username: 1, peer: 1, kind: 1, at: 1 });
export const Notice = model('Notice', notice);

// One-time data changes that have already run.
export const Migration = model('Migration', new Schema({ name: { type: String, unique: true } }));

export const PushSub = model('PushSub', new Schema({
  endpoint: { type: String, unique: true }, username: { type: String, index: true }, p256dh: String, auth: String,
}, { timestamps: true }));

export const File = model('File', new Schema({
  fileId: { type: String, unique: true }, owner: String, recipient: String, data: Buffer,
  expiresAt: { type: Date, expires: 0 }, once: Boolean, daily: Boolean,
}));

const photo = new Schema({ username: String, kind: String, data: Buffer });
photo.index({ username: 1, kind: 1 }, { unique: true });
export const Photo = model('Photo', photo);

export const Report = model('Report', new Schema({
  reporter: String, author: String, messageId: String, reason: String, text: String,
}, { timestamps: true }));
