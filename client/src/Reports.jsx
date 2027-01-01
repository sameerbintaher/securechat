import { useEffect, useState } from 'react';
import { api } from './api.js';

export default function Reports() {
  const [reports, setReports] = useState([]);
  const load = () => api('/admin/reports').then(setReports).catch(() => {});
  useEffect(() => { load(); }, []);
  if (!reports.length) return null;
  return <>
    <h3>Reports</h3>
    {reports.map((r) => <div key={r._id} className="report">
      <b>{r.reporter} reported {r.author}</b>
      <span>“{r.text}”</span>
      <small>Reason: {r.reason}. The text is as the reporter sent it and cannot be verified.</small>
      <button className="quiet" onClick={() => api('/admin/reports/' + r._id, { method: 'DELETE' }).then(load)}>Dismiss</button>
    </div>)}
  </>;
}
