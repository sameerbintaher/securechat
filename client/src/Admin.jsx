import { useEffect, useState } from 'react';
import { api } from './api.js';
import { Icon, Avatar } from './ui.jsx';
import Reports from './Reports.jsx';

export default function Admin({ onClose, onChanged }) {
  const [users, setUsers] = useState([]);
  const [code, setCode] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [removing, setRemoving] = useState(''); // username waiting for confirmation

  const load = () => api('/admin/users').then(setUsers).catch((e) => setStatus(e.message));
  useEffect(() => { load(); }, []);

  async function invite() {
    setStatus('');
    setBusy(true);
    try { setCode((await api('/admin/invites', { method: 'POST' })).code); setCopied(false); }
    catch (e) { setStatus(e.message); }
    setBusy(false);
  }

  async function copy() {
    try { await navigator.clipboard.writeText(code); setCopied(true); }
    catch { setStatus('Could not copy. Select the code and copy it yourself.'); }
  }

  const share = () => navigator.share({ text: `Join me on SecureChat: ${location.origin}\nInvite code: ${code}` }).catch(() => {});

  async function remove(name) {
    setRemoving('');
    try {
      await api('/admin/users/' + name, { method: 'DELETE' });
      setStatus(`Removed ${name}`);
      load();
      onChanged();
    } catch (e) { setStatus(e.message); }
  }

  return <>
    <header>
      <button className="tool glass" onClick={onClose} aria-label="Close"><Icon name="back" /></button>
      <span className="title"><b>Admin</b><small>Your private circle</small></span>
      <button className="tool glass" onClick={load} title="Refresh members" aria-label="Refresh members"><Icon name="refresh" /></button>
    </header>
    <div className="admin">
      <section className="hero">
        <div className="hero-top">
          <div>
            <h2>Invite someone</h2>
            <p className="note">Each code lets one person in, and expires after 48 hours.</p>
          </div>
          <span className="count"><b>{users.length}</b>{users.length === 1 ? 'member' : 'members'}</span>
        </div>
        {code && <div className="ticket" key={code}>
          <code>{code}</code>
          <div className="actions">
            <button className="glass" onClick={copy}>{copied ? '✓ Copied' : 'Copy code'}</button>
            {navigator.share && <button className="glass" onClick={share}>Share</button>}
          </div>
        </div>}
        <button className="wide" onClick={invite} disabled={busy}>{busy ? 'Creating…' : code ? 'Create another' : 'Create invite'}</button>
      </section>

      <Reports />
      <h3>Members</h3>
      {users.map((u) => (
        <div key={u.username} className={'row' + (removing === u.username ? ' confirming' : '')}>
          <Avatar name={u.username} v={u.avatar} />
          <span className="title"><b>{u.username}</b>
            <small>{removing === u.username ? 'Deletes their messages and files for good' : u.admin ? 'That’s you' : 'Member'}</small></span>
          {u.admin ? <span className="chip">Admin</span>
            : removing === u.username ? <span className="actions">
              <button className="glass" onClick={() => setRemoving('')}>Cancel</button>
              <button className="danger" onClick={() => remove(u.username)}>Delete</button>
            </span>
            : <button className="quiet" onClick={() => setRemoving(u.username)}>Remove</button>}
        </div>
      ))}
    </div>
    {status && <div className="banner">{status}</div>}
  </>;
}
