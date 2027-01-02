import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import * as C from '../../shared/crypto.js';
import { buildThread, isControl } from '../../shared/thread.js';
import { api } from './api.js';
import { Icon, Avatar, Sheet } from './ui.jsx';
import { lastSeenText, stateOf, statusOf, ACTIVITY } from './presence.js';
import Rich from './Rich.jsx';
import Countdown from './Countdown.jsx';
import Buddy from './Buddy.jsx';
import { burst, celebrate } from './fx.js';
import { Attachment, Viewer, isPicture, Sticker, StickerImage, STICKERS } from './Media.jsx';
import { MAX_FILE, uploadFile, fetchFile, customStickers, saveStickers, makeSticker, dataBytes } from './media.js';

const QUICK = ['❤️', '😂', '😮', '😢', '🙏', '👍'];
const EMOJI = '😀 😁 😂 🤣 😊 😍 🥰 😘 😎 🤓 🤔 🤨 😐 🙄 😴 🤤 😢 😭 😤 😡 🤯 😳 🥺 😱 🤗 🤭 🫡 😇 🥳 😅 😉 🙃 👍 👎 👌 ✌️ 🤞 👏 🙌 🙏 💪 👋 🤝 ❤️ 🧡 💛 💚 💙 💜 🖤 💔 🔥 ✨ 🎉 🎂 🎁 🌹 🌙 ☀️ ☕ 🍕 🍔 🍜 ⚽ 🎮 🎧 📷 ✈️ 🏠 💯 ✅ ❌ ❓ 👀'.split(' ');
export const TIMERS = [[0, '24 hours'], [30, '30 sec'], [300, '5 min'], [3600, '1 hour']];

const THEMES = ['candy', 'ocean', 'mint', 'grape', 'sunset'];
const savedTheme = () => { try { return THEMES.find((t) => t === localStorage.getItem('chat-theme')) || THEMES[0]; } catch { return THEMES[0]; } };
// One to three emoji on their own are shown big, without a bubble.
const jumbo = (text) => typeof text === 'string' && /^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\u200d|\ufe0f|\s)+$/u.test(text) && [...new Intl.Segmenter().segment(text.replace(/\s/g, ''))].length <= 3;

const clock = (ts) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
function day(ts) {
  const d = new Date(ts).toDateString();
  if (d === new Date().toDateString()) return 'Today';
  if (d === new Date(Date.now() - 86400_000).toDateString()) return 'Yesterday';
  return new Date(ts).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
}
export const summary = (b) => b.once ? 'View once message' : b.text ?? (b.sticker === true ? 'Sticker' : b.sticker ? STICKERS[b.sticker]?.[1] || 'Sticker' : b.file ? '📎 ' + b.file.name : 'Message');

// Remember each contact's keys the first time we see them; warn loudly if they ever change.
const pinKey = (me, peer) => `pin:${me}:${peer}`;
const fingerprint = (u) => `${u.signPublic}.${u.boxPublic}`;
export function keyChanged(me, u) {
  try {
    const saved = localStorage.getItem(pinKey(me, u.username));
    if (!saved) localStorage.setItem(pinKey(me, u.username), fingerprint(u));
    return !!saved && saved !== fingerprint(u);
  } catch { return false; }
}
export const receiptsOn = () => { try { return localStorage.getItem('receipts') !== 'off'; } catch { return true; } };

// Which pictures have already been opened in this browser (message ids only).
const openedList = (me) => { try { return JSON.parse(localStorage.getItem('opened:' + me)) || []; } catch { return []; } };

export function read(me, peer, e) {
  try { return { ...e, body: C.decryptMessage(me, peer, e) }; }
  catch { return { ...e, body: { text: '⚠ This message failed verification' }, bad: true }; }
}

// drafts and timers live in memory only, like the keys.
export default function Conversation({ me, peer, users, socket, memory, activity, startWithNumber, onBack, onProfile, onKeep, onCall }) {
  const name = peer.nickname || peer.displayName || peer.username;
  const myName = peer.myNickname || 'Me'; // what they chose to call you here
  const [events, setEvents] = useState(new Map());
  const arrived = useRef(new Set()); // sent or received while this chat is open, so only these animate in
  const stick = useRef(true);
  const lastTap = useRef({});
  const [unseen, setUnseen] = useState(null); // null while at the newest message, else how many came in below
  const [theme, setTheme] = useState(savedTheme);
  const [scheduled, setScheduled] = useState([]);
  const [draft, setDraft] = useState(memory.drafts[peer.username] || '');
  const [timer, setTimer] = useState(memory.timers[peer.username] || 0);
  const [once, setOnce] = useState(false);
  const [sendAt, setSendAt] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [editing, setEditing] = useState(null);
  const [menu, setMenu] = useState(null); // message id with its action sheet open
  const [selected, setSelected] = useState(null); // Set while choosing several
  const [panel, setPanel] = useState(''); // '', 'emoji', 'stickers', 'more'
  const [forwarding, setForwarding] = useState(null);
  const [reporting, setReporting] = useState(null);
  const [viewing, setViewing] = useState(null); // opened view-once message
  const [translated, setTranslated] = useState({});
  const [undo, setUndo] = useState(null);
  const [status, setStatus] = useState('');
  const [showNumber, setShowNumber] = useState(startWithNumber);
  const [showScheduled, setShowScheduled] = useState(false);
  const [mine, setMine] = useState(customStickers);
  const [, setTick] = useState(0);
  const list = useRef(null);
  const [opened, setOpened] = useState(() => new Set(openedList(me.username)));
  const [full, setFull] = useState(null); // picture shown full screen
  const [clearing, setClearing] = useState(false);
  const input = useRef(null);
  const changed = keyChanged(me.username, peer);
  const told = useRef({ kind: 'none', at: 0 });
  // Tells the other person what you are doing, at most every three seconds.
  const signal = (kind) => {
    const last = told.current;
    if (!socket.connected || (kind === last.kind && (kind === 'none' || Date.now() - last.at < 3000))) return;
    told.current = { kind, at: Date.now() };
    socket.emit('activity', { to: peer.username, kind });
  };
  useEffect(() => () => signal('none'), []);

  memory.drafts[peer.username] = editing ? memory.drafts[peer.username] : draft;
  memory.timers[peer.username] = timer;

  const merge = (items) => setEvents((old) => {
    const next = new Map(old);
    for (const e of items) next.set(e.id, { ...next.get(e.id), ...read(me, peer, e) });
    return next;
  });
  const messages = useMemo(() => buildThread(events.values()), [events]);
  const now = Date.now();
  const visible = messages.filter((m) => (!m.expiresAt || now < m.expiresAt) && (!m.body.ttl || now < m.ts + m.body.ttl * 1000));
  const pinned = visible.filter((m) => m.pinned);
  const find = (id) => visible.find((m) => m.id === id);
  const fail = (e) => setStatus(e.message || String(e));

  const ask = async (event, data) => {
    const res = await socket.timeout(8000).emitWithAck(event, data);
    if (res.error) throw new Error(res.error);
  };
  const seen = (items) => {
    const theirs = items.filter((e) => e.from === peer.username);
    if (!theirs.length || document.visibilityState !== 'visible') return;
    socket.emit('seen', peer.username, () => {});
    if (receiptsOn()) socket.emit('read', peer.username, () => {});
    else socket.emit('delivered', theirs.slice(-200).map((e) => e.id), () => {});
  };

  const loadScheduled = () => api('/scheduled/' + peer.username).then((l) => setScheduled(l.map((e) => read(me, peer, e)))).catch(() => {});
  async function loadHistory() {
    const items = await api('/messages/' + peer.username);
    // Anything that arrived while this was loading may be missing from it, so keep those.
    setEvents((old) => new Map([...[...old].filter(([id]) => arrived.current.has(id)), ...items.map((e) => [e.id, read(me, peer, e)])]));
    seen(items);
  }

  useEffect(() => {
    const ours = (e) => [e.from, e.to].includes(peer.username) && [e.from, e.to].includes(me.username);
    const onMessage = (e) => { if (ours(e)) {
      if (!arrived.current.has(e.id)) { const { body } = read(me, peer, e); celebrate(body.text); if (e.from === peer.username && !isControl(body)) setUnseen((n) => (n === null ? n : n + 1)); }
      arrived.current.add(e.id); merge([e]); seen([e]); setScheduled((l) => l.filter((x) => x.id !== e.id)); } };
    const onDeleted = ({ ids }) => {
      setEvents((old) => new Map([...old].filter(([id]) => !ids.includes(id))));
      setScheduled((l) => l.filter((x) => !ids.includes(x.id)));
    };
    const onStatus = ({ ids, ...change }) => setEvents((old) => new Map([...old].map(([id, e]) => [id, ids.includes(id) ? { ...e, ...change } : e])));
    // Either of you cleared the chat: forget everything this screen is holding.
    const onCleared = ({ peer: who }) => {
      if (who !== peer.username) return;
      setEvents(new Map()); setScheduled([]); setTranslated({}); setReplyTo(null); setEditing(null); setForwarding(null);
      setReporting(null); setViewing(null); setFull(null); setMenu(null); setSelected(null); setUndo(null); setDraft('');
      setStatus('This chat was cleared');
    };
    const reload = () => { loadHistory().catch(fail); loadScheduled(); };
    const onVisible = () => { if (document.visibilityState === 'visible') reload(); };
    const onKept = ({ peer: who }) => { if (who === peer.username) reload(); };
    socket.on('keep', onKept);
    socket.on('message', onMessage).on('deleted', onDeleted).on('status', onStatus).on('cleared', onCleared).on('connect', reload);
    document.addEventListener('visibilitychange', onVisible);
    reload();
    const clockTick = setInterval(() => setTick((n) => n + 1), 5000); // lets disappearing messages vanish
    return () => {
      socket.off('keep', onKept);
      socket.off('message', onMessage).off('deleted', onDeleted).off('status', onStatus).off('cleared', onCleared).off('connect', reload);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(clockTick);
    };
  }, []);

  // Keep the newest message in view, but leave the reader alone when they have scrolled up.
  const last = visible.at(-1)?.id;
  useEffect(() => {
    stick.current = true;
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior: arrived.current.has(last) ? 'smooth' : 'auto' });
  }, [last]);
  // When the keyboard, a panel or a late picture changes the space, stay with the newest message.
  useEffect(() => {
    const box = list.current;
    const watch = new ResizeObserver(() => { if (stick.current) box.scrollTop = box.scrollHeight; });
    watch.observe(box);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (!status || status.endsWith('…')) return;
    const t = setTimeout(() => setStatus(''), 5000);
    return () => clearTimeout(t);
  }, [status]);
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 8000);
    return () => clearTimeout(t);
  }, [undo]);

  // Encrypts, signs and sends one payload. Control messages (edits, reactions, pins) use this too.
  async function post(payload, { to = peer, at = 0, seconds = timer, single = false } = {}) {
    const body = { ...payload, ...(seconds && !isControl(payload) && { ttl: seconds }), ...(single && { once: true }) };
    const envelope = C.encryptMessage(me, to, body, at || undefined);
    const res = await socket.timeout(8000).emitWithAck('send', envelope, { ttl: body.ttl || 0, once: single, later: !!at, quiet: isControl(payload) });
    if (res.error) throw new Error(res.error);
    setStatus('');
    return envelope.id;
  }

  // Everything the person composes goes through here so timers, view once, replies and scheduling apply.
  async function compose(payload) {
    const at = sendAt ? new Date(sendAt).getTime() : 0;
    if (at && at < Date.now() + 60_000) throw new Error('Pick a time at least a minute from now');
    const id = await post({ ...payload, ...(replyTo && { reply: replyTo }) }, { at, single: once });
    setReplyTo(null);
    setOnce(false);
    setSendAt('');
    if (at) { loadScheduled(); setStatus('Scheduled'); } else setUndo({ id, file: payload.file });
  }

  async function submit(ev) {
    ev?.preventDefault();
    const words = draft.trim();
    if (!words || changed) return;
    try {
      if (editing) {
        await post({ type: 'edit', target: editing, text: words });
        setEditing(null);
        setDraft(memory.drafts[peer.username] || '');
      } else {
        signal('none');
        await compose({ text: words });
        burst(document.querySelector('.composer .send'), ['✨', '💬', '💛']);
        setDraft('');
      }
      setPanel('');
    } catch (e) { setStatus('Not sent: ' + e.message); }
  }

  async function sendBytes(bytes, fileName, extra = {}) {
    if (bytes.length > MAX_FILE) return setStatus('Files are limited to 10 MB');
    // A scheduled upload is nobody else's business yet.
    const busy = sendAt ? null : setInterval(() => signal('uploading'), 3000);
    if (busy) signal('uploading');
    try {
      setStatus('Encrypting and uploading…');
      await compose({ file: await uploadFile(peer.username, bytes, fileName, sendAt ? 0 : timer, once, sendAt ? new Date(sendAt).getTime() : 0), ...extra });
      setPanel('');
    } catch (e) { setStatus('Not sent: ' + e.message); }
    finally { clearInterval(busy); signal('none'); }
  }
  const attach = async (ev) => {
    const file = ev.target.files[0];
    ev.target.value = '';
    if (file) sendBytes(new Uint8Array(await file.arrayBuffer()), file.name);
  };
  async function addSticker(ev) {
    const file = ev.target.files[0];
    ev.target.value = '';
    if (!file) return;
    try {
      const next = [await makeSticker(file), ...mine].slice(0, 12);
      saveStickers(next);
      setMine(next);
    } catch { setStatus('Could not add that picture as a sticker'); }
  }

  async function remove(ids, scope) {
    const chosen = ids.map(find).filter(Boolean);
    const all = [...new Set([...ids, ...(scope === 'all' ? chosen.flatMap((m) => m.edits) : [])])];
    try {
      await ask('delete', { ids: all, scope });
      if (scope === 'all') for (const m of chosen) if (m.body.file && (m.from === me.username || m.body.once)) api('/files/' + m.body.file.fileId, { method: 'DELETE' }).catch(() => {});
    } catch (e) { fail(e); }
  }
  async function star(ids, on) {
    try {
      await ask('star', { ids, on });
      setEvents((old) => new Map([...old].map(([id, e]) => [id, ids.includes(id) ? { ...e, starred: on } : e])));
    } catch (e) { fail(e); }
  }
  const react = (m, emoji) => (m.reactions[me.username] !== emoji && burst(document.getElementById('m-' + m.id)?.querySelector('.body'), [emoji]), post({ type: 'react', target: m.id, emoji: m.reactions[me.username] === emoji ? '' : emoji }).catch(fail));
  const copy = (words) => navigator.clipboard.writeText(words).then(() => setStatus('Copied'), () => setStatus('Could not copy'));

  async function clearChat() {
    setClearing(false);
    try { await api('/messages/' + peer.username, { method: 'DELETE' }); } catch (e) { setStatus('Not cleared: ' + e.message); }
  }

  async function forward(to) {
    const chosen = forwarding.map(find).filter((m) => m && !m.body.once);
    setForwarding(null);
    try {
      for (const m of chosen) {
        const { text, sticker, file } = m.body;
        // Files are stored for one recipient, so a forwarded file is re-encrypted and uploaded again.
        const copyOf = file && await uploadFile(to.username, await fetchFile(file), file.name);
        await post({ ...(text !== undefined && { text }), ...(sticker && { sticker }), ...(copyOf && { file: copyOf }), forwarded: true }, { to, seconds: 0 });
      }
      setSelected(null);
      setStatus(`Forwarded to ${to.nickname || to.displayName || to.username}`);
    } catch (e) { setStatus('Not forwarded: ' + e.message); }
  }

  async function report(ev) {
    ev.preventDefault();
    const m = find(reporting);
    const reason = new FormData(ev.target).get('reason');
    setReporting(null);
    try {
      await api('/reports', { body: { messageId: m.id, reason: reason.trim(), text: String(summary(m.body)).slice(0, 2000) } });
      setStatus('Reported to the admin');
    } catch (e) { fail(e); }
  }

  // Uses the translator built into the browser, which runs on this device.
  const canTranslate = 'Translator' in window && 'LanguageDetector' in window;
  async function translate(m) {
    try {
      setStatus('Translating…');
      const target = navigator.language.split('-')[0];
      const detector = await window.LanguageDetector.create();
      const source = (await detector.detect(m.body.text))[0].detectedLanguage;
      if (source === target) return setStatus('That message already looks like your language');
      const translator = await window.Translator.create({ sourceLanguage: source, targetLanguage: target });
      const result = await translator.translate(m.body.text);
      setTranslated((t) => ({ ...t, [m.id]: result }));
      setStatus('');
    } catch { setStatus('This browser cannot translate that message'); }
  }

  function wrap(mark) {
    const el = input.current;
    const [a, b] = [el.selectionStart, el.selectionEnd];
    setDraft(draft.slice(0, a) + mark + draft.slice(a, b) + mark + draft.slice(b));
    setTimeout(() => { el.focus(); el.setSelectionRange(a + mark.length, b + mark.length); });
  }

  const toggle = (id) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const tap = (e, m) => {
    if (e.target.closest('a, button')) return;
    if (selected) toggle(m.id);
    else if (window.getSelection().toString() === '') {
      // A second tap soon after the first sends a heart; a single tap opens the actions.
      const again = lastTap.current.id === m.id && Date.now() - lastTap.current.at < 300;
      clearTimeout(lastTap.current.timer);
      if (again) {
        lastTap.current = {};
        burst(document.getElementById('m-' + m.id)?.querySelector('.body'), ['❤️', '💖', '💕']);
        if (m.reactions[me.username] !== '❤️') react(m, '❤️');
      } else lastTap.current = { id: m.id, at: Date.now(), timer: setTimeout(() => setMenu(m.id), 300) };
    }
  };
  const toNewest = () => { stick.current = true; setUnseen(null); list.current.scrollTo({ top: list.current.scrollHeight, behavior: 'smooth' }); };
  const jump = (id) => document.getElementById('m-' + id)?.scrollIntoView({ block: 'center', behavior: 'smooth' });

  const open = menu && find(menu);
  const chosen = selected ? [...selected].map(find).filter(Boolean) : [];
  const act = (fn) => () => { setMenu(null); fn(); };

  function openPicture(m) {
    if (selected) return toggle(m.id);
    const next = [...new Set([...opened, m.id])].slice(-1000);
    try { localStorage.setItem('opened:' + me.username, JSON.stringify(next)); } catch { /* private mode: covered again next time */ }
    setOpened(new Set(next));
    setFull(m.body.file);
  }

  function content(m) {
    const theirs = m.from !== me.username;
    if (m.body.once || m.once) return theirs
      ? <button className="file" onClick={() => setViewing(m)}><Icon name="lock" /><span>View once<small>Tap to open. It is deleted when you close it.</small></span></button>
      : <span className="muted"><Icon name="lock" /> View once message</span>;
    if (m.body.file) return <Attachment body={m.body} onError={setStatus}
      covered={theirs && isPicture(m.body) && !opened.has(m.id)} onOpen={isPicture(m.body) ? () => openPicture(m) : undefined} />;
    if (m.body.sticker) return <Sticker id={m.body.sticker} />;
    if (jumbo(m.body.text)) return <span className="big-emoji">{m.body.text}</span>;
    return <Rich text={String(m.body.text)} />;
  }

  return <>
    <header>
      {selected ? <>
        <button className="tool" onClick={() => setSelected(null)} aria-label="Stop selecting"><Icon name="close" /></button>
        <span className="title"><b>{selected.size} selected</b></span>
      </> : <>
        <button className="tool back" onClick={onBack} aria-label="Back"><Icon name="back" /></button>
        <button className="who-button" onClick={onProfile} aria-label="View profile">
          <span className="face"><Avatar name={peer.username} v={peer.avatar} />{peer.online && <span className={'live ' + stateOf(peer)} />}</span>
          <span className="title"><b>{name}</b><small className={activity ? 'doing' : ''} title={statusOf(peer)}><Icon name="lock" />{ACTIVITY[activity] || lastSeenText(peer) || 'Encrypted'}</small></span>
        </button>
        <button className="tool" onClick={() => onCall(false)} disabled={changed} title="Voice call" aria-label="Voice call"><Icon name="phone" /></button>
        <button className="tool" onClick={() => onCall(true)} disabled={changed} title="Video call" aria-label="Video call"><Icon name="video" /></button>
        <button className={'tool' + (showNumber ? ' on' : '')} onClick={() => setShowNumber(!showNumber)} title="Safety number" aria-label="Safety number"><Icon name="shield" /></button>
      </>}
    </header>
    {showNumber && <div className="banner"><code>{C.safetyNumber(me, peer)}</code>
      <span>Compare this with {name} in person or on a call. Both screens must match.</span></div>}
    {changed && <div className="banner danger">
      <span>{name}'s encryption keys changed. This can mean someone is intercepting. Check the safety number first.</span>
      <button onClick={() => { localStorage.setItem(pinKey(me.username, peer.username), fingerprint(peer)); setTick((n) => n + 1); }}>I checked, trust the new keys</button></div>}
    {pinned.length > 0 && <button className="pinned" onClick={() => jump(pinned.at(-1).id)}>
      <Icon name="pin" /><span className="clip">{summary(pinned.at(-1).body)}</span>{pinned.length > 1 && <small>{pinned.length} pinned</small>}
    </button>}

    <Countdown messages={visible} username={peer.username} name={name} mine={!!peer.keepMine} theirs={!!peer.keepTheirs} onChange={onKeep} />
    <div className={'messages theme-' + theme} ref={list} onScroll={(e) => {
      const l = e.currentTarget; const left = l.scrollHeight - l.scrollTop - l.clientHeight;
      stick.current = left < 80;
      setUnseen((n) => (left < 160 ? null : n ?? 0));
    }}>
      {!visible.length && <div className="starters">
        <span className="duo"><Buddy happy /><Avatar name={peer.username} v={peer.avatar} /></span>
        <h3>Say hi to {name}!</h3>
        <p className="note">Nothing here yet. Only you and {name} can read what comes next.</p>
        {['Hey 👋', 'Can you talk?', 'Let’s compare safety numbers'].map((t) => <button key={t} onClick={() => setDraft(t)}>{t}</button>)}
      </div>}
      {visible.map((m, i) => {
        const prev = visible[i - 1];
        const newDay = !prev || day(prev.ts) !== day(m.ts);
        const first = newDay || prev.from !== m.from || m.ts - prev.ts > 5 * 60_000;
        const own = m.from === me.username;
        const next = visible[i + 1];
        const end = !next || next.from !== m.from || next.ts - m.ts > 5 * 60_000 || day(next.ts) !== day(m.ts);
        const plain = !m.body.once && !m.once && !m.body.reply && !m.body.forwarded;
        const bare = plain && (m.body.sticker && !m.body.file ? 'bare' : jumbo(m.body.text) ? 'bare jumbo' : '');
        const quoted = m.body.reply && find(m.body.reply);
        const reactions = Object.entries(m.reactions);
        return <Fragment key={m.id}>
          {newDay && <div className="day">{day(m.ts)}</div>}
          {first && <div className={'who' + (own ? ' mine' : '')}>{own ? myName : name}</div>}
          <div id={'m-' + m.id} className={'msg' + (own ? ' mine' : '') + (m.bad ? ' bad' : '') + (selected?.has(m.id) ? ' selected' : '') + (arrived.current.has(m.id) ? ' fresh' : '') + (end ? ' group-end' : '') + (bare ? ' ' + bare : '')}
            onClick={(e) => tap(e, m)}>
            {selected && <input type="checkbox" checked={selected.has(m.id)} onChange={() => toggle(m.id)} aria-label="Select message" />}
            {!own && <span className="mini" aria-hidden="true">{end && <Avatar name={peer.username} v={peer.avatar} />}</span>}
            <div className="body">
              {m.body.forwarded && <small className="tag">↪ Forwarded</small>}
              {m.body.reply && <button className="quote" onClick={() => quoted && jump(quoted.id)}>
                <b>{quoted ? (quoted.from === me.username ? myName : name) : 'Reply'}</b>
                <span className="clip">{quoted ? summary(quoted.body) : 'Original message unavailable'}</span>
              </button>}
              {content(m)}
              {translated[m.id] && <div className="translation"><small>Translation</small>{translated[m.id]}</div>}
              <span className="meta">
                {m.pinned && <Icon name="pin" />}{m.starred && <Icon name="star" />}{m.body.ttl && <Icon name="timer" />}
                {m.edits.length > 0 && 'edited · '}<time dateTime={new Date(m.ts).toISOString()}>{clock(m.ts)}</time>
                {own && <span className={'ticks' + (m.readAt ? ' read' : '')} title={m.readAt ? 'Read' : m.deliveredAt ? 'Delivered' : 'Sent'}>{m.readAt || m.deliveredAt ? '✓✓' : '✓'}</span>}
                <button className="dots" onClick={() => setMenu(m.id)} aria-label="Message actions">•••</button>
              </span>
              {reactions.length > 0 && <div className="reactions">
                {[...new Set(reactions.map((r) => r[1]))].map((emoji) => <button key={emoji} className={m.reactions[me.username] === emoji ? 'on' : ''}
                  onClick={() => react(m, emoji)}>{emoji} {reactions.filter((r) => r[1] === emoji).length}</button>)}
              </div>}
            </div>
          </div>
        </Fragment>;
      })}
    </div>

    {unseen !== null && <div className="to-newest"><button onClick={toNewest} aria-label="Jump to the newest message">↓{unseen > 0 && <b>{unseen}</b>}</button></div>}
    {activity && <div className="activity" role="status"><Avatar name={peer.username} v={peer.avatar} /><span className="dots3"><i /><i /><i /></span>{name} is {activity === 'typing' ? 'typing' : 'sending a file'}</div>}
    {scheduled.length > 0 && <div className="scheduled">
      <button className="link" onClick={() => setShowScheduled(!showScheduled)}>🕒 {scheduled.length} scheduled</button>
      {showScheduled && scheduled.map((m) => <div key={m.id}>
        <span className="clip">{summary(m.body)}</span><small>{new Date(m.ts).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</small>
        <button className="quiet" onClick={() => remove([m.id], 'all')}>Cancel</button>
      </div>)}
    </div>}
    {status && <div className="banner" onClick={() => setStatus('')}>{status}</div>}
    {undo && find(undo.id) && <div className="toast"><span>Sent</span>
      <button className="link" onClick={() => { const words = find(undo.id).body.text; remove([undo.id], 'all'); setUndo(null); if (words) setDraft(words); }}>Undo</button></div>}

    {selected ? <div className="bulk">
      <button className="glass" disabled={!chosen.length} onClick={() => { star(chosen.map((m) => m.id), true); setSelected(null); }}>Star</button>
      <button className="glass" disabled={!chosen.length} onClick={() => setForwarding(chosen.map((m) => m.id))}>Forward</button>
      <button className="glass" disabled={!chosen.length} onClick={() => { remove(chosen.map((m) => m.id), 'me'); setSelected(null); }}>Delete for me</button>
      <button className="danger" disabled={!chosen.length || chosen.some((m) => m.from !== me.username)}
        onClick={() => { remove(chosen.map((m) => m.id), 'all'); setSelected(null); }}>Delete for everyone</button>
    </div> : <>
      {(replyTo || editing || timer > 0 || once || sendAt) && <div className="context">
        {editing && <span>✏️ Editing<button onClick={() => { setEditing(null); setDraft(memory.drafts[peer.username] || ''); }} aria-label="Stop editing">✕</button></span>}
        {replyTo && <span className="clip">↩ {find(replyTo) ? summary(find(replyTo).body) : 'Reply'}<button onClick={() => setReplyTo(null)} aria-label="Cancel reply">✕</button></span>}
        {timer > 0 && <span>⏱ {TIMERS.find((t) => t[0] === timer)[1]}<button onClick={() => setTimer(0)} aria-label="Turn off timer">✕</button></span>}
        {once && <span>👁 View once<button onClick={() => setOnce(false)} aria-label="Turn off view once">✕</button></span>}
        {sendAt && <span>🕒 {new Date(sendAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}<button onClick={() => setSendAt('')} aria-label="Send now instead">✕</button></span>}
      </div>}
      <form className={'composer theme-' + theme} onSubmit={submit}>
        <button type="button" className={'tool' + (panel === 'more' ? ' on' : '')} onClick={() => setPanel(panel === 'more' ? '' : 'more')} aria-label="More options"><Icon name="plus" /></button>
        <textarea ref={input} rows={Math.min(5, draft.split('\n').length)} value={draft} onChange={(e) => { setDraft(e.target.value); signal(e.target.value.trim() && !editing ? 'typing' : 'none'); }}
          onBlur={() => signal('none')}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e); }}
          enterKeyHint="send"
          placeholder="Say something sweet…" aria-label="Message" maxLength={4000} disabled={changed} />
        <button type="button" className={'tool' + (panel === 'emoji' || panel === 'stickers' ? ' on' : '')} onClick={() => setPanel(panel === 'emoji' || panel === 'stickers' ? '' : 'emoji')} aria-label="Emoji and stickers"><Icon name="smile" /></button>
        <button className={'send' + (draft.trim() ? ' ready' : '')} disabled={changed || !draft.trim()} aria-label="Send" onMouseDown={(e) => e.preventDefault()}><Icon name="send" /></button>
      </form>
      {panel === 'more' && !changed && <div className="panel more">
        <label className="pill">📎 Photo, GIF or file<input type="file" onChange={attach} /></label>
        <label className="choice">⏱ Disappearing messages
          <select value={timer} onChange={(e) => setTimer(Number(e.target.value))}>{TIMERS.map(([v, l]) => <option key={v} value={v}>{v === 0 && peer.keepMine && peer.keepTheirs ? 'Off' : l}</option>)}</select></label>
        <label className="choice">🕒 Send later<input type="datetime-local" value={sendAt} onChange={(e) => setSendAt(e.target.value)} /></label>
        <div className="choice">🎨 Chat colours<span className="themes">
          {THEMES.map((t) => <button key={t} type="button" className={'theme-dot theme-' + t + (t === theme ? ' on' : '')} aria-label={t + ' colours'} aria-pressed={t === theme}
            onClick={(e) => { localStorage.setItem('chat-theme', t); setTheme(t); burst(e.currentTarget, ['✨', '🎨']); }} />)}
        </span></div>
        <button type="button" className="choice clear-row" onClick={() => { setPanel(''); setClearing(true); }}>🗑 Clear chat</button>
        <label className="choice">👁 Next message is view once<input type="checkbox" checked={once} onChange={(e) => setOnce(e.target.checked)} /></label>
      </div>}
      {(panel === 'emoji' || panel === 'stickers') && !changed && <div className="panel">
        <div className="tabs">
          <button className={panel === 'emoji' ? 'on' : ''} onClick={() => setPanel('emoji')}>Emoji</button>
          <button className={panel === 'stickers' ? 'on' : ''} onClick={() => setPanel('stickers')}>Stickers</button>
          <span />
          <button onClick={() => wrap('**')} aria-label="Bold"><b>B</b></button>
          <button onClick={() => wrap('*')} aria-label="Italic"><em>I</em></button>
          <button onClick={() => wrap('`')} aria-label="Code">{'</>'}</button>
        </div>
        {panel === 'emoji'
          ? <div className="emoji">{EMOJI.map((e) => <button key={e} onClick={() => setDraft((d) => d + e)}>{e}</button>)}</div>
          : <div className="stickers">
            <label className="add" title="Add your own sticker">＋<input type="file" accept="image/png,image/jpeg,image/webp" onChange={addSticker} aria-label="Add your own sticker" /></label>
            {mine.map((data) => <span key={data} className="own-sticker">
              <button onClick={() => sendBytes(dataBytes(data), 'sticker.png', { sticker: true })} aria-label="Send your sticker"><StickerImage data={data} /></button>
              <button className="x" onClick={() => { const next = mine.filter((x) => x !== data); saveStickers(next); setMine(next); }} aria-label="Remove sticker">✕</button>
            </span>)}
            {Object.keys(STICKERS).map((id) => <button key={id} onClick={() => compose({ sticker: id }).then(() => setPanel(''), fail)} aria-label={STICKERS[id][1]}><Sticker id={id} /></button>)}
          </div>}
      </div>}
    </>}

    {open && <div className="sheet bottom" onClick={() => setMenu(null)}>
      <div className="card actions-sheet" role="menu" onClick={(e) => e.stopPropagation()}>
        <div className="quick">
          {QUICK.map((e) => <button key={e} className={open.reactions[me.username] === e ? 'on' : ''} onClick={act(() => react(open, e))}>{e}</button>)}
        </div>
        <button onClick={act(() => { setReplyTo(open.id); input.current?.focus(); })}>↩ Reply</button>
        {open.body.text !== undefined && !open.body.once && <button onClick={act(() => copy(open.body.text))}>⧉ Copy</button>}
        {open.from === me.username && open.body.text !== undefined && !open.body.once &&
          <button onClick={act(() => { setEditing(open.id); setDraft(open.body.text); input.current?.focus(); })}>✏️ Edit</button>}
        {!open.body.once && <button onClick={act(() => setForwarding([open.id]))}>↪ Forward</button>}
        <button onClick={act(() => post({ type: 'pin', target: open.id, on: !open.pinned }).catch(fail))}>📌 {open.pinned ? 'Unpin' : 'Pin'}</button>
        <button onClick={act(() => star([open.id], !open.starred))}>⭐ {open.starred ? 'Remove from saved' : 'Star and save'}</button>
        {canTranslate && open.body.text !== undefined && !open.body.once && <button onClick={act(() => translate(open))}>🌐 Translate</button>}
        <button onClick={act(() => setSelected(new Set([open.id])))}>☑️ Select</button>
        <button onClick={act(() => remove([open.id], 'me'))}>🗑 Delete for me</button>
        {open.from === me.username
          ? <button className="warn" onClick={act(() => remove([open.id], 'all'))}>🗑 Delete for everyone</button>
          : <button className="warn" onClick={act(() => setReporting(open.id))}>🚩 Report</button>}
      </div>
    </div>}

    {forwarding && <div className="sheet" onClick={() => setForwarding(null)}>
      <div className="card" onClick={(e) => e.stopPropagation()}>
        <h3>Forward to</h3>
        {users.map((u) => <button key={u.username} className="pick" onClick={() => forward(u)}><Avatar name={u.username} v={u.avatar} />{u.nickname || u.displayName || u.username}</button>)}
        <button className="glass" onClick={() => setForwarding(null)}>Cancel</button>
      </div>
    </div>}

    {reporting && <div className="sheet">
      <form className="card" onSubmit={report}>
        <h3>Report this message?</h3>
        <p className="note">The text of this one message will be sent to the admin <b>unencrypted</b>, along with your name.</p>
        <input name="reason" placeholder="What is wrong?" maxLength={300} required />
        <div className="actions"><button type="button" className="glass" onClick={() => setReporting(null)}>Cancel</button><button className="danger">Send report</button></div>
      </form>
    </div>}

    {clearing && <Sheet label="Clear chat" onClose={() => setClearing(false)}>
      <h3>Clear this chat for both of you?</h3>
      <p className="note">Every message, photo and file between you and {name} is deleted from the server and from both screens. It cannot be undone.</p>
      <div className="actions"><button type="button" className="glass" onClick={() => setClearing(false)}>Cancel</button>
        <button type="button" className="danger" onClick={clearChat}>Clear for both</button></div>
    </Sheet>}

    {full && <Viewer file={full} onClose={() => setFull(null)} onError={setStatus} />}

    {viewing && <div className="sheet">
      <div className="card once">
        {viewing.body.file ? <Attachment body={viewing.body} onError={setStatus} /> : viewing.body.sticker ? <Sticker id={viewing.body.sticker} /> : <p><Rich text={String(viewing.body.text)} /></p>}
        <button onClick={async () => { const m = viewing; setViewing(null); await remove([m.id], 'all'); }}>Done. Delete it</button>
      </div>
    </div>}
  </>;
}
