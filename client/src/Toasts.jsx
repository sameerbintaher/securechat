import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Avatar } from './ui.jsx';

function Toast({ toast, user, name, onOpen, onDone }) {
  // Each new message from the same person starts the clock again.
  useEffect(() => {
    const t = setTimeout(onDone, 6000);
    return () => clearTimeout(t);
  }, [toast.id]);
  return <div className="note-pop">
    <button className="note-open" onClick={() => { onDone(); onOpen(user); }}>
      <Avatar name={user.username} v={user.avatar} />
      <span><b className="clip">{name}{toast.count > 1 && <i>{toast.count} new</i>}</b><small className="clip">{toast.text}</small></span>
    </button>
    <button className="note-close" onClick={onDone} aria-label={'Dismiss the message from ' + name}>✕</button>
  </div>;
}

// Banners for messages from people whose chat you are not looking at, newest on top.
export default function Toasts({ list, users, nameOf, onOpen, onDone }) {
  return createPortal(<div className="note-pops" role="status">
    {list.map((t) => {
      const user = users.find((u) => u.username === t.from);
      return user && <Toast key={t.from} toast={t} user={user} name={nameOf(user)} onOpen={onOpen} onDone={() => onDone(t.from)} />;
    })}
  </div>, document.body);
}
