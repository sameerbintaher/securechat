import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { Icon, Avatar } from './ui.jsx';
import Buddy from './Buddy.jsx';
import { Requests } from './Friends.jsx';

const KINDS = {
  cleared: ['✨', (name) => <>Your chat with <b>{name}</b> was tidied up</>, 'Messages older than 24 hours disappeared.'],
  keep: ['📌', (name) => <><b>{name}</b> wants to keep your chat</>, 'Open the chat to agree, or do nothing and it clears as usual.'],
  kept: ['📌', (name) => <>Your chat with <b>{name}</b> is now kept</>, 'You both agreed.'],
  unkept: ['⏳', (name) => <><b>{name}</b> turned off keeping your chat</>, 'Its messages go within 24 hours.'],
  missed: ['📵', (name) => <>Missed call from <b>{name}</b></>, 'Open the chat to call back.'],
  accepted: ['🤝', (name) => <><b>{name}</b> accepted your friend request</>, 'Say hello!'],
};
const ago = (at) => {
  const min = Math.floor((Date.now() - at) / 60_000);
  return min < 1 ? 'just now' : min < 60 ? `${min} min ago` : min < 1440 ? `${Math.floor(min / 60)} h ago` : `${Math.floor(min / 1440)} d ago`;
};

export default function Notices({ list, requests, users, onClose, onOpen, onChange }) {
  // What was new when you opened the page stays marked while you look at it.
  const fresh = useRef(new Set());
  list.forEach((n) => { if (!n.read) fresh.current.add(n.id); });
  const [clearing, setClearing] = useState(false);
  useEffect(() => { if (list.some((n) => !n.read)) api('/notices/read', { method: 'POST' }).catch(() => {}); }, [list]);

  function clearAll() {
    setClearing(true);
    setTimeout(() => api('/notices', { method: 'DELETE' }).catch(() => {}).finally(() => setClearing(false)), 350);
  }

  return <>
    <header>
      <button className="tool" onClick={onClose} aria-label="Back"><Icon name="back" /></button>
      <span className="title"><b>Notifications</b></span>
      {list.length > 0 && <button className="quiet" onClick={clearAll}>Clear all</button>}
    </header>
    <div className="scroll notices">
      <Requests list={requests} onChange={onChange} />
      {!list.length && !requests.length && <div className="no-news"><Buddy /><h3>All quiet here 🌙</h3><p className="note">News about your chats and friends shows up here.</p></div>}
      <ul className={clearing ? 'sweeping' : ''}>
        {list.map((n, i) => {
          const u = users.find((x) => x.username === n.peer);
          const [emoji, title, hint] = KINDS[n.kind] || KINDS.cleared;
          return <li key={n.id} ref={(el) => el?.style.setProperty('--i', Math.min(i, 8))}>
            <button className={'notice-card ' + n.kind + (fresh.current.has(n.id) ? ' new' : '')} onClick={() => u && onOpen(u)} disabled={!u}>
              <span className="face"><Avatar name={n.peer} v={u?.avatar} /><i aria-hidden="true">{emoji}</i></span>
              <span className="text"><span>{title(u?.nickname || u?.displayName || n.peer)}</span><small>{hint}</small><time>{ago(n.at)}</time></span>
            </button>
          </li>;
        })}
      </ul>
    </div>
  </>;
}
