import { useEffect, useState } from 'react';
import { api } from './api.js';
import { Icon, Avatar, photoUrl } from './ui.jsx';
import { lastSeenText, stateOf, statusOf } from './presence.js';
import EditProfile from './EditProfile.jsx';
import QR from './QR.jsx';
import { FriendActions } from './Friends.jsx';
import Rename from './Rename.jsx';
import { birthdayLabel, daysUntilBirthday } from './birthday.js';
import { burst } from './fx.js';

const SOCIAL = {
  instagram: ['Instagram', 'https://instagram.com/'], x: ['X', 'https://x.com/'], github: ['GitHub', 'https://github.com/'],
  linkedin: ['LinkedIn', 'https://linkedin.com/in/'], youtube: ['YouTube', 'https://youtube.com/@'],
};
const ICONS = { instagram: '📸', x: '✖️', github: '🐙', linkedin: '💼', youtube: '▶️' };
const countdown = (n) => n === 0 ? 'Today! 🎉' : n === 1 ? 'Tomorrow 🎈' : `in ${n} days`;

const Tile = ({ icon, label, wide, children }) => <div className={wide ? 'wide' : ''}><i aria-hidden="true">{icon}</i><dt>{label}</dt><dd>{children}</dd></div>;

// version changes whenever anyone's profile or presence changes, so the page stays current.
export default function Profile({ username, version, onClose, onMessage, onFriendsChanged, friend, children }) {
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
      {data && <div className={'person view accent-' + data.accent}>
        <div className="cover">{data.cover > 0 ? <img src={photoUrl(username, 'cover', data.cover)} alt="" />
          : <span className="confetti-sky" aria-hidden="true"><span>✨</span><span>💛</span><span>☁️</span><span>🎈</span><span>⭐</span></span>}</div>
        <button className="face hello" onClick={(e) => burst(e.currentTarget, ['💖', '✨', '👋'])} aria-label="Say hi">
          <Avatar name={username} v={data.avatar} />{data.online && <span className={'live ' + stateOf(data)} title={lastSeenText(data)} />}
        </button>
        <h2>{friend?.nickname || data.displayName || username}</h2>
        {friend?.nickname && <p className="handle">Their own name: {data.displayName || username}</p>}
        <p className="handle">@{username}{lastSeenText(data) && ' · ' + lastSeenText(data)}</p>
        {statusOf(data) && <p className="status">{statusOf(data)}</p>}
        <div className="actions">
          {data.own ? <button onClick={() => setEditing(true)}>✏️ Edit profile</button> : <button onClick={() => onMessage(username)}>💬 Message</button>}
          {!data.own && friend && <Rename username={username} current={friend.nickname || ''} real={data.displayName || username} onChange={onFriendsChanged} />}
          <button className="glass" onClick={() => setQr(true)}>🔗 Share</button>
        </div>
        {data.private && <p className="note">🔒 This profile is private.</p>}
        {data.own && p.visibility === 'private' && <p className="note">🔒 Your profile is private. Others see only your name and picture.</p>}
        {p.bio && <p className="bio">{p.bio}</p>}
        <dl>
          {p.birthday && <Tile icon="🎂" label="Birthday">{birthdayLabel(p.birthday)}
            <small>{countdown(daysUntilBirthday(p.birthday))}{data.own && p.hideBirthYear && ' · others don’t see the year'}</small></Tile>}
          {p.location && <Tile icon="📍" label="Location">{p.location}</Tile>}
          {p.phone && <Tile icon="📱" label="Phone"><a href={'tel:' + p.phone.replace(/[^\d+]/g, '')}>{p.phone}</a></Tile>}
          {p.email && <Tile icon="💌" label="Email" wide><a href={'mailto:' + p.email}>{p.email}</a></Tile>}
          {p.websites?.map((w) => <Tile key={w} icon="🌐" label="Website" wide><a href={w} target="_blank" rel="noopener noreferrer">{w.replace(/^https?:\/\//, '')}</a></Tile>)}
          {Object.entries(SOCIAL).map(([key, [label, base]]) => p.social?.[key] &&
            <Tile key={key} icon={ICONS[key]} label={label}><a href={base + p.social[key]} target="_blank" rel="noopener noreferrer">{p.social[key]}</a></Tile>)}
        </dl>
        {children}
        {!data.own && <FriendActions username={username} name={data.displayName || username} onChange={onFriendsChanged} />}
      </div>}
    </div>
    {qr && <QR username={username} onClose={() => setQr(false)} />}
  </>;
}
