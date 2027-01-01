import { useEffect, useState } from 'react';
import { api } from './api.js';
import { statusOf, device } from './presence.js';

const AVAILABILITY = [['available', 'Available'], ['busy', 'Busy'], ['away', 'Away'], ['dnd', 'Do not disturb']];
const PRESETS = ['🎧 Listening to music', '💼 At work', '📚 Studying', '🎮 Gaming', '😴 Sleeping'];

export default function StatusPicker({ mine, devices, currentId, onSaved }) {
  const [text, setText] = useState(statusOf(mine));
  const [minutes, setMinutes] = useState(0);
  const [note, setNote] = useState('');
  useEffect(() => { setText(statusOf(mine)); }, [mine.status, mine.statusUntil]);

  async function save(body, done) {
    try {
      await api('/status', { method: 'PUT', body });
      setNote(done);
      onSaved();
    } catch (e) { setNote(e.message); }
  }

  return <div className="status-picker">
    <h3>Availability</h3>
    <div className="availability">
      {AVAILABILITY.map(([v, label]) => <button key={v} className={'choice-dot ' + v + ((mine.availability || 'available') === v ? ' on' : '')}
        onClick={() => save({ availability: v }, '')}>{label}</button>)}
    </div>
    <h3>What are you up to?</h3>
    <div className="presets">{PRESETS.map((p) => <button key={p} onClick={() => setText(p)}>{p}</button>)}</div>
    <form onSubmit={(e) => { e.preventDefault(); save({ text: text.trim(), minutes }, text.trim() ? 'Status set' : 'Status cleared'); }}>
      <input value={text} onChange={(e) => setText(e.target.value)} maxLength={80} placeholder="Custom status" aria-label="Custom status" />
      <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} aria-label="Clear status after">
        <option value={0}>Keep it</option><option value={30}>Clear after 30 min</option><option value={60}>Clear after 1 hour</option>
        <option value={240}>Clear after 4 hours</option><option value={1440}>Clear after 1 day</option>
      </select>
      <button>Set status</button>
    </form>
    {note && <p className="note" role="status">{note}</p>}
    <h3>Your active devices</h3>
    <ul className="devices">
      {devices.map((d) => <li key={d.id}>{d.device === 'phone' ? '📱 Phone' : '💻 Computer'}
        <small>{d.id === currentId ? `This ${device() === 'phone' ? 'phone' : 'computer'}` : d.idle ? 'Idle' : 'Active'}</small></li>)}
    </ul>
  </div>;
}
