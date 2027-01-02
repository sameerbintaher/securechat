import path from 'node:path';
import mongoose from 'mongoose';
import { createServer } from './app.js';

const { MONGO_URL, APP_ORIGIN, SERVER_SECRET, NODE_ENV, ADMIN_USERNAME, PORT = 3000 } = process.env;
if (!MONGO_URL || !APP_ORIGIN || !SERVER_SECRET || SERVER_SECRET.length < 32) {
  console.error('Set MONGO_URL, APP_ORIGIN and SERVER_SECRET (32+ random characters).');
  process.exit(1);
}
await mongoose.connect(MONGO_URL);
const { server } = await createServer({ turn: process.env.TURN_URL && { urls: process.env.TURN_URL.split(','), username: process.env.TURN_USERNAME, credential: process.env.TURN_CREDENTIAL },
  origin: APP_ORIGIN, secret: SERVER_SECRET, production: NODE_ENV === 'production',
  staticDir: path.resolve(import.meta.dirname, '../dist'),
  adminUsername: ADMIN_USERNAME?.trim().toLowerCase(),
  // Render sits behind Cloudflare, so req.ip there is a changing proxy address.
  clientIpHeader: process.env.RENDER ? 'cf-connecting-ip' : undefined,
});
server.listen(PORT, () => console.log(`listening on ${PORT}`));
