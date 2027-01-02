import { User, Session, Invite, Message, File, Photo, Report, PushSub, Friendship, Notice } from './models.js';
import { token, sha256 } from './security.js';

export async function createInvite() {
  const code = token(18);
  await Invite.create({ codeHash: sha256(code), expiresAt: new Date(Date.now() + 48 * 3600_000) });
  return code;
}

// Deletes the account with its sessions, messages and files. Returns false if there is no such user.
export async function removeAccount(name) {
  await Session.deleteMany({ username: name });
  await Message.deleteMany({ $or: [{ from: name }, { to: name }] });
  await Report.deleteMany({ $or: [{ reporter: name }, { author: name }] });
  await Photo.deleteMany({ username: name });
  await PushSub.deleteMany({ username: name });
  await Notice.deleteMany({ $or: [{ username: name }, { peer: name }] });
  await Friendship.deleteMany({ $or: [{ a: name }, { b: name }] });
  await File.deleteMany({ $or: [{ owner: name }, { recipient: name }] });
  return (await User.deleteOne({ username: name })).deletedCount > 0;
}
