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

function Picture({ file, sticker, onError }) {
  const { url, plain, failed } = useBlobUrl(() => fetchFile(file), file.fileId);
  if (plain) return <Card file={file} onError={onError} />;
  if (failed) return <span>⚠ Picture unavailable</span>;
  return url ? <img className={sticker ? 'sent-sticker' : 'picture'} src={url} alt={String(file.name)} /> : <span className="loading">Loading…</span>;
}

export function Attachment({ body, onError }) {
  const { file, sticker } = body;
  return sticker || /\.(gif|png|jpe?g|webp)$/i.test(file.name)
    ? <Picture file={file} sticker={sticker} onError={onError} />
    : <Card file={file} onError={onError} />;
}
