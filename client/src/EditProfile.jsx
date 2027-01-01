import { useState } from 'react';
import { api } from './api.js';
import { Icon, Avatar, photoUrl } from './ui.jsx';
import Cropper from './Cropper.jsx';

const SOCIAL_LABELS = { instagram: 'Instagram', x: 'X', github: 'GitHub', linkedin: 'LinkedIn', youtube: 'YouTube' };
const ACCENTS = ['yellow', 'blue', 'pink', 'green', 'purple'];

export default function EditProfile({ data, onSaved, onReload, onClose }) {
  const [form, setForm] = useState(data.profile);
  const [crop, setCrop] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const field = (key, label, props = {}) => <label className="field"><span>{label}</span>
    <input value={form[key]} onChange={(e) => set(key, e.target.value)} {...props} /></label>;

  function pick(kind) {
    return (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (file) setCrop({ kind, file });
    };
  }
  async function upload(blob) {
    await api('/photo/' + crop.kind, { method: 'PUT', raw: blob, type: 'image/jpeg' });
    await onReload();
    setCrop(null);
  }
  async function removePhoto(kind) {
    try { await api('/photo/' + kind, { method: 'DELETE' }); await onReload(); } catch (e) { setError(e.message); }
  }

  async function save(ev) {
    ev.preventDefault();
    setBusy(true);
    setError('');
    try {
      // Forgive a missing https:// on links.
      const websites = form.websites.map((w) => w.trim()).filter(Boolean).map((w) => /^https?:\/\//i.test(w) ? w : 'https://' + w);
      onSaved(await api('/profile', { method: 'PUT', body: { ...form, websites } }));
      onClose();
    } catch (e) {
      setError(e.message === 'bad request' ? 'Check your email, phone, links and social handles.' : e.message);
      setBusy(false);
    }
  }

  return <>
    <header>
      <button className="tool" onClick={onClose} aria-label="Cancel editing"><Icon name="back" /></button>
      <span className="title"><b>Edit profile</b></span>
      <button form="profile-form" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
    </header>
    <div className="scroll">
      <form id="profile-form" className={'person edit accent-' + form.accent} onSubmit={save}>
        <div className="cover">{data.cover > 0 && <img src={photoUrl(data.username, 'cover', data.cover)} alt="" />}</div>
        <div className="face"><Avatar name={data.username} v={data.avatar} /></div>
        <div className="actions">
          <label className="pill">Change picture<input type="file" accept="image/*" onChange={pick('avatar')} data-kind="avatar" /></label>
          <label className="pill">Change cover<input type="file" accept="image/*" onChange={pick('cover')} data-kind="cover" /></label>
          {data.avatar > 0 && <button type="button" className="quiet" onClick={() => removePhoto('avatar')}>Remove picture</button>}
          {data.cover > 0 && <button type="button" className="quiet" onClick={() => removePhoto('cover')}>Remove cover</button>}
        </div>

        <p className="notice">Your profile is <b>not</b> end-to-end encrypted. The server can read it, so only add what you are happy to store there.</p>

        <h3>About you</h3>
        <div className="group">
        {field('displayName', 'Display name', { maxLength: 40, placeholder: data.username, autoComplete: 'name' })}
        <label className="field"><span>Username</span><input value={'@' + data.username} disabled /></label>
        <label className="field"><span>Bio</span><textarea value={form.bio} onChange={(e) => set('bio', e.target.value)} maxLength={300} rows={2} placeholder="A few words about you" /></label>
        {field('status', 'Custom status', { maxLength: 80, placeholder: '🎧 Listening to music' })}
        <label className={'field birthday' + (form.birthday ? '' : ' unset')}><span>Birthday</span>
          <input type="date" value={form.birthday} onChange={(e) => set('birthday', e.target.value)} /></label>
        {field('location', 'Location', { maxLength: 80, placeholder: 'City' })}
        </div>

        <h3>Contact</h3>
        <div className="group">
        {field('phone', 'Phone', { type: 'tel', maxLength: 24, autoComplete: 'tel', placeholder: '+880…' })}
        {field('email', 'Email', { type: 'email', maxLength: 120, autoComplete: 'email', placeholder: 'you@example.com', autoCapitalize: 'none' })}
        </div>

        <h3>Websites</h3>
        <div className="group">
          {/* One empty box at a time keeps the form short. */}
          {[0, 1, 2].slice(0, Math.min(3, form.websites.filter(Boolean).length + 1)).map((i) => <label key={i} className="field"><span>Link {i + 1}</span>
            <input value={form.websites[i] || ''} placeholder="example.com" inputMode="url" autoCapitalize="none" maxLength={190}
              onChange={(e) => set('websites', Object.assign([...Array(3)].map((_, j) => form.websites[j] || ''), { [i]: e.target.value }))} /></label>)}
        </div>

        <h3>Social</h3>
        <div className="group">
        {Object.keys(form.social).map((key) => <label key={key} className="field"><span>{SOCIAL_LABELS[key]}</span>
          <input value={form.social[key]} placeholder="username" autoCapitalize="none" maxLength={50}
            onChange={(e) => set('social', { ...form.social, [key]: e.target.value.replace(/^@/, '') })} /></label>)}
        </div>

        <h3>Colour</h3>
        <div className="swatches">
          {ACCENTS.map((a) => <button key={a} type="button" className={'swatch accent-' + a + (form.accent === a ? ' on' : '')}
            onClick={() => set('accent', a)} aria-label={a} aria-pressed={form.accent === a} />)}
        </div>

        <h3>Privacy</h3>
        <label className="setting"><span>Private profile<small>Others see only your name and picture</small></span>
          <input type="checkbox" checked={form.visibility === 'private'} onChange={(e) => set('visibility', e.target.checked ? 'private' : 'members')} /></label>
        <label className="setting"><span>Show online and last seen<small>Let others know when you are active</small></span>
          <input type="checkbox" checked={form.showPresence} onChange={(e) => set('showPresence', e.target.checked)} /></label>
        {error && <p className="error">{error}</p>}
      </form>
    </div>
    {crop && <Cropper file={crop.file} kind={crop.kind} onDone={upload} onCancel={() => setCrop(null)} />}
  </>;
}
