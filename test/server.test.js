// Needs a MongoDB: TEST_MONGO_URL=mongodb://127.0.0.1:27017/securechat-test npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { io } from 'socket.io-client';
import * as C from '../shared/crypto.js';
import { createServer } from '../server/app.js';
import { Invite, Message, Photo, User, Friendship, Migration, File, Notice } from '../server/models.js';
import { sha256 } from '../server/security.js';
import { befriend, migrateFriends } from '../server/friends.js';

const url = process.env.TEST_MONGO_URL;
const origin = 'http://app.test';

test('server', { skip: !url && 'set TEST_MONGO_URL' }, async (t) => {
  await C.ready();
  await mongoose.connect(url);
  await mongoose.connection.dropDatabase();
  const pushed = [];
  const pushSend = async (sub, payload) => {
    pushed.push({ endpoint: sub.endpoint, ...JSON.parse(payload) });
    if (sub.endpoint.endsWith('gone')) throw Object.assign(new Error('gone'), { statusCode: 410 });
  };
  const { server, io: sio } = await createServer({ origin, secret: 'x'.repeat(40), authLimit: 100, adminUsername: 'bob', scheduleMs: 100, pushSend });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { sio.close(); await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });

  const call = (path, { body, cookie, from = origin, raw } = {}) => fetch(base + '/api' + path, {
    method: body || raw ? 'POST' : 'GET',
    headers: { origin: from, ...(cookie && { cookie }), 'content-type': raw ? 'application/octet-stream' : 'application/json' },
    body: raw || (body && JSON.stringify(body)),
  });

  async function register(username, invite) {
    await Invite.create({ codeHash: sha256(invite), expiresAt: new Date(Date.now() + 60_000) }).catch(() => {});
    const salt = C.newSalt();
    const { authKey, wrapKey } = C.deriveFromPassword('a very long password', salt);
    const { identity, keyBundle } = C.createIdentity(username, wrapKey);
    const res = await call('/register', { body: { username, invite, salt, authKey, keyBundle,
      signPublic: identity.signPublic, boxPublic: identity.boxPublic } });
    return { res, identity, authKey, cookie: res.headers.get('set-cookie')?.split(';')[0] };
  }

  const alice = await register('alice', 'i1');
  const bob = await register('bob', 'i2');
  const eve = await register('eve', 'i3');
  await befriend('alice', 'bob');
  await befriend('alice', 'eve');
  await befriend('bob', 'eve');

  await t.test('invites are single use', async () => {
    assert.equal((await register('mallory', 'i1')).res.status, 403);
  });
  await t.test('wrong password and unknown user look the same', async () => {
    for (const username of ['alice', 'nobody'])
      assert.equal((await call('/login', { body: { username, authKey: Buffer.alloc(32).toString('base64') } })).status, 401);
  });
  await t.test('right password signs in', async () => {
    assert.equal((await call('/login', { body: { username: 'alice', authKey: alice.authKey } })).status, 200);
  });
  await t.test('cross-site and anonymous requests are refused', async () => {
    assert.equal((await call('/logout', { cookie: alice.cookie, from: 'http://evil.test', body: {} })).status, 403);
    assert.equal((await call('/users')).status, 401);
  });
  await t.test('query injection is rejected', async () => {
    assert.equal((await call('/login', { body: { username: { $ne: null }, authKey: alice.authKey } })).status, 400);
  });

  const connect = (cookie, from = origin) => new Promise((resolve, reject) => {
    const s = io(base, { transports: ['websocket'], extraHeaders: { cookie, origin: from }, reconnection: false });
    s.on('connect', () => resolve(s));
    s.on('connect_error', reject);
  });

  await t.test('rate limit follows the visitor address header, only when configured', async () => {
    for (const [clientIpHeader, expected] of [['cf-connecting-ip', [200, 429, 200]], [undefined, [200, 429, 429]]]) {
      const other = await createServer({ origin, secret: 'x'.repeat(40), authLimit: 1, clientIpHeader });
      await new Promise((r) => other.server.listen(0, '127.0.0.1', r));
      const url = `http://127.0.0.1:${other.server.address().port}/api/salt?username=nobody`;
      const got = [];
      for (const ip of ['203.0.113.1', '203.0.113.1', '203.0.113.2'])
        got.push((await fetch(url, { headers: { 'cf-connecting-ip': ip } })).status);
      other.io.close();
      assert.deepEqual(got, expected);
    }
  });

  await t.test('socket refuses other origins', async () => {
    await assert.rejects(connect(alice.cookie, 'http://evil.test'));
  });

  await t.test('messages are delivered, stored encrypted, private and replay-proof', async () => {
    const a = await connect(alice.cookie), b = await connect(bob.cookie), e = await connect(eve.cookie);
    let leaked = false;
    e.on('message', () => { leaked = true; });
    const got = new Promise((r) => b.once('message', r));
    const env = C.encryptMessage(alice.identity, bob.identity, { text: 'top secret' });
    assert.deepEqual(await a.emitWithAck('send', env), { ok: true });
    assert.equal(C.decryptMessage(bob.identity, alice.identity, await got).text, 'top secret');
    assert.ok(!JSON.stringify(await Message.find().lean()).includes('top secret'));
    assert.ok((await a.emitWithAck('send', env)).error, 'replay');
    assert.ok((await e.emitWithAck('send', C.encryptMessage(alice.identity, bob.identity, {}))).error, 'spoof');
    assert.equal((await (await call('/messages/alice', { cookie: eve.cookie })).json()).length, 0);
    assert.equal(leaked, false);
    const gone = new Promise((r) => a.once('disconnect', r));
    await call('/logout', { cookie: alice.cookie, body: {} });
    await gone;
    assert.equal((await call('/users', { cookie: alice.cookie })).status, 401);
    b.close(); e.close();
  });

  await t.test('only the two participants can fetch a file', async () => {
    const res = await call('/files?to=eve', { cookie: bob.cookie, raw: C.encryptFile(new Uint8Array([1, 2, 3])).ct });
    const { fileId } = await res.json();
    const carol = await register('carol', 'i4');
    assert.equal((await call('/files/' + fileId, { cookie: eve.cookie })).status, 200);
    assert.equal((await call('/files/' + fileId, { cookie: carol.cookie })).status, 404);
  });

  await t.test('only the admin can invite, list and remove users', async () => {
    const del = (name, cookie) => fetch(`${base}/api/admin/users/${name}`, { method: 'DELETE', headers: { origin, cookie } });
    assert.equal((await call('/admin/users')).status, 401);
    assert.equal((await call('/admin/users', { cookie: eve.cookie })).status, 403);
    assert.equal((await call('/admin/invites', { cookie: eve.cookie, body: {} })).status, 403);
    assert.equal((await del('bob', eve.cookie)).status, 403);

    const { code } = await (await call('/admin/invites', { cookie: bob.cookie, body: {} })).json();
    const dave = await register('dave', code);
    assert.equal(dave.res.status, 200);
    await befriend('dave', 'eve');
    const socket = await connect(dave.cookie);
    assert.deepEqual(await socket.emitWithAck('send', C.encryptMessage(dave.identity, eve.identity, { text: 'x' })), { ok: true });
    const listed = await (await call('/admin/users', { cookie: bob.cookie })).json();
    assert.ok(listed.some((u) => u.username === 'dave' && !u.admin));

    const dropped = new Promise((r) => socket.once('disconnect', r));
    assert.equal((await del('dave', bob.cookie)).status, 200);
    await dropped;
    assert.equal((await call('/users', { cookie: dave.cookie })).status, 401);
    assert.equal(await Message.countDocuments({ from: 'dave' }), 0);
    assert.equal((await del('dave', bob.cookie)).status, 404);
    assert.equal((await del('bob', bob.cookie)).status, 400);
  });

  await t.test('profiles: validation, privacy, photos and presence', async () => {
    const send = (method, path, cookie, body, type = 'application/json') =>
      fetch(base + '/api' + path, { method, headers: { origin, cookie, 'content-type': type }, body });
    const erin = await register('erin', (await (await call('/admin/invites', { cookie: bob.cookie, body: {} })).json()).code);
    const profile = {
      displayName: 'Erin E', bio: 'hi', status: 'busy', location: 'Dhaka', phone: '+880 1', email: 'e@example.com',
      birthday: '2000-01-02', websites: ['https://example.com'],
      social: { instagram: 'erin', x: '', github: '', linkedin: '', youtube: '' },
      accent: 'blue', visibility: 'members', showPresence: true,
    };
    const save = (p) => send('PUT', '/profile', erin.cookie, JSON.stringify(p));
    const seenByBob = async () => (await call('/profile/erin', { cookie: bob.cookie })).json();

    assert.equal((await call('/profile/erin')).status, 401);
    assert.equal((await save(profile)).status, 200);
    for (const bad of [{ websites: ['javascript:alert(1)'] }, { social: { ...profile.social, x: 'a/../b' } }, { username: 'bob' }])
      assert.equal((await save({ ...profile, ...bad })).status, 400);
    assert.equal((await seenByBob()).email, 'e@example.com');
    assert.equal((await save({ ...profile, hideBirthYear: true })).status, 200);
    assert.equal((await seenByBob()).birthday, '--01-02');
    assert.ok(!JSON.stringify(await seenByBob()).includes('2000-'), 'hidden year is not sent');
    assert.equal((await (await call('/profile/erin', { cookie: erin.cookie })).json()).profile.birthday, '2000-01-02');
    assert.equal((await save(profile)).status, 200);

    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
    assert.equal((await send('PUT', '/photo/avatar', erin.cookie, Buffer.from('<svg/>'), 'image/jpeg')).status, 400);
    for (const kind of ['avatar', 'cover'])
      assert.equal((await send('PUT', '/photo/' + kind, erin.cookie, jpeg, 'image/jpeg')).status, 200);
    assert.equal((await call('/photo/erin/cover', { cookie: bob.cookie })).status, 200);

    const online = await connect(erin.cookie);
    assert.equal((await seenByBob()).online, true);
    online.close();
    await new Promise((r) => setTimeout(r, 200));
    assert.ok((await seenByBob()).lastSeen);

    await save({ ...profile, visibility: 'private', showPresence: false });
    const hidden = await seenByBob();
    assert.equal(hidden.private, true);
    assert.equal(hidden.displayName, 'Erin E');
    assert.equal(hidden.lastSeen, null);
    for (const key of ['bio', 'phone', 'email', 'birthday', 'location', 'websites', 'social', 'profile'])
      assert.equal(hidden[key], undefined, key);
    assert.ok(!JSON.stringify(await (await call('/users', { cookie: bob.cookie })).json()).includes('e@example.com'));
    assert.equal((await call('/photo/erin/cover', { cookie: bob.cookie })).status, 404);
    assert.equal((await call('/photo/erin/avatar', { cookie: bob.cookie })).status, 200);

    await send('DELETE', '/admin/users/erin', bob.cookie);
    assert.equal(await Photo.countDocuments({ username: 'erin' }), 0);
  });

  await t.test('presence: idle, devices, typing, availability and timed status', async () => {
    const join2 = async (name) => register(name, (await (await call('/admin/invites', { cookie: bob.cookie, body: {} })).json()).code);
    const kim = await join2('kim'), lee = await join2('lee');
    await befriend('kim', 'lee');
    const join = (who, device) => new Promise((resolve, reject) => {
      const s = io(base, { transports: ['websocket'], extraHeaders: { origin, cookie: who.cookie }, auth: { device } });
      s.once('connect', () => resolve(s)).once('connect_error', reject);
    });
    const next = (s, event, ok = () => true) => new Promise((resolve) => {
      const f = (x) => { if (ok(x)) { s.off(event, f); resolve(x); } };
      s.on(event, f);
    });
    const watcher = await join(lee, 'computer');
    let seen = next(watcher, 'presence', (p) => p.username === 'kim' && p.online);
    const phone = await join(kim, 'phone');
    assert.deepEqual((await seen).devices, ['phone']);

    seen = next(watcher, 'presence', (p) => p.username === 'kim' && p.state === 'idle');
    phone.emit('idle', true);
    await seen;
    const both = next(phone, 'devices', (d) => d.length === 2);
    seen = next(watcher, 'presence', (p) => p.username === 'kim' && p.state === 'active');
    const laptop = await join(kim, 'computer');
    await both;
    assert.deepEqual((await seen).devices.sort(), ['computer', 'phone'], 'one active device makes the person active');

    const typing = next(watcher, 'activity');
    phone.emit('activity', { to: 'lee', kind: 'typing' });
    assert.deepEqual(await typing, { from: 'kim', kind: 'typing' });

    const put = (body) => fetch(base + '/api/status', { method: 'PUT', headers: { origin, cookie: kim.cookie, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal((await put({ availability: 'dnd', text: 'at work', minutes: 30 })).status, 200);
    assert.equal((await put({ availability: 'invisible' })).status, 400);
    const kimNow = async () => (await (await call('/users', { cookie: lee.cookie })).json()).find((u) => u.username === 'kim');
    assert.deepEqual([(await kimNow()).availability, (await kimNow()).status], ['dnd', 'at work']);
    await User.updateOne({ username: 'kim' }, { statusUntil: new Date(Date.now() - 1000) });
    assert.equal((await kimNow()).status, '', 'expired status is gone');

    // Hiding online status also silences typing.
    await User.updateOne({ username: 'kim' }, { 'profile.showPresence': false });
    let leaked = 0;
    watcher.on('activity', () => leaked++);
    phone.emit('activity', { to: 'lee', kind: 'typing' });
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(leaked, 0);
    assert.deepEqual([(await kimNow()).online, (await kimNow()).devices], [false, []]);
    for (const s of [watcher, phone, laptop]) s.close();
  });

  await t.test('keep me signed in: key lives on the session and dies with it', async () => {
    const dee = await register('dee', (await (await call('/admin/invites', { cookie: bob.cookie, body: {} })).json()).code);
    const send = (method, path, cookie, body) => fetch(base + '/api' + path, { method,
      headers: { origin, ...(cookie && { cookie }), 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    assert.equal((await send('GET', '/resume', dee.cookie)).status, 404);
    const { key, blob } = C.lockIdentity(dee.identity);
    assert.ok(!JSON.stringify(blob).includes(Buffer.from(dee.identity.boxSecret).toString('base64')), 'stored part holds no plain key');
    assert.equal((await send('PUT', '/remember', undefined, { key })).status, 401);
    assert.equal((await send('PUT', '/remember', dee.cookie, { key: 'short' })).status, 400);
    assert.equal((await send('PUT', '/remember', dee.cookie, { key })).status, 200);
    const back = await (await send('GET', '/resume', dee.cookie)).json();
    assert.deepEqual(C.unlockIdentity(blob, back.key).boxSecret, dee.identity.boxSecret);
    assert.throws(() => C.unlockIdentity(blob, C.lockIdentity(dee.identity).key));
    assert.equal((await send('DELETE', '/remember', dee.cookie)).status, 200);
    assert.equal((await send('GET', '/resume', dee.cookie)).status, 404);
    await send('PUT', '/remember', dee.cookie, { key });
    await send('POST', '/logout', dee.cookie, {});
    assert.equal((await send('GET', '/resume', dee.cookie)).status, 401, 'signing out destroys the key');
  });

  await t.test('push: only real push services, no content, quiet when in use or on do not disturb', async () => {
    const join = async (name) => register(name, (await (await call('/admin/invites', { cookie: bob.cookie, body: {} })).json()).code);
    const pam = await join('pam'), raj = await join('raj');
    await befriend('pam', 'raj');
    const send = (method, path, cookie, body) => fetch(base + '/api' + path, { method,
      headers: { origin, cookie, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    const keys = { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) };
    for (const endpoint of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://evil.example/x', 'https://fcm.googleapis.com.evil.example/x', 'https://fcm.googleapis.com:8443/x'])
      assert.equal((await send('PUT', '/push', raj.cookie, { endpoint, keys })).status, 400, endpoint);
    const phone = 'https://web.push.apple.com/phone', laptop = 'https://fcm.googleapis.com/laptop', dead = 'https://fcm.googleapis.com/gone';
    for (const endpoint of [phone, laptop, dead]) assert.equal((await send('PUT', '/push', raj.cookie, { endpoint, keys })).status, 200);

    const socketFor = (who, auth) => new Promise((resolve, reject) => {
      const s = io(base, { transports: ['websocket'], extraHeaders: { origin, cookie: who.cookie }, auth });
      s.once('connect', () => resolve(s)).once('connect_error', reject);
    });
    const from = await socketFor(pam, {}), at = await socketFor(raj, { push: laptop });
    const say = async (meta) => {
      pushed.length = 0;
      const envelope = C.encryptMessage(pam.identity, raj.identity, { text: 'top secret words' });
      assert.deepEqual(await from.timeout(3000).emitWithAck('send', envelope, meta), { ok: true });
      await new Promise((r) => setTimeout(r, 250));
      return pushed.map((p) => p.endpoint).sort();
    };
    assert.deepEqual(await say({}), [dead, phone].sort(), 'the laptop in use is not notified');
    assert.ok(!JSON.stringify(pushed).includes('secret'));
    assert.equal(pushed[0].from, 'pam');
    at.emit('idle', true);
    assert.deepEqual(await say({}), [laptop, phone].sort(), 'idle laptop is notified and the dead address is gone');
    assert.deepEqual(await say({ quiet: true }), [], 'reactions stay quiet');
    assert.equal((await send('DELETE', '/push', pam.cookie, { endpoint: phone })).status, 200);
    assert.deepEqual(await say({}), [laptop, phone].sort(), 'only the owner can remove it');
    await send('DELETE', '/push', raj.cookie, { endpoint: phone });
    assert.deepEqual(await say({}), [laptop]);
    await User.updateOne({ username: 'raj' }, { availability: 'dnd' });
    assert.deepEqual(await say({}), []);
    from.close(); at.close();
  });

  await t.test('friends: strangers see nothing until a request is accepted', async () => {
    const join = async (name) => register(name, (await (await call('/admin/invites', { cookie: bob.cookie, body: {} })).json()).code);
    const uma = await join('uma'), vic = await join('vic');
    const send = (method, path, who, body) => fetch(base + '/api' + path, { method,
      headers: { origin, cookie: who.cookie, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    const names = async (who) => (await (await send('GET', '/users', who)).json()).map((u) => u.username);
    const pending = async (who) => (await (await send('GET', '/friends', who)).json()).incoming.map((u) => u.username);
    assert.deepEqual(await names(uma), ['bob'], 'a new member sees only the admin');
    assert.ok((await names(bob)).includes('uma'));

    const socketFor = (who) => new Promise((resolve, reject) => {
      const s = io(base, { transports: ['websocket'], extraHeaders: { origin, cookie: who.cookie } });
      s.once('connect', () => resolve(s)).once('connect_error', reject);
    });
    const u = await socketFor(uma);
    const heard = [];
    u.onAny((event, x) => (x?.username === 'vic' || x?.from === 'vic') && heard.push(event));
    const v = await socketFor(vic);
    const say = (socket, from, to) => socket.timeout(3000).emitWithAck('send', C.encryptMessage(from.identity, to.identity, { text: 'hi' }));
    const upload = () => send('POST', '/files?to=vic', uma);
    v.emit('activity', { to: 'uma', kind: 'typing' });
    assert.equal((await send('PUT', '/status', vic, { availability: 'busy' })).status, 200);
    assert.equal((await send('GET', '/profile/vic', uma)).status, 404);
    assert.equal((await send('GET', '/photo/vic/avatar', uma)).status, 404);
    assert.deepEqual(await say(u, uma, vic), { error: 'you are not friends' });
    assert.equal((await call('/files?to=vic', { cookie: uma.cookie, raw: Buffer.from([1]) })).status, 404);
    await new Promise((r) => setTimeout(r, 400));
    assert.deepEqual(heard, [], 'a stranger hears nothing about them');

    // Asking for a real name and a made-up one look the same.
    const real = await send('POST', '/friends/request', uma, { username: 'vic' });
    const fake = await send('POST', '/friends/request', uma, { username: 'nobody_here' });
    assert.deepEqual([real.status, await real.json()], [fake.status, await fake.json()]);
    assert.deepEqual(await pending(vic), ['uma']);
    assert.equal((await send('GET', '/profile/vic', uma)).status, 404, 'asking shows nothing');
    assert.equal((await send('POST', '/friends/accept', uma, { username: 'vic' })).status, 404, 'cannot accept your own request');
    assert.equal((await send('POST', '/friends/accept', vic, { username: 'uma' })).status, 200);
    assert.deepEqual(await names(uma), ['bob', 'vic']);
    assert.equal((await send('GET', '/profile/vic', uma)).status, 200);
    assert.deepEqual(await say(u, uma, vic), { ok: true });

    await send('POST', '/friends/block', vic, { username: 'uma' });
    assert.deepEqual(await names(uma), ['bob']);
    assert.deepEqual(await say(u, uma, vic), { error: 'you are not friends' });
    await send('DELETE', '/friends/vic', uma);
    await send('POST', '/friends/request', uma, { username: 'vic' });
    assert.deepEqual(await pending(vic), [], 'a blocked person cannot clear the block or ask again');
    await send('DELETE', '/friends/block/vic', uma);
    assert.deepEqual((await (await send('GET', '/friends', vic)).json()).blocked, ['uma'], 'only the blocker unblocks');
    await send('DELETE', '/friends/block/uma', vic);
    await send('POST', '/friends/request', uma, { username: 'vic' });
    await send('POST', '/friends/request', vic, { username: 'uma' });
    assert.deepEqual(await names(uma), ['bob', 'vic'], 'asking each other is a yes');
    await send('DELETE', '/friends/vic', uma);
    assert.deepEqual(await names(vic), ['bob']);
    u.close(); v.close();
  });

  await t.test('old accounts: people who had chatted stay friends, and everyone keeps the admin', async () => {
    await Friendship.deleteMany({});
    await Migration.deleteMany({});
    await Message.create({ id: 'old-message-1', from: 'alice', to: 'eve', ts: 1 });
    await migrateFriends('bob');
    const state = async (a, b) => !!await Friendship.exists({ pair: [a, b].sort().join('|'), state: 'friends' });
    assert.deepEqual([await state('alice', 'eve'), await state('bob', 'uma'), await state('uma', 'eve')], [true, true, false], 'strangers who never chatted stay apart');
    assert.equal(await state('uma', 'vic'), true, 'they had chatted');
    await Friendship.deleteMany({});
    await migrateFriends('bob');
    assert.equal(await Friendship.countDocuments(), 0, 'runs only once');
    await befriend('alice', 'bob');
    await befriend('alice', 'eve');
    await befriend('bob', 'eve');
    await befriend('fay', 'gil');
  });

  await t.test('clearing a chat removes it for both and leaves other chats alone', async () => {
    const join = async (name) => register(name, (await (await call('/admin/invites', { cookie: bob.cookie, body: {} })).json()).code);
    const ann = await join('ann'), ben = await join('ben');
    await befriend('ann', 'ben');
    const wipe = (who, peer) => fetch(`${base}/api/messages/${peer}`, { method: 'DELETE', headers: { origin, cookie: who.cookie } });
    const socketFor = (who) => new Promise((resolve, reject) => {
      const s = io(base, { transports: ['websocket'], extraHeaders: { origin, cookie: who.cookie } });
      s.once('connect', () => resolve(s)).once('connect_error', reject);
    });
    const a = await socketFor(ann), b = await socketFor(ben);
    const say = async (s, from, to, meta = {}, ts) => assert.deepEqual(await s.timeout(3000).emitWithAck('send', C.encryptMessage(from.identity, to.identity, { text: 'x' }, ts), meta), { ok: true });
    await say(a, ann, ben);
    await say(b, ben, ann);
    await say(b, ben, ann, { later: true }, Date.now() + 3_600_000);
    await say(a, ann, bob);
    const mineBefore = (await User.findOne({ username: 'ann' })).storageUsed;
    const { fileId } = await (await call('/files?to=ben', { cookie: ann.cookie, raw: Buffer.alloc(50) })).json();

    assert.equal((await wipe(eve, 'ann')).status, 404, 'a stranger cannot clear anything');
    const told = new Promise((r) => b.once('cleared', r));
    assert.equal((await wipe(ann, 'ben')).status, 200);
    assert.deepEqual(await told, { peer: 'ann' });
    assert.equal(await Message.countDocuments({ $or: [{ from: 'ann', to: 'ben' }, { from: 'ben', to: 'ann' }] }), 0);
    assert.equal((await call('/files/' + fileId, { cookie: ben.cookie })).status, 404);
    assert.equal((await User.findOne({ username: 'ann' })).storageUsed, mineBefore, 'storage is given back');
    assert.equal(await Message.countDocuments({ from: 'ann', to: 'bob' }), 1);
    a.close(); b.close();
  });

  await t.test('message actions: delete, status, star, schedule, disappear, view once, report', async () => {
    const join = async (name) => {
      const p = await register(name, (await (await call('/admin/invites', { cookie: bob.cookie, body: {} })).json()).code);
      return { ...p, socket: await connect(p.cookie) };
    };
    const fay = await join('fay'), gil = await join('gil');
    const history = async (who, peer) => (await call('/messages/' + peer, { cookie: who.cookie })).json();
    const write = async (from, to, meta, ts) => {
      const env = C.encryptMessage(from.identity, to.identity, { text: 'x' }, ts);
      return { id: env.id, res: await from.socket.emitWithAck('send', env, meta || {}) };
    };
    const del = (who, ids, scope) => who.socket.emitWithAck('delete', { ids, scope });
    const next = (who, event) => new Promise((r) => who.socket.once(event, r));

    const a = await write(fay, gil);
    let status = next(fay, 'status');
    await gil.socket.emitWithAck('delivered', [a.id]);
    assert.ok((await status).deliveredAt);
    status = next(fay, 'status');
    await gil.socket.emitWithAck('read', 'fay');
    assert.ok((await status).readAt);

    await gil.socket.emitWithAck('star', { ids: [a.id], on: true });
    assert.equal((await history(gil, 'fay'))[0].starred, true);
    assert.equal((await history(fay, 'gil'))[0].starred, false);
    assert.equal((await (await call('/starred', { cookie: gil.cookie })).json()).length, 1);

    assert.ok((await del(gil, [a.id], 'all')).error, 'recipient cannot unsend');
    await del(gil, [a.id], 'me');
    assert.equal((await history(gil, 'fay')).length, 0);
    assert.equal((await history(fay, 'gil')).length, 1);
    await del(fay, [a.id], 'all');
    assert.equal((await history(fay, 'gil')).length, 0);

    const once = await write(fay, gil, { once: true });
    assert.deepEqual(await del(gil, [once.id], 'all'), { ok: true });

    assert.ok((await write(fay, gil, {}, Date.now() + 60_000_000)).res.error, 'future needs scheduling');
    const later = await write(fay, gil, { later: true }, Date.now() + 700);
    assert.deepEqual(later.res, { ok: true });
    assert.equal((await history(gil, 'fay')).length, 0);
    assert.equal((await (await call('/scheduled/gil', { cookie: fay.cookie })).json()).length, 1);
    assert.equal((await (await call('/scheduled/fay', { cookie: gil.cookie })).json()).length, 0);
    assert.equal((await next(gil, 'message')).id, later.id);
    assert.equal((await history(gil, 'fay')).length, 1);

    const unreadFrom = async () => (await (await call('/users', { cookie: gil.cookie })).json()).find((u) => u.username === 'fay').unread;
    await gil.socket.emitWithAck('seen', 'fay');
    await write(fay, gil);
    await write(fay, gil, { quiet: true });
    assert.equal(await unreadFrom(), 1, 'reactions and edits are not counted');
    const lastWith = async (who, other) => (await (await call('/users', { cookie: who.cookie })).json()).find((u) => u.username === other).lastAt;
    assert.ok(await lastWith(gil, 'fay') > 0 && await lastWith(gil, 'fay') === await lastWith(fay, 'gil'), 'both see when they last wrote');
    await gil.socket.emitWithAck('seen', 'fay');
    assert.equal(await unreadFrom(), 0);
    assert.ok((await history(fay, 'gil')).every((m) => !('seenAt' in m)), 'the sender cannot tell when it was seen');

    assert.ok((await write(fay, gil, { ttl: 7 })).res.error, 'unknown timer');
    const gone = await write(fay, gil, { ttl: 30 }, Date.now() - 31_000);
    assert.ok(!(await history(gil, 'fay')).some((m) => m.id === gone.id));

    const bad = await write(fay, gil);
    const report = (who) => call('/reports', { cookie: who.cookie, body: { messageId: bad.id, reason: 'rude', text: 'x' } });
    assert.equal((await report(fay)).status, 404, 'only the recipient reports');
    assert.equal((await report(gil)).status, 200);
    assert.equal((await call('/admin/reports', { cookie: gil.cookie })).status, 403);
    assert.equal((await (await call('/admin/reports', { cookie: bob.cookie })).json())[0].author, 'fay');
    const upload = async (query) => (await (await call('/files?to=gil' + query, { cookie: fay.cookie, raw: Buffer.from([1, 2, 3]) })).json()).fileId;
    const drop = (id) => fetch(`${base}/api/files/${id}`, { method: 'DELETE', headers: { origin, cookie: gil.cookie } });
    for (const [query, left] of [['', 200], ['&once=1', 404]]) {
      const id = await upload(query);
      await drop(id);
      assert.equal((await call('/files/' + id, { cookie: fay.cookie })).status, left, 'recipient delete ' + query);
    }
    const day = 86400_000;
    const left = (at, from = Date.now()) => Math.abs(new Date(at).getTime() - from - day) < 10_000;
    for (const meta of [{}, { ttl: 604800 }]) {
      const kept = await write(fay, gil, meta);
      assert.ok(left((await Message.findOne({ id: kept.id }).lean()).expiresAt), 'a message lasts one day at most');
      assert.ok(left((await history(gil, 'fay')).find((m) => m.id === kept.id).expiresAt), 'the browser is told when');
    }
    const at = Date.now() + 5 * day;
    const planned = await write(fay, gil, { later: true }, at);
    assert.ok(left((await Message.findOne({ id: planned.id }).lean()).expiresAt, at), 'a scheduled one counts from delivery');
    const expiryOf = async (query) => (await File.findOne({ fileId: await upload(query) }).lean()).expiresAt;
    assert.ok(left(await expiryOf('')), 'a file lasts one day');
    assert.ok(left(await expiryOf('&ttl=604800')));
    assert.ok(left(await expiryOf('&at=' + at), at), 'a scheduled file outlives the wait');

    const stale = await upload('');
    await File.updateOne({ fileId: stale }, { expiresAt: new Date(Date.now() - 1000) });
    assert.equal((await call('/files/' + stale, { cookie: gil.cookie })).status, 404, 'an expired file is not served');
    await User.updateOne({ username: 'fay' }, { storageUsed: 200 * 1024 * 1024 });
    assert.ok(await upload(''), 'expired files stop counting against the quota');

    const notices = async (who) => (await call('/notices', { cookie: who.cookie })).json();
    const cleared = (list) => list.filter((n) => n.kind === 'cleared');
    assert.equal(cleared(await notices(gil)).length, 0, 'nothing is announced before it has disappeared');
    await Notice.updateMany({ kind: 'cleared', username: { $in: ['fay', 'gil'] } }, { at: new Date(Date.now() - 1000) });
    const mine = cleared(await notices(gil));
    assert.ok(mine.length && mine.every((n) => n.peer === 'fay' && !n.read));
    assert.ok(cleared(await notices(fay)).length, 'both people are told');
    await call('/notices/read', { cookie: gil.cookie, body: {} });
    assert.ok((await notices(gil)).every((n) => n.read));
    await fetch(`${base}/api/notices`, { method: 'DELETE', headers: { origin, cookie: gil.cookie } });
    assert.equal((await notices(gil)).length, 0);
    assert.ok((await notices(fay)).length, 'clearing yours leaves theirs');

    const rename = (who, peer, name) => fetch(`${base}/api/friends/${peer}/name`, { method: 'PUT',
      headers: { origin, cookie: who.cookie, 'content-type': 'application/json' }, body: JSON.stringify({ name }) });
    const seenBy = async (who, peer) => (await (await call('/users', { cookie: who.cookie })).json()).find((u) => u.username === peer);
    assert.equal((await rename(fay, 'gil', 'Gilly')).status, 200);
    assert.equal((await seenBy(fay, 'gil')).nickname, 'Gilly');
    assert.equal((await seenBy(gil, 'fay')).myNickname, 'Gilly', 'both sides see it');
    assert.equal((await seenBy(gil, 'fay')).nickname, '');
    assert.equal((await rename(fay, 'alice', 'x')).status, 404, 'only a friend can be renamed');
    assert.equal((await rename(fay, 'gil', 'x'.repeat(41))).status, 400);
    assert.equal((await rename(fay, 'gil', '')).status, 200);
    assert.equal((await seenBy(gil, 'fay')).myNickname, '');

    const keep = (who, peer, on) => fetch(`${base}/api/friends/${peer}/keep`, { method: 'PUT',
      headers: { origin, cookie: who.cookie, 'content-type': 'application/json' }, body: JSON.stringify({ on }) });
    const end = async (id) => (await Message.findOne({ id }).lean()).expiresAt;
    const old = await write(fay, gil), timed = await write(fay, gil, { ttl: 3600 }), attached = await upload('');
    const fileEnd = async (fileId) => (await File.findOne({ fileId }).lean()).expiresAt;
    assert.equal((await keep(fay, 'gil', true)).status, 200);
    assert.ok(left(await end(old.id)), 'one person is not enough');
    assert.equal((await seenBy(gil, 'fay')).keepTheirs, true);
    assert.ok((await notices(gil)).some((n) => n.kind === 'keep'));
    await keep(gil, 'fay', true);
    assert.ok(!await end(old.id), 'both agreed, so it stays');
    assert.ok(!await fileEnd(attached));
    assert.ok(await end(timed.id), 'a short timer still applies');
    const fresh = await write(gil, fay);
    assert.ok(!await end(fresh.id));
    assert.ok(!await fileEnd(await upload('')));
    await keep(gil, 'fay', false);
    assert.ok(left(await end(old.id)) && left(await end(fresh.id)) && left(await fileEnd(attached)), 'one person can end it');
    await keep(gil, 'fay', true);
    assert.ok(!await end(fresh.id), 'and it can be kept again');
    await fetch(`${base}/api/friends/gil`, { method: 'DELETE', headers: { origin, cookie: fay.cookie } });
    assert.ok(left(await end(fresh.id)), 'ending the friendship ends the keeping');
    assert.equal((await keep(fay, 'gil', true)).status, 404);

    await befriend('fay', 'gil');
    const note = (from, to, kind) => C.encryptMessage(from.identity, to.identity, { type: 'call', kind, id: 'c1' });
    const ring = (from, to, kind) => from.socket.emitWithAck('call', note(from, to, kind), { kind });
    assert.equal((await (await call('/ice', { cookie: fay.cookie })).json()).iceServers.length, 1);
    let heard = next(gil, 'call');
    assert.deepEqual(await ring(fay, gil, 'offer'), { ok: true });
    assert.equal((await heard).from, 'fay');
    // A second window of the callee, opened while it is still ringing, hears it too.
    const second = io(base, { transports: ['websocket'], extraHeaders: { cookie: gil.cookie, origin }, reconnection: false });
    assert.equal((await new Promise((r) => second.once('call', r))).from, 'fay');
    second.close();
    heard = next(fay, 'call');
    assert.deepEqual(await ring(gil, fay, 'answer'), { ok: true });
    await heard;
    const missedBy = async () => (await notices(gil)).filter((n) => n.kind === 'missed').length;
    assert.equal(await missedBy(), 0);
    await ring(fay, gil, 'offer');
    await ring(fay, gil, 'end');
    assert.equal(await missedBy(), 1, 'giving up before an answer is a missed call');
    assert.ok((await fay.socket.emitWithAck('call', note(gil, fay, 'offer'), { kind: 'offer' })).error, 'cannot speak for someone else');
    assert.ok((await ring(fay, { identity: alice.identity }, 'offer')).error, 'strangers cannot be called');

    fay.socket.close();
    gil.socket.close();
  });
});
