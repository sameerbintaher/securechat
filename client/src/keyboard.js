// A phone keyboard covers the page without resizing it, so the app is sized to the part still visible.
// iOS reports the new size only after the keyboard has finished moving. To move together with it, the height
// seen last time is applied the moment the message box is tapped, and corrected when the real one arrives.
export function fitKeyboard() {
  const view = window.visualViewport;
  if (!view) return () => {};
  const root = document.documentElement;
  const touch = matchMedia('(pointer: coarse)').matches;
  const typing = () => document.activeElement?.matches('textarea, input:not([type=checkbox], [type=file], [type=range])');
  const saved = () => 'keyboard-' + screen.orientation?.type;
  let settle;

  const size = (height, top) => {
    const list = document.querySelector('.messages');
    const atEnd = list && list.scrollHeight - list.scrollTop - list.clientHeight < 80;
    root.style.setProperty('--app-height', height + 'px');
    root.style.setProperty('--app-top', top + 'px');
    root.classList.toggle('keyboard', window.innerHeight - height > 120);
    if (atEnd) requestAnimationFrame(() => { list.scrollTop = list.scrollHeight; });
  };
  const fit = () => {
    if (view.scale > 1.01) return; // pinch zoom, not the keyboard
    const covered = window.innerHeight - view.height;
    if (touch && typing() && covered > 120) localStorage.setItem(saved(), Math.round(covered));
    size(view.height, view.offsetTop);
    // Forms need the same care as the chat: keep the box being typed in above the keyboard.
    if (document.activeElement?.closest('.scroll')) document.activeElement.scrollIntoView({ block: 'center' });
  };
  const focus = (e) => {
    const height = Number(localStorage.getItem(saved()));
    if (!touch || !height || !e.target.matches('.composer textarea')) return;
    clearTimeout(settle);
    size(window.innerHeight - height, 0);
    settle = setTimeout(fit, 700); // puts it right if no keyboard appeared after all
  };
  const blur = () => {
    clearTimeout(settle);
    settle = setTimeout(() => { if (!typing()) size(window.innerHeight, 0); }, 60);
  };

  fit();
  view.addEventListener('resize', fit);
  view.addEventListener('scroll', fit);
  document.addEventListener('focusin', focus);
  document.addEventListener('focusout', blur);
  return () => {
    clearTimeout(settle);
    view.removeEventListener('resize', fit);
    view.removeEventListener('scroll', fit);
    document.removeEventListener('focusin', focus);
    document.removeEventListener('focusout', blur);
  };
}
