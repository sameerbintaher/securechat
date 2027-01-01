import { useEffect, useState } from 'react';
import { api } from './api.js';
import { Icon, Avatar, photoUrl } from './ui.jsx';
import { lastSeenText, stateOf, statusOf } from './presence.js';
import EditProfile from './EditProfile.jsx';
import QR from './QR.jsx';

const SOCIAL = {
  instagram: ['Instagram', 'https://instagram.com/'], x: ['X', 'https://x.com/'], github: ['GitHub', 'https://github.com/'],
  linkedin: ['LinkedIn', 'https://linkedin.com/in/'], youtube: ['YouTube', 'https://youtube.com/@'],
};
const date = (d) => new Date(d + 'T00:00').toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' });

// version changes whenever anyone's profile or presence changes, so the page stays current.
export default function Profile({ username, version, onClose, onMessage, children }) {
  const [data, setData] = useState(null);
  const [editing, setEditing] = useState(false);
  const [qr, setQr] = useState(false);
  const [error, setError] = useState('');

  const load = () => api('/profile/' + username).then((d) => { setData(d); setError(''); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [username, version]);

  const p = data && (data.own ? data.profile : data);
  if (editing && data) {
    return <EditProfile data={data} onSaved={setData} onReload={load} onClose={() => setEditing(false)} />;
  }

  return <>
    <header>
      <button className="tool" onClick={onClose} aria-label="Back"><Icon name="back" /></button>
      <span className="title"><b>{data?.own ? 'My profile' : 'Profile'}</b></span>
      <button className="tool" onClick={() => setQr(true)} title="QR code" aria-label="QR code"><Icon name="qr" /></button>
    </header>
    <div className="scroll">
      {error && <p className="hint error">{error}</p>}
      {data && <div className={'person accent-' + data.accent}>
        <div className="cover">{data.cover > 0 && <img src={photoUrl(username, 'cover', data.cover)} alt="" />}</div>
        <div className="face"><Avatar name={username} v={data.avatar} />{data.online && <span className={'live ' + stateOf(data)} title={lastSeenText(data)} />}</div>
        <h2>{data.displayName || username}</h2>
        <p className="handle">@{username}{lastSeenText(data) && ' · ' + lastSeenText(data)}</p>
        {statusOf(data) && <p className="status">{statusOf(data)}</p>}
        <div className="actions">
          {data.own ? <button onClick={() => setEditing(true)}>Edit profile</button> : <button onClick={() => onMessage(username)}>Message</button>}
        </div>
        {data.private && <p className="note">This profile is private.</p>}
        {data.own && p.visibility === 'private' && <p className="note">Your profile is private. Others see only your name and picture.</p>}
        {p.bio && <p className="bio">{p.bio}</p>}
        <dl>
          {p.phone && <div><dt>Phone</dt><dd><a href={'tel:' + p.phone.replace(/[^\d+]/g, '')}>{p.phone}</a></dd></div>}
          {p.email && <div><dt>Email</dt><dd><a href={'mailto:' + p.email}>{p.email}</a></dd></div>}
          {p.location && <div><dt>Location</dt><dd>{p.location}</dd></div>}
          {p.birthday && <div><dt>Birthday</dt><dd>{date(p.birthday)}</dd></div>}
          {p.websites?.map((w) => <div key={w}><dt>Website</dt><dd><a href={w} target="_blank" rel="noopener noreferrer">{w.replace(/^https?:\/\//, '')}</a></dd></div>)}
          {Object.entries(SOCIAL).map(([key, [label, base]]) => p.social?.[key] &&
            <div key={key}><dt>{label}</dt><dd><a href={base + p.social[key]} target="_blank" rel="noopener noreferrer">{p.social[key]}</a></dd></div>)}
        </dl>
        {children}
      </div>}
    </div>
    {qr && <QR username={username} onClose={() => setQr(false)} />}
  </>;
}
