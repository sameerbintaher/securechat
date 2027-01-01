import { useEffect, useState } from 'react';
import { Icon } from './ui.jsx';
import { fetchFile, imageType, dataBytes } from './media.js';

const size = (n) => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
export const STICKERS = {
  hey: ['👋', 'HEY!'], love: ['🥰', 'LOVE IT'], lol: ['😂', 'LOL'], wow: ['🤯', 'WOW'], ok: ['👌', 'OKAY'],
  sorry: ['🥺', 'SORRY'], party: ['🥳', 'LET’S GO'], night: ['🌙', 'NIGHT'], coffee: ['☕', 'COFFEE?'], thanks: ['🙏', 'THANKS'],
};

export const Sticker = ({ id }) => STICKERS[id]
  ? <span className={'sticker s-' + id}><i>{STICKERS[id][0]}</i><b>{STICKERS[id][1]}</b></span>
  : <span>Sticker</span>;

function useBlobUrl(load, key) {
  const [state, setState] = useState({});
  useEffect(() => {
    let url, gone = false;
    load().then((bytes) => {
      const type = imageType(bytes);
      if (gone) return;
      if (type) { url = URL.createObjectURL(new Blob([bytes], { type })); setState({ url }); }
      else setState({ plain: true });
    }).catch(() => !gone && setState({ failed: true }));
    return () => { gone = true; if (url) URL.revokeObjectURL(url); };
  }, [key]);
  return state;
}

export function StickerImage({ data }) {
  const { url } = useBlobUrl(async () => dataBytes(data), data);
  return url ? <img src={url} alt="Your sticker" /> : null;
}

export async function download(f) {
  const url = URL.createObjectURL(new Blob([await fetchFile(f)], { type: 'application/octet-stream' }));
  Object.assign(document.createElement('a'), { href: url, download: f.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function Card({ file, onError }) {
  return <button className="file" onClick={() => download(file).catch(() => onError('Could not download or verify that file'))}>
    <Icon name="file" /><span>{String(file.name)}<small>{size(Number(file.size) || 0)} · Download</small></span>
  </button>;
}

export const isPicture = (body) => !!body.file && !body.sticker && /\.(gif|png|jpe?g|webp)$/i.test(body.file.name);

function Picture({ file, sticker, onError, onOpen }) {
  const { url, plain, failed } = useBlobUrl(() => fetchFile(file), file.fileId);
  if (plain) return <Card file={file} onError={onError} />;
  if (failed) return <span>⚠ Picture unavailable</span>;
  if (!url) return <span className="loading">Loading…</span>;
  const img = <img className={sticker ? 'sent-sticker' : 'picture'} src={url} alt={String(file.name)} />;
  return onOpen && !sticker ? <button className="open-picture" onClick={onOpen} aria-label="View full screen">{img}</button> : img;
}

// covered: nothing is downloaded or shown until the person clicks.
export function Attachment({ body, onError, covered, onOpen }) {
  const { file, sticker } = body;
  if (covered) return <button className="file cover-card" onClick={onOpen}>
    <Icon name="image" /><span>Click to view<small>{/\.gif$/i.test(file.name) ? 'GIF' : 'Photo'} · {size(Number(file.size) || 0)}</small></span>
  </button>;
  return sticker || isPicture(body)
    ? <Picture file={file} sticker={sticker} onError={onError} onOpen={onOpen} />
    : <Card file={file} onError={onError} />;
}

export function Viewer({ file, onClose, onError }) {
  const { url, plain, failed } = useBlobUrl(() => fetchFile(file), file.fileId);
  useEffect(() => {
    const key = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);
  return <div className="viewer" role="dialog" aria-label="Picture" onClick={onClose}>
    {url ? <img src={url} alt={String(file.name)} onClick={(e) => e.stopPropagation()} />
      : plain ? <div onClick={(e) => e.stopPropagation()}><Card file={file} onError={onError} /></div>
      : <p>{failed ? '⚠ Picture unavailable' : 'Opening…'}</p>}
    <div className="viewer-actions">
      {url && <button onClick={(e) => { e.stopPropagation(); download(file).catch(() => onError('Could not download that file')); }}>Download</button>}
      <button onClick={onClose}>Close</button>
    </div>
  </div>;
}
