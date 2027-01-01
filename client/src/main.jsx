import { createRoot } from 'react-dom/client';
import { useState, useEffect } from 'react';
import * as C from '../../shared/crypto.js';
import Chat from './Chat.jsx';
import { api } from './api.js';
import './style.css';
import './fx.js';
import Buddy, { Sky } from './Buddy.jsx';
import { ThemeButton } from './ui.jsx';
import { remember, resume, forget, isRemembered, clearRemembered } from './remember.js';

function Login({ onLogin }) {
  const [register, setRegister] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState(0);
  const [shy, setShy] = useState(false);
  const [keep, setKeep] = useState(false);

  async function submit(ev) {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target));
    const username = f.username.trim().toLowerCase();
    setError('');
    if (register && f.password.length < 12) return setError('Use at least 12 characters.');
    if (register && f.password !== f.confirm) return setError('Passwords do not match.');
    setBusy(true);
    // Whatever was remembered here before belongs to an earlier sign-in.
    clearRemembered();
    const enter = async (me) => {
      if (keep) await remember(me).catch(() => {}); // signing in still works if this browser cannot store anything
      onLogin(me);
    };
    await new Promise((r) => setTimeout(r, 30)); // let the spinner paint before the slow key derivation
    try {
      await C.ready();
      if (register) {
        const salt = C.newSalt();
        const { authKey, wrapKey } = C.deriveFromPassword(f.password, salt);
        const { identity, keyBundle } = C.createIdentity(username, wrapKey);
        const { admin } = await api('/register', { body: { username, invite: f.invite.trim(), salt, authKey, keyBundle,
          signPublic: identity.signPublic, boxPublic: identity.boxPublic } });
        await enter({ ...identity, admin });
      } else {
        const { salt } = await api('/salt?username=' + encodeURIComponent(username));
        const { authKey, wrapKey } = C.deriveFromPassword(f.password, salt);
        const { keyBundle, admin } = await api('/login', { body: { username, authKey } });
        await enter({ ...C.openIdentity(username, keyBundle, wrapKey), admin });
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="welcome"><ThemeButton className="tool glass corner" /><Sky /><form className={'login' + (error ? ' oops' : '')} key={register ? 'new' : 'back'} onSubmit={submit}
      onInput={(e) => e.target.name === 'username' && setTyped(e.target.value.length)}
      onFocus={(e) => setShy(e.target.type === 'password')} onBlur={() => setShy(false)}>
      <Buddy look={typed - 8} shy={shy} happy={busy} />
      <h1>SecureChat</h1>
      <p className="note">{shy ? 'Not looking, promise 🙈' : register ? 'Yay, a new friend! 🎉' : 'Private, end-to-end encrypted messaging'}</p>
      <input name="username" placeholder="Username (a-z, 0-9, _)" pattern="[A-Za-z0-9_]{3,24}" autoComplete="username" required />
      <input name="password" type="password" placeholder="Password" autoComplete={register ? 'new-password' : 'current-password'} required />
      {register && <>
        <input name="confirm" type="password" placeholder="Repeat password" autoComplete="new-password" required />
        <input name="invite" placeholder="Invite code" autoComplete="off" required />
        <p className="note">There is no password reset. If you lose it, your messages are gone.</p>
      </>}
      <label className="keep"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
        <span>Keep me signed in<small>For 12 hours. Only on your own device: anyone who can open it can read your chats.</small></span></label>
      {error && <p className="error">{error}</p>}
      <button disabled={busy}>{busy ? 'Working…' : register ? 'Create account' : 'Sign in'}</button>
      <button type="button" className="link" onClick={() => { setRegister(!register); setError(''); }}>
        {register ? 'I already have an account' : 'I have an invite code'}
      </button>
    </form></div>
  );
}

function App() {
  const [me, setMe] = useState(null);
  const [resuming, setResuming] = useState(isRemembered);
  // Keys live in memory. Unless "keep me signed in" is on, closing or reloading the tab means signing in again.
  useEffect(() => {
    C.ready();
    if (resuming) resume().then(setMe).catch(() => {}).finally(() => setResuming(false));
  }, []);
  if (resuming) return <div className="welcome"><div className="login"><Buddy happy /><p className="note">Opening your chats…</p></div></div>;
  return me ? <Chat me={me} onLogout={async () => { await forget(); location.reload(); }} /> : <Login onLogin={setMe} />;
}

createRoot(document.getElementById('root')).render(<App />);
