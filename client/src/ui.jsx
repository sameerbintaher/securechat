import { createPortal } from 'react-dom';
const paths = {
  phone: 'M6.500 3.500 10 8l-2 2.500c1.200 2.700 3 4.500 5.700 5.700L16 14l4.500 3.500c-.3 2-1.700 3-3.500 3C10 20.500 3.500 14 3.500 7c0-1.800 1-3.200 3-3.500z',
  video: 'M3 7h12v10H3zM15 11l6-4v10l-6-4',
  bell: 'M6 16v-5a6 6 0 0 1 12 0v5l2 2.500H4zM10 21.500h4',
  sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v2M12 20v2M4.900 4.900l1.400 1.400M17.700 17.700l1.400 1.400M2 12h2M20 12h2M4.900 19.100l1.400-1.400M17.700 6.300l1.400-1.400',
  moon: 'M20 14.500A8 8 0 0 1 9.500 4a8 8 0 1 0 10.500 10.500z',
  addUser: 'M10 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM3 20a7 7 0 0 1 14 0M18 8v6M15 11h6',
  compose: 'M12 5H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h8l4 3v-8M13 11l7-7',
  bubble: 'M5 5h14v11h-3l3 4-8-4H5z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 21a7 7 0 0 1 14 0',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM18 14h2M14 18v2',
  close: 'M6 6l12 12M18 6 6 18',
  smile: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.500 14.500a4.500 4.500 0 0 0 7 0M9 9.500h.01M15 9.500h.01',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M9 9h.01',
  pin: 'M9 4h6l-1 6 3 4H7l3-4zM12 14v6',
  star: 'M12 3.500l2.600 5.300 5.900.900-4.200 4.100 1 5.800-5.300-2.800-5.300 2.800 1-5.800L3.500 9.700l5.900-.900z',
  timer: 'M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 9v4l3 2M9 2h6',
  menu: 'M5 9h14M5 15h14',
  plus: 'M12 5v14M5 12h14',
  chat: 'M21 12a8 8 0 0 1-11.600 7.100L4 20.500l1.400-5A8 8 0 1 1 21 12z',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M6 11h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1z',
  send: 'M4 12 20 4l-5 16-3.5-6.5L4 12zm7.500 1.500L20 4',
  clip: 'M21 11.500 12.500 20a5.500 5.500 0 0 1-7.800-7.800l9-9a3.700 3.700 0 0 1 5.200 5.200l-9 9a1.800 1.800 0 0 1-2.600-2.600L15.500 6.600',
  back: 'M15 5l-7 7 7 7',
  shield: 'M12 3 4.500 6v5c0 5 3.200 8.500 7.500 10 4.300-1.500 7.500-5 7.500-10V6L12 3zm-3 9 2.200 2.200L15.500 10',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zm5-2 4.500 4.500',
  out: 'M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5M15 8l4 4-4 4M19 12H9',
  refresh: 'M20 11a8 8 0 1 0-2 6M20 5v6h-6',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-6 10a6 6 0 0 1 12 0M16 4a4 4 0 0 1 0 7M18 15a6 6 0 0 1 3 6',
  file: 'M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zm7 0v5h5',
};

import { useEffect, useState } from 'react';

export const Icon = ({ name }) => (
  <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>
);

// A drawn face picked from the username, so each person is recognisable. Nothing is uploaded.
const pick = (list, n) => list[n % list.length];
export const photoUrl = (name, kind, v) => `/api/photo/${name}/${kind}?v=${v}`;

export function Avatar({ name, v }) {
  if (v) return <img className="avatar" src={photoUrl(name, 'avatar', v)} alt="" />;
  let h = 7;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const bg = pick(['#ffe3ec', '#dff1ff', '#e4f8e4', '#fff0d6', '#ece7ff', '#ddf6f4'], h);
  const skin = pick(['#f6d0b1', '#e8b08a', '#c68a62', '#9a6440', '#fbdcc4'], h >>> 3);
  const hair = pick(['#2b1d16', '#5a3825', '#151515', '#a4572c', '#d89b45', '#4b3fa0'], h >>> 6);
  const shirt = pick(['#ef4e5e', '#2f80ed', '#27ae60', '#f2994a', '#8e5cf7', '#222831'], h >>> 9);
  const style = (h >>> 12) % 4, extra = (h >>> 15) % 4, mouth = (h >>> 18) % 3;
  return (
    <svg className="avatar" viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="32" fill={bg} />
      {style === 1 && <path d="M13 30c0-26 38-26 38 0v18H13z" fill={hair} />}
      <path d="M12 58c3-13 13-15 20-15s17 2 20 15c-6 4-12 6-20 6s-14-2-20-6z" fill={shirt} />
      <ellipse cx="32" cy="30" rx="15" ry="17" fill={skin} />
      {style === 0 && <path d="M17 27c-1-18 31-20 30 0-4-2-6-7-7-9-5 7-15 9-23 9z" fill={hair} />}
      {style === 1 && <path d="M17 28c0-19 30-19 30 0-9-2-14-7-16-11-3 6-8 10-14 11z" fill={hair} />}
      {style === 2 && <g fill={hair}><circle cx="21" cy="19" r="7" /><circle cx="29" cy="14" r="8" /><circle cx="39" cy="15" r="8" /><circle cx="45" cy="21" r="6" /></g>}
      {style === 3 && <path d="M18 24c1-16 27-16 28 0-9-6-19-6-28 0z" fill={hair} />}
      {extra === 3 && <path d="M16 21c0-19 32-19 32 0l-1 3H17z" fill={shirt} />}
      {extra === 1
        ? <path d="M20 27h11v3c0 6-11 6-11 0zm13 0h11v3c0 6-11 6-11 0zm-3 1h4" fill="#1b1b1f" stroke="#1b1b1f" />
        : <g><circle cx="26" cy="30" r="2.2" fill="#22202a" /><circle cx="38" cy="30" r="2.2" fill="#22202a" />
            {extra === 2 && <path d="M21 30a5 5 0 1 0 10 0 5 5 0 1 0-10 0m12 0a5 5 0 1 0 10 0 5 5 0 1 0-10 0m-2 0h2" fill="none" stroke="#33313c" strokeWidth="1.3" />}</g>}
      <path d={['M26 38q6 6 12 0', 'M25 37q7 10 14 0z', 'M27 39h10'][mouth]} fill={mouth === 1 ? '#fff' : 'none'} stroke="#7a2e2e" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

// Our own mark: two voices overlapping.
export const Mark = () => (
  <svg className="mark" viewBox="0 0 96 96" aria-hidden="true">
    <defs>
      <linearGradient id="m1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#5ee7d0" /><stop offset="1" stopColor="#3b82f6" /></linearGradient>
      <linearGradient id="m2" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffb38a" /><stop offset="1" stopColor="#ff5f8f" /></linearGradient>
    </defs>
    <circle className="orb a" cx="38" cy="48" r="26" fill="url(#m1)" />
    <circle className="orb b" cx="58" cy="48" r="26" fill="url(#m2)" />
  </svg>
);

// Follows the device until you choose. Only the theme name is stored.
const savedTheme = () => { try { return localStorage.getItem('theme'); } catch { return null; } };
if (savedTheme()) document.documentElement.dataset.theme = savedTheme();

export function ThemeButton({ className = 'tool' }) {
  const device = matchMedia('(prefers-color-scheme: dark)');
  const [theme, setTheme] = useState(() => savedTheme() || (device.matches ? 'dark' : 'light'));
  useEffect(() => {
    const follow = () => { if (!savedTheme()) setTheme(device.matches ? 'dark' : 'light'); };
    device.addEventListener('change', follow);
    return () => device.removeEventListener('change', follow);
  }, []);
  const next = theme === 'dark' ? 'light' : 'dark';
  function toggle() {
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch { /* private mode: lasts until reload */ }
    setTheme(next);
  }
  return <button type="button" className={className} onClick={toggle} title={`Switch to ${next} mode`} aria-label={`Switch to ${next} mode`}>
    <Icon name={next === 'light' ? 'sun' : 'moon'} />
  </button>;
}

// A panel that slides up from the bottom. It lives on <body> so that page animations cannot trap it.
export function Sheet({ onClose, label, className = '', children }) {
  return createPortal(
    <div className="sheet bottom" role="dialog" aria-label={label} onClick={onClose}>
      <div className={'card drawer ' + className} onClick={(e) => e.stopPropagation()}>{children}</div>
    </div>, document.body);
}
