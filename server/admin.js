// node server/admin.js invite            -> one-time invite code, valid 48 hours
// node server/admin.js remove <username> -> delete an account, its sessions, messages and files
import mongoose from 'mongoose';
import { createInvite, removeAccount } from './accounts.js';

const [cmd, name] = process.argv.slice(2);
await mongoose.connect(process.env.MONGO_URL);
if (cmd === 'invite') {
  console.log(await createInvite());
} else if (cmd === 'remove' && name) {
  console.log(await removeAccount(name) ? 'removed (restart the app to drop open connections)' : 'no such user');
} else console.log('usage: admin.js invite | remove <username>');
await mongoose.disconnect();
