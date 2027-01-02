// Tap ripples and little bursts. Positions are set through the style object, which the security policy allows.
const calm = matchMedia('(prefers-reduced-motion: reduce)');

function spawn(className, x, y, text = '', dx = 0, dy = 0) {
  const el = document.createElement('span');
  el.className = className;
  el.textContent = text;
  el.setAttribute('aria-hidden', 'true');
  el.style.left = x + 'px';
  el.style.top = y + 'px';
  el.style.setProperty('--dx', dx + 'px');
  el.style.setProperty('--dy', dy + 'px');
  el.addEventListener('animationend', () => el.remove());
  document.body.append(el);
}

export function burst(element, pieces = ['✨', '💛', '⭐', '💬']) {
  if (calm.matches || !element) return;
  const r = element.getBoundingClientRect();
  for (let i = 0; i < 9; i++) {
    const angle = (Math.PI * 2 * i) / 9;
    spawn('confetti', r.left + r.width / 2, r.top + r.height / 2, pieces[i % pieces.length],
      Math.cos(angle) * (40 + Math.random() * 30), Math.sin(angle) * (40 + Math.random() * 30) - 20);
  }
}

document.addEventListener('pointerdown', (e) => {
  if (calm.matches) return;
  spawn('ripple', e.clientX, e.clientY);
  const pressed = e.target.closest?.('button, .pill, .contact');
  if (!pressed || pressed.disabled) return;
  // Restart the bounce even when the same thing is tapped twice.
  pressed.classList.remove('boing');
  void pressed.offsetWidth;
  pressed.classList.add('boing');
  pressed.addEventListener('animationend', () => pressed.classList.remove('boing'), { once: true });
}, { passive: true });

// A shower of little things across the screen, for messages worth celebrating.
const PARTIES = [
  [/happy birthday|congrat|🎉|🥳|🎂/i, ['🎉', '🎊', '✨', '🎈']],
  [/love you|miss you|❤️|😍|🥰|😘/i, ['❤️', '💖', '💕', '🌸']],
  [/good ?night|sweet dreams|🌙/i, ['🌙', '⭐', '✨', '💤']],
  [/good ?morning|☀️|🌞/i, ['☀️', '🌻', '✨', '🐣']],
];
export function celebrate(text) {
  const pieces = !calm.matches && typeof text === 'string' && PARTIES.find(([words]) => words.test(text))?.[1];
  if (!pieces) return;
  for (let i = 0; i < 26; i++) {
    setTimeout(() => spawn('petal', Math.random() * window.innerWidth, -30, pieces[i % pieces.length],
      Math.random() * 120 - 60, window.innerHeight * (0.6 + Math.random() * 0.45)), i * 45);
  }
}
