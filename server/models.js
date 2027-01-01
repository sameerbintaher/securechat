import mongoose from 'mongoose';
const { Schema, model } = mongoose;

export const User = model('User', new Schema({
  username: { type: String, unique: true, required: true },
  salt: String, authSalt: Buffer, authHash: Buffer,
  signPublic: String, boxPublic: String,
  keyBundle: { nonce: String, ct: String },
  storageUsed: { type: Number, default: 0 },
}));

export const Session = model('Session', new Schema({
  tokenHash: { type: String, unique: true },
  username: String,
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
}, { versionKey: false });
message.index({ from: 1, to: 1, ts: -1 });
export const Message = model('Message', message);

export const File = model('File', new Schema({
  fileId: { type: String, unique: true }, owner: String, recipient: String, data: Buffer,
}));
