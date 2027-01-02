import { useEffect, useState } from 'react';
import { api } from './api.js';
import { Sheet } from './ui.jsx';

const DAY = 86400_000; // never show more, even if this device's clock is a little off
const left = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const two = (n) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  return h ? `${h}h ${two(m)}m ${two(s % 60)}s` : m ? `${m}m ${two(s % 60)}s` : `${s}s`;
};

// When what is on screen will be gone. It ticks on its own, so the chat is not redrawn every second.
export default function Countdown({ messages, username, name, mine, theirs, onChange }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const kept = mine && theirs;
  const [, setTick] = useState(0);
  const now = Date.now();
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  // A message goes at the end of its day, or sooner if it has its own timer.
  const ends = messages.map((m) => Math.min(m.expiresAt || Infinity, m.body.ttl ? m.ts + m.body.ttl * 1000 : Infinity));
  const next = Math.min(...ends.filter((t) => t > now));
  const last = Math.max(...ends);
  async function choose(on) {
    try {
      await api(`/friends/${username}/keep`, { method: 'PUT', body: { on } });
      setOpen(false);
      onChange();
    } catch { setError('Could not change that. Try again.'); }
  }

  return <>
    <button className={'vanish' + (theirs && !mine ? ' asked' : '')} onClick={() => { setError(''); setOpen(true); }}>
    <span aria-hidden="true">{kept ? '📌' : '⏳'}</span>
    {kept ? <>This chat is kept{Number.isFinite(next) && <> · a timed message goes in <b>{left(Math.min(next - now, DAY))}</b></>}</>
    : !Number.isFinite(next) ? 'Messages disappear after 24 hours' : <>
      {messages.length > 1 ? 'Next one goes in ' : 'Disappears in '}<b>{left(Math.min(next - now, DAY))}</b>
      {/* Messages from before the daily clearing never expire, so "all" is only promised when it is true. */}
      {Number.isFinite(last) && last - next > 60_000 && <> · all in <b>{left(Math.min(last - now, DAY))}</b></>}
    </>}
    {!kept && mine && <em>· waiting for {name} to agree</em>}
    {!kept && theirs && <em>· {name} wants to keep this chat</em>}
    </button>
    {open && <Sheet label="Keep this chat" onClose={() => setOpen(false)}>
      <div className="cake" aria-hidden="true"><span>{kept ? '📌' : '⏳'}</span></div>
      <h3>{kept ? 'This chat is kept' : 'Keep this chat?'}</h3>
      <p className="note">{kept ? `Turn it off and everything here disappears within 24 hours, for you and ${name}.`
        : theirs ? `${name} would like to keep it. If you agree, messages and files stay until one of you clears them.`
        : mine ? `${name} has not agreed yet. Until then, messages still disappear after 24 hours.`
        : `Messages disappear after 24 hours. They stay only if you and ${name} both choose to keep the chat.`}</p>
      {error && <p className="error">{error}</p>}
      {mine ? <button onClick={() => choose(false)}>{kept ? 'Clear daily again' : 'Take back my choice'}</button>
        : <button onClick={() => choose(true)}>📌 {theirs ? 'Agree and keep it' : 'Keep this chat'}</button>}
      <button className="glass" onClick={() => setOpen(false)}>Close</button>
    </Sheet>}
  </>;
}
