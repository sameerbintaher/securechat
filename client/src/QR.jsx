import { useState } from 'react';
import qrcode from 'qrcode-generator';

export default function QR({ username, onClose }) {
  const [copied, setCopied] = useState('');
  const link = `${location.origin}/?user=${username}`;
  const qr = qrcode(0, 'M');
  qr.addData(link);
  qr.make();
  const n = qr.getModuleCount();
  let path = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) path += `M${c} ${r}h1v1h-1z`;

  const copy = () => navigator.clipboard.writeText(link).then(() => setCopied('✓ Copied'), () => setCopied('Select the link below'));

  return (
    <div className="sheet" role="dialog" aria-label="Profile QR code" onClick={onClose}>
      <div className="card" onClick={(e) => e.stopPropagation()}>
        <h3>@{username}</h3>
        <svg className="qr" viewBox={`-2 -2 ${n + 4} ${n + 4}`} shapeRendering="crispEdges">
          <rect x="-2" y="-2" width={n + 4} height={n + 4} fill="#fff" />
          <path d={path} fill="#111" />
        </svg>
        <p className="note">Members can scan this after signing in to add you as a friend. It is not an invite.</p>
        <code>{link}</code>
        <div className="actions">
          <button className="glass" onClick={onClose}>Close</button>
          <button onClick={copy}>{copied || 'Copy link'}</button>
        </div>
      </div>
    </div>
  );
}
