import { Fragment, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import * as C from '../../shared/crypto.js';
import { api } from './api.js';
import Admin from './Admin.jsx';
import { Icon, Avatar, Mark, ThemeButton } from './ui.jsx';

const MAX_FILE = 10 * 1024 * 1024;

const clock = (ts) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const size = (n) => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
function day(ts) {
  const d = new Date(ts).toDateString();
  if (d === new Date().toDateString()) return 'Today';
  if (d === new Date(Date.now() - 86400_000).toDateString()) return 'Yesterday';
  return new Date(ts).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
}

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
  const [search, setSearch] = useState('');
  const [searching, setSearching] = useState(false);
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [showMe, setShowMe] = useState(false);
  const searchBox = useRef(null);
  const [unread, setUnread] = useState({}); // in memory only, like the keys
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
      else {
        if (e.from !== me.username) setUnread((u) => ({ ...u, [e.from]: (u[e.from] || 0) + 1 }));
        loadUsers();
      }
    });
    return () => s.close();
  }, []);

  // Scroll only the message list. scrollIntoView could also move the whole page on phones.
  const toLatest = () => { const list = bottom.current?.parentElement; if (list) list.scrollTop = list.scrollHeight; };
  useEffect(toLatest, [messages]);

  // A phone keyboard covers the page without resizing it, so size the app to the part still visible.
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const root = document.documentElement;
    const fit = () => {
      if (view.scale > 1.01) return; // pinch zoom, not the keyboard
      root.style.setProperty('--app-height', view.height + 'px');
      root.style.setProperty('--app-top', view.offsetTop + 'px');
      toLatest();
    };
    fit();
    view.addEventListener('resize', fit);
    view.addEventListener('scroll', fit);
    return () => {
      view.removeEventListener('resize', fit);
      view.removeEventListener('scroll', fit);
    };
  }, []);

  function select(u) {
    peerRef.current = u;
    setPeer(u);
    setShowMe(false);
    setShowAdmin(false);
    setUnread(({ [u.username]: _, ...rest }) => rest);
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

  const close = () => { peerRef.current = null; setPeer(null); setShowAdmin(false); setShowMe(false); };
  function openAdmin() { close(); setShowAdmin(true); }
  function openMe() { close(); setShowMe(true); }
  function startSearch() {
    close();
    setSearching(true);
    setOnlyUnread(false);
    setTimeout(() => searchBox.current?.focus(), 50);
  }

  function trust() {
    localStorage.setItem(pinKey(me.username, peer.username), fingerprint(peer));
    setTrusted((n) => n + 1);
  }

  const unreadPeople = Object.keys(unread).length;
  const shown = users
    .filter((u) => u.username.includes(search.trim().toLowerCase()) && (!onlyUnread || unread[u.username]))
    .sort((a, b) => (unread[b.username] ? 1 : 0) - (unread[a.username] ? 1 : 0));

  return (
    <div className={'chat' + (peer || showAdmin || showMe ? ' open' : '')}>
      <aside>
        <header>
          <button className="plain" onClick={openMe} aria-label="Your profile"><Avatar name={me.username} /></button>
          <button className={'tool' + (searching ? ' on' : '')} onClick={() => { setSearching(!searching); setSearch(''); }} aria-label="Search"><Icon name="search" /></button>
          <h1>Chat</h1>
          <button className="tool" onClick={loadUsers} title="Refresh contacts" aria-label="Refresh contacts"><Icon name="refresh" /></button>
          {me.admin ? <button className="tool sun" onClick={openAdmin} title="Admin panel" aria-label="Admin panel"><Icon name="addUser" /></button>
            : <span className="tool" />}
        </header>
        {searching && <div className="search">
          <input ref={searchBox} type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search friends" aria-label="Search contacts" autoFocus />
        </div>}
        <div className="chips">
          <button className={onlyUnread ? '' : 'on'} onClick={() => setOnlyUnread(false)}>All</button>
          <button className={onlyUnread ? 'on' : ''} onClick={() => setOnlyUnread(true)}>Unread{unreadPeople > 0 && ` · ${unreadPeople}`}</button>
        </div>
        <div className="contacts">
          {shown.map((u) => {
            const n = unread[u.username];
            return <div key={u.username} className={'item' + (peer?.username === u.username ? ' active' : '') + (n ? ' unread' : '')}>
              <button className="contact" onClick={() => select(u)}>
                <Avatar name={u.username} />
                <span className="title"><b>{u.username}</b>
                  <small><i className="mark-dot" />{n ? <>New chat <span className="badge">{n}</span></> : 'Tap to chat'}</small></span>
              </button>
              <button className="tool faint" onClick={() => { select(u); setShowNumber(true); }} title="Safety number" aria-label={`Safety number with ${u.username}`}><Icon name="shield" /></button>
            </div>;
          })}
          {!shown.length && <p className="hint">{onlyUnread ? 'You are all caught up 🎉' : users.length ? 'No match' : 'No friends here yet'}</p>}
        </div>
        <button className="fab" onClick={startSearch} aria-label="New chat"><Icon name="compose" /></button>
        <nav>
          <button className={showMe || showAdmin ? '' : 'on'} onClick={close} aria-label="Chats"><Icon name="bubble" />{unreadPeople > 0 && <span className="pip" />}</button>
          {me.admin && <button className={showAdmin ? 'on' : ''} onClick={openAdmin} aria-label="Members"><Icon name="users" /></button>}
          <button className={showMe ? 'on' : ''} onClick={openMe} aria-label="Me"><Icon name="user" /></button>
        </nav>
      </aside>
      <main>
        {showAdmin ? <Admin onClose={close} onChanged={loadUsers} />
        : showMe ? <>
          <header><button className="tool back" onClick={close} aria-label="Back"><Icon name="back" /></button><h1>Me</h1><span className="tool back" /></header>
          <div className="profile">
            <Avatar name={me.username} />
            <h2>{me.username}</h2>
            <p className="note">Your messages are encrypted on this device before they are sent.</p>
            <div className="setting"><span>Light or dark</span><ThemeButton className="tool sun" /></div>
            <button className="wide" onClick={logout}>Sign out</button>
          </div>
        </>
        : !peer ? <div className="empty">
          <Mark />
          <h2>Pick a friend to chat</h2>
          <p className="note">Only the two of you can read it.</p>
        </div> : <>
          <header>
            <button className="tool back" onClick={close} aria-label="Back"><Icon name="back" /></button>
            <Avatar name={peer.username} />
            <span className="title"><b>{peer.username}</b><small><Icon name="lock" />Encrypted</small></span>
            <button className={'tool' + (showNumber ? ' on' : '')} onClick={() => setShowNumber(!showNumber)}
              title="Safety number" aria-label="Safety number"><Icon name="shield" /></button>
          </header>
          {showNumber && <div className="banner"><code>{C.safetyNumber(me, peer)}</code>
            <span>Compare this with {peer.username} in person or on a call. Both screens must match.</span></div>}
          {changed && <div className="banner danger">
            <span>{peer.username}'s encryption keys changed. This can mean someone is intercepting. Check the safety number first.</span>
            <button onClick={trust}>I checked, trust the new keys</button></div>}
          <div className="messages">
            {!messages.length && <div className="starters">
              <Avatar name={peer.username} />
              <p className="note">Nothing here yet. Only you and {peer.username} can read what comes next.</p>
              {['Hey 👋', 'Can you talk?', 'Let’s compare safety numbers'].map((t) =>
                <button key={t} onClick={() => setDraft(t)}>{t}</button>)}
            </div>}
            {messages.map((m, i) => {
              const prev = messages[i - 1];
              const newDay = !prev || day(prev.ts) !== day(m.ts);
              const first = newDay || prev.from !== m.from || m.ts - prev.ts > 5 * 60_000;
              const mine = m.from === me.username;
              return <Fragment key={m.id}>
                {newDay && <div className="day">{day(m.ts)}</div>}
                {first && <div className={'who' + (mine ? ' mine' : '')}>{mine ? 'Me' : m.from}<time dateTime={new Date(m.ts).toISOString()}>{clock(m.ts)}</time></div>}
                <div className={'msg' + (mine ? ' mine' : '') + (m.bad ? ' bad' : '')} title={clock(m.ts)}>
                  {m.body.file
                    ? <button className="file" onClick={() => download(m.body.file)}><Icon name="file" />
                        <span>{String(m.body.file.name)}<small>{size(Number(m.body.file.size) || 0)} · Download</small></span></button>
                    : String(m.body.text)}
                </div>
              </Fragment>;
            })}
            <div ref={bottom} />
          </div>
          <form className="composer" onSubmit={submit}>
            <label className="attach" title="Attach a file"><Icon name="clip" />
              <input type="file" onChange={attach} disabled={changed} aria-label="Attach a file" /></label>
            <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Send a chat" aria-label="Message" maxLength={4000} disabled={changed} />
            <button className={'send' + (draft.trim() ? ' ready' : '')} disabled={changed || !draft.trim()} aria-label="Send"
              onMouseDown={(e) => e.preventDefault()}><Icon name="send" /></button>
          </form>
        </>}
        {status && <div className="banner">{status}</div>}
      </main>
    </div>
  );
}
