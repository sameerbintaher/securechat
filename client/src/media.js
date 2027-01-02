import * as C from '../../shared/crypto.js';
import { api } from './api.js';

export const MAX_FILE = 10 * 1024 * 1024;

export async function fetchFile(f) {
  return C.decryptFile(await api('/files/' + encodeURIComponent(f.fileId)), f.key, f.nonce);
}

export async function uploadFile(to, bytes, name, ttl = 0, once = false, at = 0) {
  const { key, nonce, ct } = C.encryptFile(bytes);
  const { fileId } = await api(`/files?to=${to}&ttl=${ttl}${once ? '&once=1' : ''}${at ? `&at=${at}` : ''}`, { raw: ct });
  return { fileId, key, nonce, name: name.slice(0, 200), size: bytes.length };
}

// Decided by the file's first bytes, not its name. SVG is deliberately left out because it can carry scripts.
export function imageType(b) {
  const head = String.fromCharCode(...b.slice(0, 12));
  if (head.startsWith('GIF8')) return 'image/gif';
  if (head.startsWith('\x89PNG')) return 'image/png';
  if (head.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (head.startsWith('RIFF') && head.slice(8) === 'WEBP') return 'image/webp';
  return null;
}

// Your own stickers stay in this browser.
export const customStickers = () => { try { return JSON.parse(localStorage.getItem('stickers')) || []; } catch { return []; } };
export const saveStickers = (list) => localStorage.setItem('stickers', JSON.stringify(list));
export const dataBytes = (url) => Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0));

export async function makeSticker(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(256 / bitmap.width, 256 / bitmap.height, 1);
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}
