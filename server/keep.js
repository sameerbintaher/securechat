// A chat is cleared daily unless both people choose to keep it. Either one can end that again.
// Short disappearing timers are each message's own and are never touched here.
import { Message, File, Friendship, Notice } from './models.js';
import { pair } from './friends.js';

const DAY = 86400_000;
const between = (a, b) => [{ from: a, to: b }, { from: b, to: a }];
const filesBetween = (a, b) => [{ owner: a, recipient: b }, { owner: b, recipient: a }];

export async function isKept(a, b) {
  const f = await Friendship.findOne({ pair: pair(a, b), state: 'friends' }).lean();
  return !!f && [a, b].every((n) => f.keep?.includes(n));
}

// Takes the daily expiry off everything between the two.
export async function hold(a, b) {
  await Message.updateMany({ $and: [
    { $or: between(a, b) },
    // The second test recognises messages stored before they were marked.
    { $or: [{ daily: true }, { $expr: { $eq: ['$expiresAt', { $toDate: { $add: ['$ts', DAY] } }] } }] },
  ] }, { $unset: { expiresAt: 1 } });
  await File.updateMany({ $and: [
    { $or: filesBetween(a, b) },
    { $or: [{ daily: true }, { $expr: { $gt: [{ $subtract: ['$expiresAt', { $toDate: '$_id' }] }, DAY / 2] } }] },
  ] }, { $unset: { expiresAt: 1 } });
  await Notice.deleteMany({ kind: 'cleared', at: { $gt: new Date() }, $or: [{ username: a, peer: b }, { username: b, peer: a }] });
}

// Gives everything that was being held one more day.
export async function release(a, b) {
  const now = Date.now();
  await Message.updateMany({ $or: between(a, b), expiresAt: null },
    [{ $set: { daily: true, expiresAt: { $toDate: { $add: [{ $max: [now, '$ts'] }, DAY] } } } }], { updatePipeline: true });
  await File.updateMany({ $or: filesBetween(a, b), expiresAt: null }, { daily: true, expiresAt: new Date(now + DAY) });
}
