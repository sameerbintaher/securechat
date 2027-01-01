// Needs a MongoDB: TEST_MONGO_URL=mongodb://127.0.0.1:27017/securechat-test npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { io } from 'socket.io-client';
import * as C from '../shared/crypto.js';
import { createServer } from '../server/app.js';
import { Invite, Message } from '../server/models.js';
import { sha256 } from '../server/security.js';

const url = process.env.TEST_MONGO_URL;
const origin = 'http://app.test';

test('server', { skip: !url && 'set TEST_MONGO_URL' }, async (t) => {
  await C.ready();
  await mongoose.connect(url);
  await mongoose.connection.dropDatabase();
  const { server, io: sio } = await createServer({ origin, secret: 'x'.repeat(40), authLimit: 100, adminUsername: 'bob' });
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
});
