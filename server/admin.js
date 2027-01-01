// node server/admin.js invite            -> one-time invite code, valid 48 hours
// node server/admin.js remove <username> -> delete an account, its sessions, messages and files
import mongoose from 'mongoose';
import { User, Session, Invite, Message, File } from './models.js';
import { token, sha256 } from './security.js';

const [cmd, name] = process.argv.slice(2);
await mongoose.connect(process.env.MONGO_URL);
if (cmd === 'invite') {
  const code = token(18);
  await Invite.create({ codeHash: sha256(code), expiresAt: new Date(Date.now() + 48 * 3600_000) });
  console.log(code);
} else if (cmd === 'remove' && name) {
  await Session.deleteMany({ username: name });
  await Message.deleteMany({ $or: [{ from: name }, { to: name }] });
  await File.deleteMany({ $or: [{ owner: name }, { recipient: name }] });
  const r = await User.deleteOne({ username: name });
  console.log(r.deletedCount ? 'removed (restart the app to drop open connections)' : 'no such user');
} else console.log('usage: admin.js invite | remove <username>');
await mongoose.disconnect();
