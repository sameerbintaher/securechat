import { useEffect, useRef, useState } from 'react';

const SIZES = { avatar: [512, 512], cover: [1200, 400] };

// Drag to move, slide to zoom. Only the visible part is re-encoded and uploaded.
export default function Cropper({ file, kind, onDone, onCancel }) {
  const [width, height] = SIZES[kind];
  const canvas = useRef(null);
  const drag = useRef(null);
  const [image, setImage] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [pos, setPos] = useState({ x: 0.5, y: 0.5 }); // which part of the overflow is shown
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => setImage(img);
    img.onerror = () => setError('That file is not a picture this browser can open.');
    img.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const scale = image ? Math.max(width / image.width, height / image.height) * zoom : 1;

  useEffect(() => {
    if (!image) return;
    const g = canvas.current.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, width, height);
    const w = image.width * scale, h = image.height * scale;
    g.drawImage(image, -(w - width) * pos.x, -(h - height) * pos.y, w, h);
  }, [image, scale, pos]);

  const clamp = (n) => Math.min(1, Math.max(0, n));
  function move(e) {
    if (!drag.current || !image) return;
    const ratio = width / canvas.current.getBoundingClientRect().width;
    const dx = (e.clientX - drag.current.x) * ratio, dy = (e.clientY - drag.current.y) * ratio;
    drag.current = { x: e.clientX, y: e.clientY };
    const overX = image.width * scale - width, overY = image.height * scale - height;
    setPos((p) => ({ x: overX > 0 ? clamp(p.x - dx / overX) : p.x, y: overY > 0 ? clamp(p.y - dy / overY) : p.y }));
  }

  function save() {
    setBusy(true);
    canvas.current.toBlob(async (blob) => {
      try { await onDone(blob); } catch (e) { setError(e.message); setBusy(false); }
    }, 'image/jpeg', 0.85);
  }

  return (
    <div className="sheet" role="dialog" aria-label="Crop picture">
      <div className="card">
        <h3>{kind === 'avatar' ? 'Crop your picture' : 'Crop your cover'}</h3>
        <canvas ref={canvas} className={'crop ' + kind} width={width} height={height}
          onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId); }}
          onPointerMove={move} onPointerUp={() => { drag.current = null; }} />
        <input type="range" min="1" max="4" step="0.01" value={zoom} onChange={(e) => setZoom(+e.target.value)} aria-label="Zoom" />
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button className="glass" onClick={onCancel}>Cancel</button>
          <button onClick={save} disabled={!image || busy}>{busy ? 'Saving…' : 'Use picture'}</button>
        </div>
      </div>
    </div>
  );
}
