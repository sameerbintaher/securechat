import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as C from '../../shared/crypto.js';
import { api } from './api.js';
import { Avatar, Icon } from './ui.jsx';
import { chime } from './notify.js';

const LABEL = { ringing: 'is calling you…', starting: 'Getting ready…', calling: 'Ringing…', connecting: 'Connecting…' };
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

// Wait until the addresses to reach this device are known, so one note is enough to set up the call.
const gathered = (pc) => new Promise((done) => {
  if (pc.iceGatheringState === 'complete') return done();
  const t = setTimeout(done, 2500);
  pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); done(); } });
});

export default function Call({ me, peer, call, socket, name, onClose }) {
  const [state, setState] = useState(call.offer ? 'ringing' : 'starting');
  const [ended, setEnded] = useState('');
  const [muted, setMuted] = useState(false);
  const [camera, setCamera] = useState(call.video);
  const [seconds, setSeconds] = useState(0);
  const pc = useRef(null), local = useRef(null), facing = useRef('user'), over = useRef(false);
  const remoteView = useRef(null), selfView = useRef(null);

  function send(kind, extra) {
    const envelope = C.encryptMessage(me, peer, { type: 'call', kind, id: call.id, video: call.video, ...extra });
    return socket.timeout(8000).emitWithAck('call', envelope, { kind });
  }
  function finish(why, tell) {
    if (over.current) return;
    over.current = true;
    if (tell) send('end', {}).catch(() => {});
    local.current?.getTracks().forEach((t) => t.stop());
    pc.current?.close();
    setEnded(why);
    setTimeout(onClose, why ? 1800 : 0);
  }

  async function prepare() {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
      video: call.video && { facingMode: 'user' },
    });
    if (over.current) { stream.getTracks().forEach((t) => t.stop()); return false; }
    local.current = stream;
    if (selfView.current && call.video) selfView.current.srcObject = stream;
    const { iceServers } = await api('/ice');
    if (over.current) return false;
    const conn = new RTCPeerConnection({ iceServers });
    pc.current = conn;
    stream.getTracks().forEach((t) => conn.addTrack(t, stream));
    conn.ontrack = (e) => { if (remoteView.current.srcObject !== e.streams[0]) { remoteView.current.srcObject = e.streams[0]; remoteView.current.play().catch(() => {}); } };
    let joined = false;
    conn.onconnectionstatechange = () => {
      if (conn.connectionState === 'connected') { joined = true; setState('live'); }
      if (conn.connectionState === 'failed') finish(joined ? 'The call dropped.' : 'Could not connect. One of your networks may block calls.', true);
    };
    return true;
  }
  const failed = (e) => finish(e?.name === 'NotAllowedError' ? 'Allow the microphone and camera to make calls.' : 'The call could not start.', true);

  async function start() {
    try {
      if (!await prepare()) return;
      await pc.current.setLocalDescription(await pc.current.createOffer());
      await gathered(pc.current);
      if (over.current) return;
      const res = await send('offer', { sdp: pc.current.localDescription.sdp });
      if (res.error) return finish(res.error === 'dnd' ? `${name} does not want to be disturbed.` : res.error);
      setState((s) => (s === 'starting' ? 'calling' : s));
    } catch (e) { failed(e); }
  }
  async function accept() {
    setState('connecting');
    try {
      if (!await prepare()) return;
      await pc.current.setRemoteDescription({ type: 'offer', sdp: call.offer });
      await pc.current.setLocalDescription(await pc.current.createAnswer());
      await gathered(pc.current);
      if (over.current) return;
      const res = await send('answer', { sdp: pc.current.localDescription.sdp });
      if (res.error) finish(res.error);
    } catch (e) { failed(e); }
  }

  useEffect(() => {
    const onNote = (e) => {
      if (e.from !== peer.username || e.to !== me.username) return;
      let body;
      try { body = C.decryptMessage(me, peer, e); } catch { return; }
      if (body.type !== 'call' || body.id !== call.id) return;
      if (body.kind === 'answer') {
        setState('connecting');
        pc.current?.setRemoteDescription({ type: 'answer', sdp: body.sdp }).catch(failed);
      }
      if (body.kind === 'end') finish(body.busy ? `${name} is on another call.` : 'Call ended');
    };
    const onTaken = ({ peer: who }) => { if (who === peer.username && !pc.current) finish('Handled on your other device'); };
    socket.on('call', onNote).on('call-taken', onTaken);
    if (!call.offer) start();
    return () => {
      socket.off('call', onNote).off('call-taken', onTaken);
      finish('', !!pc.current);
    };
  }, []);

  // Ring while waiting, give up after a while, and count once connected.
  useEffect(() => {
    if (state === 'live') {
      const t = setInterval(() => setSeconds((s) => s + 1), 1000);
      return () => clearInterval(t);
    }
    if (state === 'connecting') return;
    const ring = () => { chime(); if (state === 'ringing') navigator.vibrate?.([300, 150, 300]); };
    ring();
    const t = setInterval(ring, 2000);
    const giveUp = setTimeout(() => finish('No answer', true), 45_000);
    return () => { clearInterval(t); clearTimeout(giveUp); };
  }, [state]);

  function toggle(kind, on, set) {
    local.current?.getTracks().filter((t) => t.kind === kind).forEach((t) => { t.enabled = on; });
    set();
  }
  async function flip() {
    try {
      facing.current = facing.current === 'user' ? 'environment' : 'user';
      const [next] = (await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing.current } })).getVideoTracks();
      const old = local.current.getVideoTracks()[0];
      await pc.current.getSenders().find((s) => s.track?.kind === 'video')?.replaceTrack(next);
      local.current.removeTrack(old); old.stop(); local.current.addTrack(next);
      next.enabled = camera;
      selfView.current.srcObject = local.current;
    } catch { /* there is no second camera */ }
  }

  return createPortal(<div className={'call' + (call.video ? ' video' : '') + (state === 'live' ? ' live-call' : '')} role="dialog" aria-label="Call">
    <video ref={remoteView} className="call-remote" autoPlay playsInline />
    {call.video && <video ref={selfView} className={'call-self' + (camera ? '' : ' off') + (state === 'ringing' ? ' waiting' : '')} autoPlay playsInline muted />}
    <div className="call-who">
      <span className="call-face"><Avatar name={peer.username} v={peer.avatar} /></span>
      <h2>{name}</h2>
      <p role="status">{ended || (state === 'live' ? clock(seconds) : LABEL[state])}</p>
      <small>🔒 Encrypted</small>
    </div>
    {!ended && <div className="call-buttons">
      {state === 'ringing' ? <>
        <button className="call-end" onClick={() => finish('', true)}><i>✖</i>Decline</button>
        <button className="call-yes" onClick={accept}><i><Icon name={call.video ? 'video' : 'phone'} /></i>Answer</button>
      </> : <>
        <button className={muted ? 'on' : ''} onClick={() => toggle('audio', muted, () => setMuted(!muted))} aria-pressed={muted}><i>{muted ? '🔇' : '🎙️'}</i>{muted ? 'Unmute' : 'Mute'}</button>
        {call.video && <button className={camera ? '' : 'on'} onClick={() => toggle('video', !camera, () => setCamera(!camera))} aria-pressed={!camera}><i>{camera ? '📹' : '🚫'}</i>Camera</button>}
        {call.video && <button onClick={flip}><i>🔄</i>Flip</button>}
        <button className="call-end" onClick={() => finish('', true)}><i><Icon name="phone" /></i>Hang up</button>
      </>}
    </div>}
  </div>, document.body);
}
