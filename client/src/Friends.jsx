import { useState } from 'react';
import { api } from './api.js';
import { Avatar, Sheet } from './ui.jsx';

export function AddFriend({ me, start, friends, onClose, onChange }) {
  const [name, setName] = useState(start);
  const [note, setNote] = useState('');
  const [sent, setSent] = useState(false);

  async function send(ev) {
    ev.preventDefault();
    const username = name.trim().replace(/^@/, '').toLowerCase();
    if (username === me) return setNote('That is you 🙂');
    if (friends.some((u) => u.username === username)) return setNote('You are already friends.');
    try {
      await api('/friends/request', { body: { username } });
      setSent(true);
      setNote(`If @${username} exists, your request is on its way.`);
      setName('');
      onChange();
    } catch (e) { setNote(e.message === 'bad request' ? 'Usernames use a-z, 0-9 and _ (3 to 24).' : e.message); }
  }

  return <Sheet label="Add a friend" onClose={onClose}>
    <div className="cake" aria-hidden="true"><span key={note}>{sent ? '💌' : '🤝'}</span></div>
    <h3>Add a friend</h3>
    <p className="note">Type their exact username. They see you only if they accept. Your username is <b>@{me}</b>.</p>
    <form className="add-friend" onSubmit={send}>
      <input value={name} onChange={(e) => { setName(e.target.value); setNote(''); }} placeholder="username" autoCapitalize="none" autoCorrect="off" maxLength={25} aria-label="Friend's username" required />
      <button>Send request</button>
    </form>
    {note && <p className="note" role="status">{note}</p>}
    <button className="glass" onClick={onClose}>Close</button>
  </Sheet>;
}

export function Requests({ list, onChange }) {
  const act = (request) => request().catch(() => {}).finally(onChange);
  return list.map((p) => <div key={p.username} className="request">
    <Avatar name={p.username} v={p.avatar} />
    <span><b>{p.displayName || p.username}</b><small>@{p.username} wants to be friends</small></span>
    <div>
      <button onClick={() => act(() => api('/friends/accept', { body: { username: p.username } }))}>Accept</button>
      <button className="quiet" onClick={() => act(() => api('/friends/' + p.username, { method: 'DELETE' }))}>Decline</button>
      <button className="quiet" onClick={() => act(() => api('/friends/block', { body: { username: p.username } }))}>Block</button>
    </div>
  </div>);
}

export function FriendActions({ username, name, onChange }) {
  const [ask, setAsk] = useState(''); // 'remove' or 'block'
  const go = async () => {
    await (ask === 'block' ? api('/friends/block', { body: { username } }) : api('/friends/' + username, { method: 'DELETE' })).catch(() => {});
    setAsk('');
    onChange();
  };
  return <div className="actions">
    <button className="quiet" onClick={() => setAsk('remove')}>Remove friend</button>
    <button className="quiet" onClick={() => setAsk('block')}>Block</button>
    {ask && <Sheet label="Please confirm" onClose={() => setAsk('')}>
      <h3>{ask === 'block' ? `Block ${name}?` : `Remove ${name}?`}</h3>
      <p className="note">You will disappear from each other’s lists and cannot send messages.
        {ask === 'block' ? ' They also cannot send you new requests.' : ' Your old messages come back if you become friends again.'}</p>
      <div className="actions"><button className="glass" onClick={() => setAsk('')}>Cancel</button><button className="danger" onClick={go}>{ask === 'block' ? 'Block' : 'Remove'}</button></div>
    </Sheet>}
  </div>;
}

export function Blocked({ names, onChange }) {
  return names.map((n) => <div key={n} className="setting"><span>🚫 @{n}<small>Blocked</small></span>
    <button className="quiet" onClick={() => api('/friends/block/' + n, { method: 'DELETE' }).catch(() => {}).finally(onChange)}>Unblock</button></div>);
}
