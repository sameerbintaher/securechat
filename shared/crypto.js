// All encryption happens here, in the browser. Primitives come from libsodium.
// Call ready() once before using anything else.
import sodium from 'libsodium-wrappers-sumo';

export const ready = () => sodium.ready;

const b64 = (u8) => sodium.to_base64(u8, sodium.base64_variants.ORIGINAL);
const un64 = (s) => sodium.from_base64(s, sodium.base64_variants.ORIGINAL);
const utf8 = (s) => sodium.from_string(s);

export const newSalt = () => b64(sodium.randombytes_buf(sodium.crypto_pwhash_SALTBYTES));

// One password, two independent keys: authKey goes to the server, wrapKey never leaves the browser.
export function deriveFromPassword(password, salt) {
  const out = sodium.crypto_pwhash(64, password, un64(salt),
    3, 64 * 1024 * 1024, sodium.crypto_pwhash_ALG_ARGON2ID13);
  return { authKey: b64(out.slice(0, 32)), wrapKey: out.slice(32) };
}

function seal(plain, aad, key) {
  const nonce = sodium.randombytes_buf(sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES);
  const ct = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(plain, aad, null, nonce, key);
  return { nonce, ct };
}
const open = (ct, nonce, aad, key) =>
  sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(null, ct, aad, nonce, key);

export function createIdentity(username, wrapKey) {
  const sign = sodium.crypto_sign_keypair();
  const box = sodium.crypto_box_keypair();
  const secrets = JSON.stringify({ s: b64(sign.privateKey), b: b64(box.privateKey) });
  const { nonce, ct } = seal(utf8(secrets), `keys:${username}`, wrapKey);
  const identity = {
    username,
    signPublic: b64(sign.publicKey), signSecret: sign.privateKey,
    boxPublic: b64(box.publicKey), boxSecret: box.privateKey,
  };
  return { identity, keyBundle: { nonce: b64(nonce), ct: b64(ct) } };
}

// Public keys are rebuilt from the decrypted secrets, so the server cannot substitute your own.
export function openIdentity(username, keyBundle, wrapKey) {
  const s = JSON.parse(sodium.to_string(
    open(un64(keyBundle.ct), un64(keyBundle.nonce), `keys:${username}`, wrapKey)));
  const signSecret = un64(s.s);
  const boxSecret = un64(s.b);
  return {
    username,
    signPublic: b64(sodium.crypto_sign_ed25519_sk_to_pk(signSecret)), signSecret,
    boxPublic: b64(sodium.crypto_scalarmult_base(boxSecret)), boxSecret,
  };
}

// For "keep me signed in": wrap the keys with a fresh random key that is stored somewhere else.
export function lockIdentity(me) {
  const key = sodium.crypto_aead_xchacha20poly1305_ietf_keygen();
  const secrets = JSON.stringify({ s: b64(me.signSecret), b: b64(me.boxSecret) });
  const { nonce, ct } = seal(utf8(secrets), `keys:${me.username}`, key);
  return { key: b64(key), blob: { username: me.username, nonce: b64(nonce), ct: b64(ct) } };
}
export const unlockIdentity = (blob, key) => openIdentity(blob.username, blob, un64(key));

const header = (e) => JSON.stringify([e.v, e.id, e.from, e.to, e.ts]);
const signedBytes = (e) =>
  utf8(JSON.stringify([e.v, e.id, e.from, e.to, e.ts, e.nonce, e.ct, e.keys.from, e.keys.to]));

// A fresh key for every message, sealed to each side, then the whole envelope is signed.
export function encryptMessage(me, peer, payload, ts = Date.now()) {
  if (peer.username === me.username) throw new Error('cannot message yourself');
  const e = { v: 1, id: b64(sodium.randombytes_buf(18)), from: me.username, to: peer.username, ts };
  const key = sodium.crypto_aead_xchacha20poly1305_ietf_keygen();
  const { nonce, ct } = seal(utf8(JSON.stringify(payload)), header(e), key);
  e.nonce = b64(nonce);
  e.ct = b64(ct);
  e.keys = {
    from: b64(sodium.crypto_box_seal(key, un64(me.boxPublic))),
    to: b64(sodium.crypto_box_seal(key, un64(peer.boxPublic))),
  };
  e.sig = b64(sodium.crypto_sign_detached(signedBytes(e), me.signSecret));
  return e;
}

export const verifyEnvelope = (e, signPublic) =>
  sodium.crypto_sign_verify_detached(un64(e.sig), signedBytes(e), un64(signPublic));

export function decryptMessage(me, peer, e) {
  const mine = e.from === me.username && e.to === peer.username;
  const theirs = e.from === peer.username && e.to === me.username;
  if (!mine && !theirs) throw new Error('message belongs to another conversation');
  if (!verifyEnvelope(e, mine ? me.signPublic : peer.signPublic)) throw new Error('bad signature');
  const key = sodium.crypto_box_seal_open(
    un64(mine ? e.keys.from : e.keys.to), un64(me.boxPublic), me.boxSecret);
  return JSON.parse(sodium.to_string(open(un64(e.ct), un64(e.nonce), header(e), key)));
}

export function encryptFile(bytes) {
  const key = sodium.crypto_aead_xchacha20poly1305_ietf_keygen();
  const { nonce, ct } = seal(bytes, 'file', key);
  return { key: b64(key), nonce: b64(nonce), ct };
}
export const decryptFile = (ct, key, nonce) => open(ct, un64(nonce), 'file', un64(key));

// Both people see the same number. A mismatch means someone swapped a key.
export function safetyNumber(a, b) {
  const parts = [a, b].map((u) => JSON.stringify([u.username, u.signPublic, u.boxPublic])).sort();
  const h = sodium.crypto_generichash(30, utf8(parts.join('|')));
  const groups = [];
  for (let i = 0; i < 30; i += 5) {
    let n = 0;
    for (const byte of h.slice(i, i + 5)) n = (n * 256 + byte) % 100000;
    groups.push(String(n).padStart(5, '0'));
  }
  return groups.join(' ');
}
