// "Keep me signed in": this browser keeps your keys only in encrypted form, and the server keeps the key
// that opens them on your sign-in session. Neither half is any use alone, and ending the session destroys one.
import * as C from '../../shared/crypto.js';
import { api } from './api.js';

const NAME = 'remember';
const saved = () => { try { return JSON.parse(localStorage.getItem(NAME)); } catch { return null; } };
export const isRemembered = () => !!saved();
export const clearRemembered = () => { try { localStorage.removeItem(NAME); } catch { /* storage is blocked */ } };

export async function remember(me) {
  const { key, blob } = C.lockIdentity(me);
  // Server first: a reload halfway through must not leave a stored half that nothing can open.
  await api('/remember', { method: 'PUT', body: { key } });
  localStorage.setItem(NAME, JSON.stringify(blob));
}

export async function forget() {
  clearRemembered(); // first, so it happens even when offline
  await api('/remember', { method: 'DELETE' }).catch(() => {});
}

export async function resume() {
  const blob = saved();
  if (!blob) return null;
  const res = await fetch('/api/resume');
  // Signed out, expired or removed: what is left here can never be opened again, so throw it away.
  if (res.status === 401 || res.status === 404) { clearRemembered(); return null; }
  if (!res.ok) return null; // the server is having trouble; try again next time
  const { key, admin } = await res.json();
  await C.ready();
  try { return { ...C.unlockIdentity(blob, key), admin }; } catch { clearRemembered(); return null; }
}
