import { useState } from 'react';
import { api } from './api.js';
import { Icon, Avatar, Sheet, photoUrl } from './ui.jsx';
import Cropper from './Cropper.jsx';
import BirthdayPicker from './BirthdayPicker.jsx';
import { birthdayLabel } from './birthday.js';

const SOCIAL_LABELS = { instagram: 'Instagram', x: 'X', github: 'GitHub', linkedin: 'LinkedIn', youtube: 'YouTube' };
const ACCENTS = ['yellow', 'blue', 'pink', 'green', 'purple'];
const PHOTO = { avatar: 'picture', cover: 'cover' };

// One card per topic. Only one is open at a time, so the screen stays calm.
function Section({ icon, title, hint, color, open, children }) {
  return <details className={'section ' + color} name="edit-profile" open={open}>
    <summary><i aria-hidden="true">{icon}</i><span>{title}<small>{hint}</small></span><b aria-hidden="true">›</b></summary>
    <div className="inside">{children}</div>
  </details>;
}

export default function EditProfile({ data, onSaved, onReload, onClose }) {
  const [form, setForm] = useState(data.profile);
  const [crop, setCrop] = useState(null);
  const [photo, setPhoto] = useState(''); // 'avatar' or 'cover' while its menu is open
  const [cake, setCake] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const field = (key, label, props = {}) => <label className="field"><span>{label}</span>
    <input value={form[key]} onChange={(e) => set(key, e.target.value)} {...props} /></label>;

  function pick(e) {
    const file = e.target.files[0];
    e.target.value = '';
    if (file) setCrop({ kind: photo, file });
    setPhoto('');
  }
  async function upload(blob) {
    await api('/photo/' + crop.kind, { method: 'PUT', raw: blob, type: 'image/jpeg' });
    await onReload();
    setCrop(null);
  }
  async function removePhoto(kind) {
    setPhoto('');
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

  const count = (list) => { const n = list.filter(Boolean).length; return n ? `${n} added` : ''; };

  return <>
    <header>
      <button className="tool" onClick={onClose} aria-label="Cancel editing"><Icon name="back" /></button>
      <span className="title"><b>Edit profile</b></span>
      <button form="profile-form" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
    </header>
    <div className="scroll">
      {/* A closed card hides its boxes, so open it before the browser points at a mistake. */}
      <form id="profile-form" className={'person edit accent-' + form.accent} onSubmit={save}
        onInvalidCapture={(e) => { const card = e.target.closest('details'); if (card) card.open = true; }}>
        <button type="button" className="cover tappable" onClick={() => setPhoto('cover')} aria-label="Change cover">
          {data.cover > 0 && <img src={photoUrl(data.username, 'cover', data.cover)} alt="" />}
          <span className="cam">🖼️</span>
        </button>
        <button type="button" className="face tappable" onClick={() => setPhoto('avatar')} aria-label="Change picture">
          <Avatar name={data.username} v={data.avatar} /><span className="cam">📷</span>
        </button>
        <p className="note">Tap your picture or cover to change it</p>

        <Section icon="🙋" title="About you" hint={form.displayName || 'Your name and bio'} color="tint-sun" open>
          <div className="group">
            {field('displayName', 'Display name', { maxLength: 40, placeholder: data.username, autoComplete: 'name' })}
            <label className="field"><span>Username</span><input value={'@' + data.username} disabled /></label>
            <label className="field"><span>Bio</span><textarea value={form.bio} onChange={(e) => set('bio', e.target.value)} maxLength={300} rows={2} placeholder="A few words about you" /></label>
            {field('location', 'Location', { maxLength: 80, placeholder: 'City' })}
          </div>
        </Section>

        <button type="button" className="section tint-pink birthday-card" onClick={() => setCake(true)}>
          <i aria-hidden="true">🎂</i><span>Birthday<small>{form.birthday ? birthdayLabel(form.birthday) + (form.hideBirthYear ? ' · year hidden' : '') : 'Tap to add'}</small></span><b aria-hidden="true">›</b>
        </button>

        <Section icon="📞" title="Contact" hint={count([form.phone, form.email]) || 'Phone and email'} color="tint-mint">
          <div className="group">
            {field('phone', 'Phone', { type: 'tel', maxLength: 24, autoComplete: 'tel', placeholder: '+880…' })}
            {field('email', 'Email', { type: 'email', maxLength: 120, autoComplete: 'email', placeholder: 'you@example.com', autoCapitalize: 'none' })}
          </div>
        </Section>

        <Section icon="🔗" title="Links" hint={count(form.websites) || 'Your websites'} color="tint-sky">
          <div className="group">
            {/* One empty box at a time keeps the form short. */}
            {[0, 1, 2].slice(0, Math.min(3, form.websites.filter(Boolean).length + 1)).map((i) => <label key={i} className="field"><span>Link {i + 1}</span>
              <input value={form.websites[i] || ''} placeholder="example.com" inputMode="url" autoCapitalize="none" maxLength={190} aria-label={`Website ${i + 1}`}
                onChange={(e) => set('websites', Object.assign([...Array(3)].map((_, j) => form.websites[j] || ''), { [i]: e.target.value }))} /></label>)}
          </div>
        </Section>

        <Section icon="💬" title="Socials" hint={count(Object.values(form.social)) || 'Instagram, GitHub and more'} color="tint-grape">
          <div className="group">
            {Object.keys(form.social).map((key) => <label key={key} className="field"><span>{SOCIAL_LABELS[key]}</span>
              <input value={form.social[key]} placeholder="username" autoCapitalize="none" maxLength={50}
                onChange={(e) => set('social', { ...form.social, [key]: e.target.value.replace(/^@/, '') })} /></label>)}
          </div>
        </Section>

        <Section icon="🎨" title="My colour" hint={form.accent} color="tint-sun">
          <div className="swatches">
            {ACCENTS.map((a) => <button key={a} type="button" className={'swatch accent-' + a + (form.accent === a ? ' on' : '')}
              onClick={() => set('accent', a)} aria-label={a} aria-pressed={form.accent === a}>{form.accent === a ? '✓' : ''}</button>)}
          </div>
        </Section>

        <Section icon="🔒" title="Privacy" hint={form.visibility === 'private' ? 'Private profile' : 'Members can see you'} color="tint-mint">
          <label className="setting"><span>Private profile<small>Others see only your name and picture</small></span>
            <input type="checkbox" checked={form.visibility === 'private'} onChange={(e) => set('visibility', e.target.checked ? 'private' : 'members')} /></label>
          <label className="setting"><span>Show online and last seen<small>Let others know when you are active</small></span>
            <input type="checkbox" checked={form.showPresence} onChange={(e) => set('showPresence', e.target.checked)} /></label>
          <p className="notice">Your profile is <b>not</b> end-to-end encrypted. The server can read it, so only add what you are happy to store there.</p>
        </Section>
        {error && <p className="error">{error}</p>}
      </form>
    </div>

    {photo && <Sheet onClose={() => setPhoto('')} label={'Your ' + PHOTO[photo]}>
      <h3>Your {PHOTO[photo]}</h3>
      <label className="choice-row"><i aria-hidden="true">{photo === 'avatar' ? '📸' : '🌄'}</i>Choose a new {PHOTO[photo]}
        <input type="file" accept="image/*" onChange={pick} data-kind={photo} /></label>
      {data[photo] > 0 && <button type="button" className="choice-row warn" onClick={() => removePhoto(photo)}><i aria-hidden="true">🗑️</i>Remove {PHOTO[photo]}</button>}
      <button type="button" className="glass" onClick={() => setPhoto('')}>Cancel</button>
    </Sheet>}
    {cake && <BirthdayPicker value={form.birthday} hideYear={form.hideBirthYear} onClose={() => setCake(false)}
      onDone={(birthday, hideBirthYear) => { setForm((f) => ({ ...f, birthday, hideBirthYear })); setCake(false); }} />}
    {crop && <Cropper file={crop.file} kind={crop.kind} onDone={upload} onCancel={() => setCrop(null)} />}
  </>;
}
