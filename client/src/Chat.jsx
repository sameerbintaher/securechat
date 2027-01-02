import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { isControl } from '../../shared/thread.js';
import { api } from './api.js';
import Admin from './Admin.jsx';
import Profile from './Profile.jsx';
import { lastSeenText, statusOf, stateOf, watchIdle, device, ACTIVITY } from './presence.js';
import StatusPicker from './StatusPicker.jsx';
import { Icon, Avatar, ThemeButton, Sheet } from './ui.jsx';
import Buddy from './Buddy.jsx';
import { chime, syncPush, disablePush, pushEndpoint } from './notify.js';
import NotifySettings from './NotifySettings.jsx';
import { remember, forget, isRemembered, clearRemembered } from './remember.js';
import Conversation, { read, receiptsOn, keyChanged, summary } from './Conversation.jsx';
import Saved from './Saved.jsx';
import Notices from './Notices.jsx';
import Call from './Call.jsx';
import Toasts from './Toasts.jsx';
import * as C from '../../shared/crypto.js';
import { fitKeyboard } from './keyboard.js';
import { AddFriend, Requests, Blocked } from './Friends.jsx';

const hue = (name) => 'hue-' + [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 6;
const greeting = (hour = new Date().getHours()) => hour < 5 ? ['Still up', '🌙'] : hour < 12 ? ['Good morning', '☀️'] : hour < 18 ? ['Good afternoon', '🌤️'] : ['Good evening', '✨'];

const MOODS = { available: ['😊', 'Available'], busy: ['⏳', 'Busy'], away: ['🌙', 'Away'], dnd: ['🤫', 'Do not disturb'] };

export default function Chat({ me, onLogout }) {
  const [users, setUsers] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [friends, setFriends] = useState({ incoming: [], blocked: [] });
  const [adding, setAdding] = useState(null); // the username to start with, while the sheet is open
  const [peer, setPeer] = useState(null);
  const [status, setStatus] = useState('');
  const [withNumber, setWithNumber] = useState(false);
  const [showSaved, setShowSaved] = useState(false);
  const [showNotices, setShowNotices] = useState(false);
  const [notices, setNotices] = useState([]);
  const [call, setCall] = useState(null);
  const callRef = useRef(null);
  callRef.current = call;
  const seenCalls = useRef(new Set());
  const [receipts, setReceipts] = useState(receiptsOn);
  const memory = useRef({ drafts: {}, timers: {} }); // never written to disk
  const usersRef = useRef([]);
  const quietRef = useRef(false);
  const [showAdmin, setShowAdmin] = useState(false);
  const [search, setSearch] = useState('');
  const [searching, setSearching] = useState(false);
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [viewing, setViewing] = useState(''); // username whose profile is open
  const [version, setVersion] = useState(0); // bumps when any profile or presence changes
  const [mine, setMine] = useState({ avatar: 0 });
  const [doing, setDoing] = useState({}); // who is typing or uploading to you right now
  const [devices, setDevices] = useState([]);
  const [mood, setMood] = useState(false);
  const [kept, setKept] = useState(isRemembered);
  // A QR code or shared link opens that profile once you have signed in.
  const linked = useRef(new URLSearchParams(location.search).get('user'));
  const [goTo, setGoTo] = useState(() => { // set by tapping a notification
    const q = new URLSearchParams(location.search);
    return q.get('chat') ? { peer: q.get('chat'), kind: q.get('kind') } : null;
  });
  const [toasts, setToasts] = useState([]); // new messages from people whose chat is not open
  const searchBox = useRef(null);
  const [unread, setUnread] = useState({}); // in memory only, like the keys
  const [, setTrusted] = useState(0);
  const socket = useRef(null);
  const peerRef = useRef(null);
  peerRef.current = peer;
  usersRef.current = users;

  const loadMine = () => api('/profile/' + me.username).then(setMine).catch(() => {});
  const loadUsers = () => {
    api('/friends').then(setFriends).catch(() => {});
    return api('/users').then((list) => {
      setUsers(list); setLoaded(true);
      setUnread(Object.fromEntries(list.filter((u) => u.unread && u.username !== peerRef.current?.username).map((u) => [u.username, u.unread])));
    }).catch((e) => setStatus(e.message));
  };
  const loadNotices = () => api('/notices').then(setNotices).catch(() => {});
  useEffect(() => {
    loadUsers();
    loadMine();
    loadNotices();
    const who = linked.current || '';
    // A friend's link opens their profile; anyone else's offers to add them.
    if (/^[a-z0-9_]{3,24}$/.test(who)) api('/profile/' + who).then(() => setViewing(who), () => setAdding(who));
    const s = io({ transports: ['websocket'], auth: (send) => send({ device: device(), push: pushEndpoint() }) });
    syncPush(me.username).then(() => s.emit('push', pushEndpoint()));
    socket.current = s;
    const idle = watchIdle((value) => s.emit('idle', value));
    const expire = {};
    const show = (from, kind) => {
      clearTimeout(expire[from]);
      setDoing(({ [from]: _, ...rest }) => (kind === 'none' ? rest : { ...rest, [from]: kind }));
      // If the other side vanishes mid-sentence, the indicator still goes away.
      if (kind !== 'none') expire[from] = setTimeout(() => show(from, 'none'), 6000);
    };
    // A browser may freeze a page you have left instead of closing it, so say goodbye ourselves.
    const leave = () => s.disconnect();
    const back = () => { if (!s.connected) s.connect(); };
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', back);
    s.on('activity', ({ from, kind }) => show(from, kind));
    s.on('devices', setDevices);
    // Anything missed while disconnected is fetched again.
    s.on('connect', () => { setStatus(''); loadUsers(); loadMine(); loadNotices(); if (idle.current()) s.emit('idle', true); });
    s.on('disconnect', () => { setStatus('Disconnected'); setDoing({}); setDevices([]); });
    s.on('connect_error', (e) => setStatus(e.message));
    s.on('message', (e) => {
      if (e.from === me.username) return loadUsers(); // what you just sent moves that chat up
      show(e.from, 'none');
      const from = usersRef.current.find((u) => u.username === e.from);
      const opened = from && read(me, from, e);
      // Reactions, edits and pins are not new messages.
      const fresh = !opened || !isControl(opened.body);
      if (fresh && !quietRef.current && !document.hidden) chime();
      if (peerRef.current?.username === e.from) return; // the open chat handles the rest
      s.emit('delivered', [e.id], () => {});
      if (fresh && !quietRef.current && !document.hidden) {
        const text = !opened || opened.bad || keyChanged(me.username, from) ? 'New message' : summary(opened.body);
        setToasts((list) => [{ from: e.from, text, id: e.id, count: (list.find((t) => t.from === e.from)?.count || 0) + 1 }, ...list.filter((t) => t.from !== e.from)].slice(0, 3));
      }
      loadUsers();
    });
    s.on('presence', ({ username, ...change }) => {
      setUsers((list) => list.map((u) => u.username === username ? { ...u, ...change } : u));
      if (username !== me.username) setVersion((v) => v + 1);
    });
    s.on('cleared', ({ peer: who }) => {
      delete memory.current.drafts[who];
      setUnread(({ [who]: _, ...rest }) => rest);
    });
    s.on('call', async (e) => {
      if (e.to !== me.username || Math.abs(Date.now() - e.ts) > 90_000) return;
      const from = usersRef.current.find((u) => u.username === e.from) || (await api('/users').catch(() => [])).find((u) => u.username === e.from);
      if (!from || keyChanged(me.username, from)) return;
      let body;
      try { body = C.decryptMessage(me, from, e); } catch { return; }
      if (body.type !== 'call' || body.kind !== 'offer' || seenCalls.current.has(body.id)) return;
      seenCalls.current.add(body.id);
      if (callRef.current) {
        const busy = C.encryptMessage(me, from, { type: 'call', kind: 'end', id: body.id, busy: true });
        return s.emit('call', busy, { kind: 'end' }, () => {});
      }
      callRef.current = { id: body.id, username: e.from, video: !!body.video, offer: body.sdp };
      setCall(callRef.current);
    });
    s.on('notices', ({ fresh }) => {
      loadNotices();
      if (fresh && !quietRef.current && !document.hidden) chime();
    });
    s.on('seen', loadUsers);
    s.on('deleted', loadUsers);
    s.on('friends', () => { loadUsers(); setVersion((v) => v + 1); });
    s.on('profile', ({ username }) => {
      loadUsers();
      if (username === me.username) loadMine();
      else setVersion((v) => v + 1);
    });
    // "Last seen 3 min ago" has to keep counting.
    const tick = setInterval(() => setUsers((list) => [...list]), 60_000);
    return () => { clearInterval(tick); idle.stop(); window.removeEventListener('pagehide', leave); window.removeEventListener('pageshow', back); Object.values(expire).forEach(clearTimeout); s.close(); };
  }, []);

  useEffect(fitKeyboard, []);

  // A tapped notification reaches an open app as a message, and a sleeping one as a note left behind.
  useEffect(() => {
    const onMessage = (e) => { if (e.data?.open) setGoTo(e.data.open); };
    const pickUp = async () => {
      if (document.visibilityState !== 'visible' || !window.caches) return;
      const box = await caches.open('securechat-open');
      const note = await (await box.match('/open'))?.json();
      if (note && await box.delete('/open') && Date.now() - note.at < 5 * 60_000) setGoTo(note);
    };
    pickUp().catch(() => {});
    const onShow = () => pickUp().catch(() => {});
    navigator.serviceWorker?.addEventListener('message', onMessage);
    document.addEventListener('visibilitychange', onShow);
    return () => { navigator.serviceWorker?.removeEventListener('message', onMessage); document.removeEventListener('visibilitychange', onShow); };
  }, []);

  useEffect(() => {
    if (!goTo || !loaded) return;
    const friend = users.find((u) => u.username === goTo.peer);
    if (goTo.kind === 'request') openNotices();
    else if (friend) select(friend);
    setGoTo(null);
    if (location.search.includes('chat=')) history.replaceState(null, '', location.pathname);
  }, [goTo, loaded]);

  function select(u, number = false) {
    peerRef.current = u;
    setPeer(u);
    setWithNumber(number);
    setViewing('');
    setShowAdmin(false);
    setShowSaved(false);
    setShowNotices(false);
    setUnread(({ [u.username]: _, ...rest }) => rest);
    setToasts((list) => list.filter((t) => t.from !== u.username));
  }

  async function keepSignedIn(on) {
    try {
      await (on ? remember(me) : forget());
      setKept(on);
    } catch { setStatus('Could not change that. Sign in again and retry.'); }
  }

  async function logout() {
    clearRemembered(); // first, so signing out works even when offline
    await disablePush(); // a signed-out device must stop announcing your messages
    await api('/logout', { method: 'POST' }).catch(() => {});
    onLogout();
  }

  const close = () => { peerRef.current = null; setPeer(null); setShowAdmin(false); setViewing(''); setShowSaved(false); setShowNotices(false); };
  function openAdmin() { close(); setShowAdmin(true); }
  function openSaved() { close(); setShowSaved(true); }
  function openNotices() { close(); setShowNotices(true); }
  function openProfile(name) { close(); setViewing(name); }
  const openMe = () => openProfile(me.username);
  // The list carries names, pictures and presence; the open chat reads them from there.
  const current = (peer && users.find((u) => u.username === peer.username)) || peer;
  const nameOf = (u) => u.nickname || u.displayName || u.username;

  // If a friendship ends while their chat or profile is open, leave it.
  useEffect(() => {
    if (!loaded) return;
    const gone = (name) => name && name !== me.username && !users.some((u) => u.username === name);
    if (gone(peer?.username) || gone(viewing)) close();
    setUnread((u) => Object.fromEntries(Object.entries(u).filter(([name]) => !gone(name))));
  }, [users]);

  const unreadPeople = Object.keys(unread).length;
  const news = notices.filter((n) => !n.read).length + friends.incoming.length;
  const quiet = mine.availability === 'dnd';
  quietRef.current = quiet;
  // The unread count in the tab title is the one thing that calls for attention, so do not disturb silences it.
  useEffect(() => { document.title = unreadPeople && !quiet ? `(${unreadPeople}) SecureChat` : 'SecureChat'; }, [unreadPeople, quiet]);
  // Whoever you last wrote with or called comes first.
  const recent = [...users].sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0));
  const online = recent.filter((u) => u.online);
  const [hello, sign] = greeting();
  const shown = recent
    .filter((u) => `${u.username} ${u.displayName || ''} ${u.nickname || ''}`.toLowerCase().includes(search.trim().toLowerCase()) && (!onlyUnread || unread[u.username]));

  return (
    <div className={'chat' + (peer || showAdmin || viewing || showSaved || showNotices ? ' open' : '') + (quiet ? ' quiet' : '')}>
      <aside>
        <header>
          <button className="plain" onClick={openMe} aria-label="Your profile"><Avatar name={me.username} v={mine.avatar} /></button>
          <button className={'tool' + (searching ? ' on' : '')} onClick={() => { setSearching(!searching); setSearch(''); setOnlyUnread(false); }} aria-label="Search"><Icon name="search" /></button>
          <h1>Chat</h1>
          <button className="tool" onClick={loadUsers} title="Refresh contacts" aria-label="Refresh contacts"><Icon name="refresh" /></button>
          <button key={news} className={'tool bell' + (news ? ' ringing' : '')} onClick={openNotices} title="Notifications" aria-label="Notifications">
            <Icon name="bell" />{news > 0 && <span className="count-pip">{news > 9 ? '9+' : news}</span>}
          </button>
        </header>
        {searching && <div className="search">
          <input ref={searchBox} type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search friends" aria-label="Search contacts" autoFocus />
        </div>}
        {!searching && <div className="greet">
          <div><h2>{hello}, {mine.displayName || me.username} <i aria-hidden="true">{sign}</i></h2>
            <p>{unreadPeople ? `${unreadPeople} new ${unreadPeople === 1 ? 'chat is' : 'chats are'} waiting 💌` : online.length ? `${online.length} ${online.length === 1 ? 'friend is' : 'friends are'} here right now` : 'Send someone a little hello 👋'}</p></div>
          <Buddy happy={unreadPeople > 0} />
        </div>}
        {!searching && online.length > 0 && <div className="pals" aria-label="Online now">
          {online.map((u) => <button key={u.username} className={'pal ' + hue(u.username)} onClick={() => select(u)} aria-label={`Open chat with ${nameOf(u)}, online`}>
            <span className="face"><Avatar name={u.username} v={u.avatar} /><span className={'live ' + stateOf(u)} /></span>
            <small className="clip">{nameOf(u)}</small>
          </button>)}
        </div>}
        <div className="chips">
          <button className={onlyUnread ? '' : 'on'} onClick={() => setOnlyUnread(false)}>All</button>
          <button className={onlyUnread ? 'on' : ''} onClick={() => setOnlyUnread(true)}>Unread{unreadPeople > 0 && ` · ${unreadPeople}`}</button>
        </div>
        <div className="contacts">
          <Requests list={friends.incoming} onChange={loadUsers} />
          {shown.map((u) => {
            const n = unread[u.username];
            return <div key={u.username} className={'item ' + hue(u.username) + (peer?.username === u.username ? ' active' : '') + (n ? ' unread' : '')}>
              <button className="contact" onClick={() => select(u)}>
                <span className="face"><Avatar name={u.username} v={u.avatar} />{u.online && <span className={'live ' + stateOf(u)} title={lastSeenText(u)} />}</span>
                <span className="title"><b>{nameOf(u)}</b>
                  <small><i className="mark-dot" />{doing[u.username] ? <span className="clip doing">{ACTIVITY[doing[u.username]]} <span className="dots3" aria-hidden="true"><i /><i /><i /></span></span> : n ? <>New chat <span className="badge">{n}</span></> : <span className="clip">{memory.current.drafts[u.username]?.trim() && u.username !== peer?.username ? 'Draft: ' + memory.current.drafts[u.username] : statusOf(u) || lastSeenText(u) || 'Tap to chat'}</span>}</small></span>
              </button>
              <button className="tool faint" onClick={() => select(u, true)} title="Safety number" aria-label={`Safety number with ${u.username}`}><Icon name="shield" /></button>
            </div>;
          })}
          {!shown.length && <p className="hint"><Buddy />{onlyUnread ? 'You are all caught up 🎉' : users.length ? 'No match' : 'No friends yet. Tap + to add one.'}</p>}
        </div>
        <button className="fab" onClick={() => setAdding('')} aria-label="Add friend"><Icon name="addUser" /></button>
        {adding !== null && <AddFriend me={me.username} start={adding} friends={users} onClose={() => setAdding(null)} onChange={loadUsers} />}
        <nav>
          <button className={viewing || showAdmin ? '' : 'on'} onClick={close} aria-label="Chats"><Icon name="bubble" />{(unreadPeople > 0 || friends.incoming.length > 0) && <span className="pip" />}</button>
          {me.admin && <button className={showAdmin ? 'on' : ''} onClick={openAdmin} aria-label="Admin panel"><Icon name="users" /></button>}
          <button className={viewing === me.username ? 'on' : ''} onClick={openMe} aria-label="Me"><Icon name="user" /></button>
        </nav>
      </aside>
      <main>
        {showAdmin ? <Admin onClose={close} onChanged={loadUsers} />
        : viewing ? <Profile key={viewing} username={viewing} version={version} onClose={close} friend={users.find((u) => u.username === viewing)}
            onMessage={(name) => { const u = users.find((x) => x.username === name); if (u) select(u); }} onFriendsChanged={loadUsers}>
            {viewing === me.username && <div className="me-settings">
              <button className="mood" onClick={() => setMood(true)}>
                <i aria-hidden="true">{MOODS[mine.availability || 'available'][0]}</i>
                <span>{statusOf(mine) || 'What are you up to?'}<small>{MOODS[mine.availability || 'available'][1]} · tap to change</small></span>
              </button>
              {mood && <Sheet label="Your mood" onClose={() => setMood(false)}>
                <StatusPicker mine={mine} devices={devices} currentId={socket.current?.id} onSaved={loadMine} />
                <button className="glass" onClick={() => setMood(false)}>Done</button>
              </Sheet>}
              <button className="setting" onClick={openSaved}><span>⭐ Saved messages</span><Icon name="star" /></button>
              <label className="setting"><span>👀 Read receipts<small>Let others see when you have read their messages</small></span>
                <input type="checkbox" checked={receipts} onChange={(e) => { localStorage.setItem('receipts', e.target.checked ? 'on' : 'off'); setReceipts(e.target.checked); }} /></label>
              <label className="setting"><span>🔑 Keep me signed in<small>Only on your own device. Lasts until 12 hours after you signed in.</small></span>
                <input type="checkbox" checked={kept} onChange={(e) => keepSignedIn(e.target.checked)} /></label>
              <NotifySettings username={me.username} socket={socket.current} quiet={quiet} />
              <div className="setting"><span>🌗 Light or dark</span><ThemeButton className="tool sun" /></div>
              <Blocked names={friends.blocked} onChange={loadUsers} />
              <button className="wide" onClick={logout}>Sign out</button>
            </div>}
          </Profile>
        : showNotices ? <Notices list={notices} requests={friends.incoming} users={users} onClose={close} onOpen={select} onChange={loadUsers} />
        : showSaved ? <Saved me={me} users={users} onClose={openMe} onOpen={select} />
        : !peer ? <div className="empty">
          <Buddy />
          <h2>Pick a friend to chat</h2>
          <p className="note">Only the two of you can read it.</p>
        </div>
        : <Conversation key={peer.username} me={me} peer={current} users={users} socket={socket.current} memory={memory.current}
            activity={doing[peer.username]} startWithNumber={withNumber} onBack={close} onProfile={() => openProfile(peer.username)} onKeep={loadUsers}
            onCall={(video) => { if (!callRef.current) setCall({ id: crypto.randomUUID(), username: peer.username, video }); }} />}
        {status && <div className="banner">{status}</div>}
        <Toasts list={toasts} users={users} nameOf={nameOf} onOpen={select} onDone={(from) => setToasts((list) => list.filter((t) => t.from !== from))} />
        {call && users.find((u) => u.username === call.username) && (() => {
          const other = users.find((u) => u.username === call.username);
          return <Call key={call.id} me={me} peer={other} name={nameOf(other)} call={call} socket={socket.current} onClose={() => setCall(null)} />;
        })()}
      </main>
    </div>
  );
}
