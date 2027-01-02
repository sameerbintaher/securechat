import { useEffect, useState } from 'react';
import { buildThread } from '../../shared/thread.js';
import { api } from './api.js';
import { Icon, Avatar } from './ui.jsx';
import Rich from './Rich.jsx';
import { read } from './Conversation.jsx';

export default function Saved({ me, users, onClose, onOpen }) {
  const [items, setItems] = useState(null);

  useEffect(() => {
    (async () => {
      const starred = await api('/starred');
      const peers = [...new Set(starred.map((m) => (m.from === me.username ? m.to : m.from)))];
      const found = [];
      // Each chat is rebuilt so that saved messages show their latest edit.
      for (const name of peers) {
        const peer = users.find((u) => u.username === name);
        if (!peer) continue;
        const thread = buildThread((await api('/messages/' + name)).map((e) => read(me, peer, e)));
        found.push(...thread.filter((m) => m.starred && !m.once).map((m) => ({ ...m, peer })));
      }
      setItems(found.sort((a, b) => b.ts - a.ts));
    })().catch(() => setItems([]));
  }, [users.length]);

  return <>
    <header>
      <button className="tool" onClick={onClose} aria-label="Back"><Icon name="back" /></button>
      <span className="title"><b>Saved messages</b></span>
    </header>
    <div className="scroll saved">
      {!items ? <p className="hint">Loading…</p> : !items.length && <p className="hint">Star a message to find it here. Messages disappear after 24 hours unless you both keep the chat.</p>}
      {items?.map((m) => <div key={m.id} className="saved-item">
        <Avatar name={m.peer.username} v={m.peer.avatar} />
        <div><b>{m.from === me.username ? `Me to ${m.peer.nickname || m.peer.displayName || m.peer.username}` : m.peer.nickname || m.peer.displayName || m.peer.username}</b>
          <p>{m.body.text !== undefined ? <Rich text={String(m.body.text)} /> : m.body.file ? '📎 ' + m.body.file.name : 'Sticker'}</p>
          <button className="link" onClick={() => onOpen(m.peer)}>Open chat</button></div>
      </div>)}
    </div>
  </>;
}
