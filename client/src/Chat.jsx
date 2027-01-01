import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import * as C from '../../shared/crypto.js';
import { api } from './api.js';
import Admin from './Admin.jsx';

const MAX_FILE = 10 * 1024 * 1024;

// Remember each contact's keys the first time we see them; warn loudly if they ever change.
const pinKey = (me, peer) => `pin:${me}:${peer}`;
const fingerprint = (u) => `${u.signPublic}.${u.boxPublic}`;
function keyChanged(me, u) {
  try {
    const saved = localStorage.getItem(pinKey(me, u.username));
    if (!saved) localStorage.setItem(pinKey(me, u.username), fingerprint(u));
    return !!saved && saved !== fingerprint(u);
  } catch { return false; }
}

export default function Chat({ me, onLogout }) {
  const [users, setUsers] = useState([]);
  const [peer, setPeer] = useState(null);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [status, setStatus] = useState('');
  const [showNumber, setShowNumber] = useState(false);
  const [showAdmin, setShowAdmin] = useState(false);
  const [, setTrusted] = useState(0);
  const socket = useRef(null);
  const peerRef = useRef(null);
  const bottom = useRef(null);
  peerRef.current = peer;

  const changed = peer && keyChanged(me.username, peer);

  function read(p, e) {
    try { return { ...e, body: C.decryptMessage(me, p, e) }; }
    catch { return { ...e, body: { text: '⚠ This message failed verification' }, bad: true }; }
  }
  const merge = (list) => setMessages((old) =>
    [...new Map([...old, ...list].map((m) => [m.id, m])).values()].sort((a, b) => a.ts - b.ts));

  const loadUsers = () => api('/users').then(setUsers).catch((e) => setStatus(e.message));
  async function loadHistory(p) {
    const list = await api('/messages/' + p.username);
    if (peerRef.current?.username === p.username) merge(list.map((e) => read(p, e)));
  }

  useEffect(() => {
    loadUsers();
    const s = io({ transports: ['websocket'] });
    socket.current = s;
    s.on('connect', () => { setStatus(''); if (peerRef.current) loadHistory(peerRef.current).catch(() => {}); });
    s.on('disconnect', () => setStatus('Disconnected'));
    s.on('connect_error', (e) => setStatus(e.message));
    s.on('message', (e) => {
      const p = peerRef.current;
      if (p && [e.from, e.to].includes(p.username)) merge([read(p, e)]);
      else loadUsers();
    });
    return () => s.close();
  }, []);

  useEffect(() => { bottom.current?.scrollIntoView(); }, [messages]);

  function select(u) {
    peerRef.current = u;
    setPeer(u);
    setShowAdmin(false);
    setMessages([]);
    setShowNumber(false);
    loadHistory(u).catch((e) => setStatus(e.message));
  }

  async function send(payload) {
    const envelope = C.encryptMessage(me, peer, payload);
    const res = await socket.current.timeout(8000).emitWithAck('send', envelope);
    if (res.error) throw new Error(res.error);
    setStatus('');
  }

  async function submit(ev) {
    ev.preventDefault();
    const text = draft.trim();
    if (!text) return;
    try { await send({ text }); setDraft(''); } catch (e) { setStatus('Not sent: ' + e.message); }
  }

  async function attach(ev) {
    const file = ev.target.files[0];
    ev.target.value = '';
    if (!file) return;
    if (file.size > MAX_FILE) return setStatus('Files are limited to 10 MB');
    try {
      setStatus('Encrypting and uploading…');
      const { key, nonce, ct } = C.encryptFile(new Uint8Array(await file.arrayBuffer()));
      const { fileId } = await api('/files?to=' + peer.username, { raw: ct });
      await send({ file: { fileId, key, nonce, name: file.name.slice(0, 200), size: file.size } });
    } catch (e) { setStatus('Not sent: ' + e.message); }
  }

  async function download(f) {
    try {
      const plain = C.decryptFile(await api('/files/' + encodeURIComponent(f.fileId)), f.key, f.nonce);
      // Always saved as a download, never rendered inside the app.
      const url = URL.createObjectURL(new Blob([plain], { type: 'application/octet-stream' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: f.name });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch { setStatus('Could not download or verify that file'); }
  }

  async function logout() {
    await api('/logout', { method: 'POST' }).catch(() => {});
    onLogout();
  }

  function openAdmin() {
    peerRef.current = null;
    setPeer(null);
    setShowAdmin(true);
  }

  function trust() {
    localStorage.setItem(pinKey(me.username, peer.username), fingerprint(peer));
    setTrusted((n) => n + 1);
  }

  return (
    <div className={'chat' + (peer || showAdmin ? ' open' : '')}>
      <aside>
        <header><b>{me.username}</b><button className="link" onClick={logout}>Sign out</button></header>
        {users.map((u) => (
          <button key={u.username} className={'contact' + (peer?.username === u.username ? ' active' : '')} onClick={() => select(u)}>
            {u.username}
          </button>
        ))}
        <button className="link" onClick={loadUsers}>Refresh contacts</button>
        {me.admin && <button className="link" onClick={openAdmin}>Admin panel</button>}
      </aside>
      <main>
        {showAdmin ? <Admin onClose={() => setShowAdmin(false)} onChanged={loadUsers} />
        : !peer ? <p className="empty">Pick a contact</p> : <>
          <header>
            <button className="link back" onClick={() => { peerRef.current = null; setPeer(null); }}>Back</button>
            <b>{peer.username}</b>
            <button className="link" onClick={() => setShowNumber(!showNumber)}>Safety number</button>
          </header>
          {showNumber && <div className="banner"><code>{C.safetyNumber(me, peer)}</code>
            <span>Compare this with {peer.username} in person or on a call. Both screens must match.</span></div>}
          {changed && <div className="banner danger">
            <span>{peer.username}'s encryption keys changed. This can mean someone is intercepting. Check the safety number first.</span>
            <button onClick={trust}>I checked, trust the new keys</button></div>}
          <div className="messages">
            {messages.map((m) => (
              <div key={m.id} className={'bubble' + (m.from === me.username ? ' mine' : '') + (m.bad ? ' bad' : '')}>
                {m.body.file
                  ? <button className="link" onClick={() => download(m.body.file)}>📎 {String(m.body.file.name)}</button>
                  : <span>{String(m.body.text)}</span>}
                <time>{new Date(m.ts).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</time>
              </div>
            ))}
            <div ref={bottom} />
          </div>
          <form className="composer" onSubmit={submit}>
            <label className="attach" title="Attach a file">📎<input type="file" onChange={attach} disabled={changed} /></label>
            <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Message" maxLength={4000} disabled={changed} />
            <button disabled={changed}>Send</button>
          </form>
        </>}
        {status && <div className="banner">{status}</div>}
      </main>
    </div>
  );
}
