import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../shared/crypto.js';

await C.ready();
const make = (name) => {
  const { wrapKey } = C.deriveFromPassword('correct horse battery', C.newSalt());
  return C.createIdentity(name, wrapKey).identity;
};
const alice = make('alice'), bob = make('bob'), eve = make('eve');

test('both sides can read, a third party cannot', () => {
  const e = C.encryptMessage(alice, bob, { text: 'hi' });
  assert.equal(C.decryptMessage(bob, alice, e).text, 'hi');
  assert.equal(C.decryptMessage(alice, bob, e).text, 'hi');
  assert.throws(() => C.decryptMessage(eve, alice, e));
  assert.ok(!JSON.stringify(e).includes('"hi"'));
});

test('any tampering is detected', () => {
  const e = C.encryptMessage(alice, bob, { text: 'pay 10' });
  for (const change of [{ ts: e.ts + 1 }, { from: 'eve' }, { to: 'eve' }, { id: 'AAAA' },
    { ct: C.encryptMessage(alice, bob, { text: 'pay 99' }).ct }])
    assert.throws(() => C.decryptMessage(bob, alice, { ...e, ...change }));
});

test('a forged sender is rejected', () => {
  const forged = C.encryptMessage({ ...eve, username: 'alice' }, bob, { text: 'x' });
  assert.throws(() => C.decryptMessage(bob, alice, forged), /bad signature/);
});

test('password unlocks keys, wrong password does not', () => {
  const salt = C.newSalt();
  const a = C.deriveFromPassword('a long password', salt);
  const { identity, keyBundle } = C.createIdentity('carol', a.wrapKey);
  assert.equal(C.openIdentity('carol', keyBundle, a.wrapKey).boxPublic, identity.boxPublic);
  assert.throws(() => C.openIdentity('carol', keyBundle, C.deriveFromPassword('wrong password!', salt).wrapKey));
});

test('files round-trip and reject modification', () => {
  const f = C.encryptFile(new TextEncoder().encode('secret file'));
  assert.equal(new TextDecoder().decode(C.decryptFile(f.ct, f.key, f.nonce)), 'secret file');
  f.ct[0] ^= 1;
  assert.throws(() => C.decryptFile(f.ct, f.key, f.nonce));
});

test('safety number matches on both sides', () => {
  assert.equal(C.safetyNumber(alice, bob), C.safetyNumber(bob, alice));
  assert.notEqual(C.safetyNumber(alice, bob), C.safetyNumber(alice, eve));
});
