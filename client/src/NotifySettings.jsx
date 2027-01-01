import { useState } from 'react';
import { supported, needsHomeScreen, pushOn, enablePush, disablePush, soundOn, setSound, chime } from './notify.js';

export default function NotifySettings({ username, socket, quiet }) {
  const [on, setOn] = useState(() => pushOn(username));
  const [sound, setSoundState] = useState(soundOn);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  async function toggle(next) {
    setBusy(true);
    setNote('');
    try {
      await (next ? enablePush(username) : disablePush());
      setOn(next);
      socket?.emit('push', next ? localStorage.getItem('pushEndpoint') : null);
    } catch (e) { setNote(e.message); }
    setBusy(false);
  }

  return <>
    {needsHomeScreen() ? <div className="setting"><span>🔔 Notifications<small>On iPhone or iPad: tap Share, then “Add to Home Screen”. Open SecureChat from that icon and turn this on there.</small></span></div>
      : !supported() ? <div className="setting"><span>🔔 Notifications<small>This browser cannot show them.</small></span></div>
      : <label className="setting"><span>🔔 Notifications<small>Shows who wrote, never what. Stays on until you turn it off or sign out.</small></span>
        <input type="checkbox" checked={on} disabled={busy} onChange={(e) => toggle(e.target.checked)} /></label>}
    <label className="setting"><span>🎵 Message sound<small>{quiet ? 'Silent while you are on do not disturb' : 'While the app is open'}</small></span>
      <input type="checkbox" checked={sound} onChange={(e) => { setSound(e.target.checked); setSoundState(e.target.checked); if (e.target.checked) chime(); }} /></label>
    {note && <p className="error">{note}</p>}
  </>;
}
