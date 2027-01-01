import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
export const token = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const hashAuth = (authKey, salt) => scrypt(authKey, salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
export const equal = (a, b) => a.length === b.length && crypto.timingSafeEqual(a, b);
// Unknown usernames get a stable fake salt, so the salt endpoint does not reveal who exists.
export const fakeSalt = (secret, username) =>
  crypto.createHmac('sha256', secret).update(username).digest().subarray(0, 16).toString('base64');
