// What to show for someone: the colour of their dot and a few words.
export function stateOf(p) {
  if (!p.online) return 'offline';
  if (p.availability === 'dnd' || p.availability === 'busy') return p.availability;
  return p.availability === 'away' || p.state === 'idle' ? 'away' : 'active';
}

function ago(lastSeen) {
  const min = Math.floor((Date.now() - new Date(lastSeen)) / 60000);
  if (min < 1) return 'Last seen just now';
  if (min < 60) return `Last seen ${min} min ago`;
  if (min < 1440) return `Last seen ${Math.floor(min / 60)} h ago`;
  return 'Last seen ' + new Date(lastSeen).toLocaleDateString([], { day: 'numeric', month: 'short' });
}

export function lastSeenText(p) {
  const state = stateOf(p);
  if (state === 'offline') {
    const seen = p.lastSeen ? ago(p.lastSeen) : '';
    return p.availability === 'dnd' ? ['Do not disturb', seen].filter(Boolean).join(' · ') : seen;
  }
  const words = { active: 'Active now', busy: 'Busy', dnd: 'Do not disturb', away: p.availability === 'away' ? 'Away' : 'Idle' }[state];
  const devices = (p.devices || []).map((d) => (d === 'phone' ? 'phone' : 'computer')).join(' and ');
  return devices ? `${words} · on ${devices}` : words;
}

export const statusOf = (p) => (p.statusUntil && new Date(p.statusUntil) <= new Date() ? '' : p.status || '');

export const ACTIVITY = { typing: 'typing…', uploading: 'sending a file…' };

export const device = () => (matchMedia('(pointer: coarse)').matches ? 'phone' : 'computer');

// Idle means the tab is hidden or nothing has been touched for five minutes.
export function watchIdle(onChange, after = 5 * 60_000) {
  let idle = false, timer;
  const set = (next) => { if (next !== idle) { idle = next; onChange(idle); } };
  const wake = () => {
    clearTimeout(timer);
    if (document.hidden) return set(true);
    set(false);
    timer = setTimeout(() => set(true), after);
  };
  const events = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'visibilitychange'];
  events.forEach((e) => document.addEventListener(e, wake, { passive: true }));
  wake();
  return {
    current: () => idle,
    stop: () => { clearTimeout(timer); events.forEach((e) => document.removeEventListener(e, wake)); },
  };
}
