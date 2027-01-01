// Notifications for this device, and the sound the open app makes.
import { api } from './api.js';

const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* storage is blocked */ } };

export const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
// iPhones and iPads only allow notifications for apps added to the Home Screen.
export const needsHomeScreen = () => (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
  && !(navigator.standalone || matchMedia('(display-mode: standalone)').matches);
export const pushEndpoint = () => read('pushEndpoint');
export const pushOn = (username) => read('pushUser') === username && !!pushEndpoint();

const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const current = async () => (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();

async function save(sub, username) {
  await api('/push', { method: 'PUT', body: { endpoint: sub.endpoint, keys: sub.toJSON().keys } });
  write('pushEndpoint', sub.endpoint);
  write('pushUser', username);
}

export async function enablePush(username) {
  // Must be the first thing after the tap, or iPhones refuse to ask.
  if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications are blocked for this app in your device settings.');
  await navigator.serviceWorker.register('/sw.js');
  const reg = await navigator.serviceWorker.ready;
  const { key } = await api('/push/key');
  await save(await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }), username);
}

export async function disablePush() {
  const endpoint = pushEndpoint();
  write('pushEndpoint', null);
  write('pushUser', null);
  if (!supported()) return;
  // Unsubscribing in the browser works even offline; the server drops the dead address at the next try.
  await current().then((s) => s?.unsubscribe()).catch(() => {});
  if (endpoint) await api('/push', { method: 'DELETE', body: { endpoint } }).catch(() => {});
}

// On sign-in: keep the server up to date, and never leave another person's notifications on this device.
export async function syncPush(username) {
  if (!supported() || !pushEndpoint()) return;
  const sub = await current().catch(() => null);
  if (!sub || read('pushUser') !== username || Notification.permission !== 'granted') return disablePush();
  await save(sub, username).catch(() => {});
}

export const soundOn = () => read('sound') !== 'off';
export const setSound = (on) => write('sound', on ? 'on' : 'off');

// Two soft notes made on the spot, so there is no audio file to load.
let audio;
const wake = () => {
  audio ||= window.AudioContext && new AudioContext();
  if (audio?.state === 'suspended') audio.resume();
};
document.addEventListener('pointerdown', wake, { passive: true });

export function chime() {
  if (!soundOn() || audio?.state !== 'running') return false;
  [880, 1318.5].forEach((hz, i) => {
    const at = audio.currentTime + i * 0.11;
    const tone = audio.createOscillator(), volume = audio.createGain();
    tone.frequency.value = hz;
    volume.gain.setValueAtTime(0.0001, at);
    volume.gain.exponentialRampToValueAtTime(0.2, at + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.35);
    tone.connect(volume).connect(audio.destination);
    tone.start(at);
    tone.stop(at + 0.4);
  });
  return true;
}
