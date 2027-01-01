import { useEffect, useState } from 'react';
import { api } from './api.js';

export default function Admin({ onClose, onChanged }) {
  const [users, setUsers] = useState([]);
  const [code, setCode] = useState('');
  const [status, setStatus] = useState('');

  const load = () => api('/admin/users').then(setUsers).catch((e) => setStatus(e.message));
  useEffect(() => { load(); }, []);

  async function invite() {
    setStatus('');
    try { setCode((await api('/admin/invites', { method: 'POST' })).code); } catch (e) { setStatus(e.message); }
  }

  async function copy() {
    try { await navigator.clipboard.writeText(code); setStatus('Copied'); }
    catch { setStatus('Could not copy. Select the code and copy it yourself.'); }
  }

  async function remove(name) {
    if (!confirm(`Remove ${name}? Their account, messages and shared files are deleted for good.`)) return;
    try {
      await api('/admin/users/' + name, { method: 'DELETE' });
      setStatus(`Removed ${name}`);
      load();
      onChanged();
    } catch (e) { setStatus(e.message); }
  }

  return <>
    <header>
      <button className="link back" onClick={onClose}>Back</button>
      <b>Admin</b>
      <button className="link" onClick={onClose}>Close</button>
    </header>
    <div className="admin">
      <button onClick={invite}>Create invite</button>
      {code && <div className="banner">
        <code>{code}</code>
        <button className="link" onClick={copy}>Copy code</button>
        <span>Works once and expires in 48 hours. Send it over a channel you trust.</span>
      </div>}
      <h3>Users</h3>
      {users.map((u) => (
        <div key={u.username} className="row">
          <span>{u.username}{u.admin ? ' (you)' : ''}</span>
          {!u.admin && <button className="danger" onClick={() => remove(u.username)}>Remove</button>}
        </div>
      ))}
      <button className="link" onClick={load}>Refresh</button>
    </div>
    {status && <div className="banner">{status}</div>}
  </>;
}
