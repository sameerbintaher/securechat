import { useState } from 'react';
import { api } from './api.js';
import { Sheet } from './ui.jsx';

// A name for your friend that only the two of you see.
export default function Rename({ username, current, real, onChange }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(current);
  const [error, setError] = useState('');

  async function save(value) {
    try {
      await api(`/friends/${username}/name`, { method: 'PUT', body: { name: value.trim() } });
      setOpen(false);
      onChange();
    } catch { setError('Could not save that name.'); }
  }

  return <>
    <button className="glass" onClick={() => { setName(current); setError(''); setOpen(true); }}>🏷️ Rename</button>
    {open && <Sheet label="Rename friend" onClose={() => setOpen(false)}>
      <div className="cake" aria-hidden="true"><span>🏷️</span></div>
      <h3>Rename {real}</h3>
      <p className="note">Only the two of you see this name, and they can see that you chose it.</p>
      <form className="add-friend" onSubmit={(e) => { e.preventDefault(); save(name); }}>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder={real} aria-label="Friend's new name" />
        <button>Save name</button>
      </form>
      {error && <p className="error">{error}</p>}
      {current && <button className="glass" onClick={() => save('')}>Use their own name</button>}
      <button className="glass" onClick={() => setOpen(false)}>Cancel</button>
    </Sheet>}
  </>;
}
