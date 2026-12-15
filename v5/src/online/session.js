// [소유: 온라인 팀] 1:1 방 세션. 방장(host)이 상태의 주인(권위)이고 게스트는 요청만 보낸다.
// 상태 머신: lobby → countdown → playing → result → lobby (라운드 번호로 구분)
import { createTransport } from './net.js';
import { randomId } from './code.js';
import { CHARACTERS, ITEMS } from '../char/catalog.js';

export const PROTO_V = 1;
export const HB_MS = 2000, UNSTABLE_MS = 6000, GONE_MS = 15000;
export const START_DELAY_MS = 5000;     // 시작 버튼 → 카운트다운 끝(곡 시작)까지
export const CHAT_MAX = 200, CHAT_KEEP = 50;
const SS_KEY = 'sb5:online';
const MOODS = ['hype', 'happy', 'basic', 'worry', 'cry'];

// ---------- 작은 도우미 ----------
const num = (v, lo, hi, d = 0) => { v = Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
const str = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
export function cleanPlayer(p = {}) {
  const chars = CHARACTERS.map((c) => c.id);
  const items = new Set(ITEMS.map((i) => i.id));
  const equip = {};
  if (p.equip && typeof p.equip === 'object') for (const k of ['outfit', 'hair', 'inear', 'mic', 'acc', 'light', 'bg']) { const v = p.equip[k]; if (typeof v === 'string' && (items.size === 0 || items.has(v))) equip[k] = v.slice(0, 40); }
  const adjust = {};
  if (p.adjust && typeof p.adjust === 'object') for (const [k, a] of Object.entries(p.adjust).slice(0, 20)) { if (a && typeof a === 'object') adjust[str(k, 40)] = { x: num(a.x, -500, 500), y: num(a.y, -500, 500), s: num(a.s, 0.2, 5, 1), r: num(a.r, -360, 360) }; }
  return { name: str(p.name, 16) || '친구', character: chars.includes(p.character) ? p.character : (chars[0] || 'ari'), equip, adjust };
}
function cleanResult(r) {
  if (!r || typeof r !== 'object') return null;
  return { score: Math.round(num(r.score, 0, 1000000)), accuracy: num(r.accuracy, 0, 100), maxCombo: Math.round(num(r.maxCombo, 0, 99999)), rank: str(r.rank, 2) || '-', cleared: !!r.cleared, quit: !!r.quit, totalNotes: Math.round(num(r.totalNotes, 0, 99999)) };
}
function cleanSong(s) {
  if (!s || typeof s !== 'object') return null;
  if (s.type === 'original') return { type: 'original', id: str(s.id, 40), title: str(s.title, 60) };
  if (s.type === 'youtube' && /^[A-Za-z0-9_-]{11}$/.test(s.videoId)) {
    const out = { type: 'youtube', videoId: s.videoId, title: str(s.title, 80) || '유튜브 곡', bpm: num(s.bpm, 40, 300, 120), firstBeat: num(s.firstBeat, 0, 30), lengthSec: num(s.lengthSec, 0, 1200) };
    const es = s.envSummary;
    if (es && typeof es === 'object' && typeof es.b === 'string' && es.b.length <= 200000) {
      out.envSummary = { r: num(es.r, 5, 100, 20), t0: num(es.t0, -5, 5, 0), b: es.b, ...(es.v === 2 ? { v: 2 } : {}) };
    }
    if ([1, 2, 3].includes(+s.hardStyle)) out.hardStyle = +s.hardStyle;
    return out;
  }
  return null;
}

// ---------- 이벤트 ----------
const listeners = new Map();
function emit(name, data) { for (const fn of [...(listeners.get(name) || [])]) { try { fn(data); } catch (e) { console.error('[online]', name, e); } } }

// ---------- 세션 ----------
export const S = {
  active: false, role: null, code: null, clientId: null, token: null, me: null,
  st: null, chat: [], offset: 0, synced: false,
  status: 'idle',            // idle | searching | waiting-approval | connected | host-lost | denied | closed
  peerConn: 'none',          // 상대 연결 상태: none | ok | unstable
  otherPeer: null, lastSeen: 0, playedRound: 0, resultSeenRound: 0, rewarded: {},
  myFinal: null, oppLive: null, pending: null, lastResult: null, closedReason: null,
  on(name, fn) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); return () => listeners.get(name)?.delete(fn); },
  get isHost() { return this.role === 'host'; },
  get mySlot() { return this.role; },
  get oppSlot() { return this.role === 'host' ? 'guest' : 'host'; },
  me_() { return this.st?.[this.mySlot] || null; },
  opp() { return this.st?.[this.oppSlot] || null; },
  hostNow() { return Date.now() + this.offset; },
};
let tr = null, timers = [], liveTimer = null, liveLast = 0, livePending = null, saveTimer = null, chatTimes = { host: [], guest: [] }, notFoundTimer = null;

function setStatus(s) { if (S.status !== s) { S.status = s; emit('status', s); } }
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (!S.active) return;
    const o = { role: S.role, hostId: S.hostId, code: S.code, clientId: S.clientId, token: S.token, me: S.me, playedRound: S.playedRound, resultSeenRound: S.resultSeenRound, rewarded: S.rewarded, lastResult: S.lastResult };
    if (S.isHost) { o.st = S.st; o.chat = S.chat; }
    try { sessionStorage.setItem(SS_KEY, JSON.stringify(o)); } catch {}
  }, 50);
}
export function savedSession() { try { return JSON.parse(sessionStorage.getItem(SS_KEY) || 'null'); } catch { return null; } }
function clearSaved() { try { sessionStorage.removeItem(SS_KEY); } catch {} }

function reset() {
  timers.forEach(clearInterval); timers = []; clearTimeout(notFoundTimer);
  tr?.leave(); tr = null;
  Object.assign(S, { active: false, role: null, code: null, token: null, st: null, chat: [], offset: 0, synced: false, peerConn: 'none', otherPeer: null, lastSeen: 0, myFinal: null, oppLive: null, pending: null });
}

function send(msg) { if (tr && S.otherPeer) tr.send(msg, S.otherPeer); }

function startTimers() {
  timers.push(setInterval(() => {
    if (!S.otherPeer && !(S.isHost && S.st?.guest)) return;
    if (S.isHost) { if (S.st.guest) broadcastState(); } else send({ t: 'hb' });
  }, HB_MS));
  timers.push(setInterval(watchdog, 1000));
}

function touch() {
  S.lastSeen = Date.now();
  if (S.peerConn !== 'ok') { S.peerConn = 'ok'; if (S.isHost && S.st.guest) { S.st.guest.conn = 'ok'; broadcastState(); } emit('conn', 'ok'); }
}

function watchdog() {
  const hasOpp = S.isHost ? !!S.st?.guest : S.status === 'connected' || S.status === 'host-lost';
  if (!hasOpp) return;
  const gap = Date.now() - S.lastSeen;
  if (gap > GONE_MS) {
    if (S.isHost) guestGone('timeout');
    else if (S.status !== 'host-lost') { S.peerConn = 'none'; setStatus('host-lost'); emit('conn', 'gone'); }
  } else if (gap > UNSTABLE_MS && S.peerConn === 'ok') {
    S.peerConn = 'unstable'; emit('conn', 'unstable');
    if (S.isHost && S.st.guest) { S.st.guest.conn = 'unstable'; broadcastState(); }
  }
}

// ================= 방장 =================
function newState(code) {
  return { v: PROTO_V, code, seq: 0, round: 0, phase: 'lobby', song: null, difficulty: 'normal', startAt: 0, host: null, guest: null, results: {}, forfeit: {} };
}
function hostPlayer(me, id) { return { id, ...cleanPlayer(me), ready: false, conn: 'ok', where: 'lobby' }; }

export function createRoom(code, me) {
  reset();
  Object.assign(S, { active: true, role: 'host', code, clientId: randomId(8), me, st: newState(code), chat: [], playedRound: 0, resultSeenRound: 0, rewarded: {}, lastResult: null, closedReason: null });
  S.st.host = hostPlayer(me, S.clientId);
  S.synced = true;
  openHost();
  setStatus('connected');
  addSystemChat('방을 만들었어요. 친구에게 방 코드를 알려 주세요.');
  persist();
}

function openHost() {
  tr = createTransport(S.code, {
    onPeerJoin(peerId) { tr.send({ t: 'host', v: PROTO_V, hostId: S.clientId }, peerId); },
    onPeerLeave(peerId) {
      if (S.pending?.peerId === peerId) { S.pending = null; emit('approval', null); }
      if (peerId === S.otherPeer) { S.otherPeer = null; S.lastSeen = Math.min(S.lastSeen, Date.now() - UNSTABLE_MS - 1); watchdog(); }
    },
    onError: (e) => emit('neterror', e),
    onMessage: hostOnMessage,
  });
  startTimers();
}

function hostOnMessage(m, peerId) {
  if (m.t === 'ping') { tr.send({ t: 'pong', t0: m.t0, th: Date.now() }, peerId); if (peerId === S.otherPeer) touch(); return; }
  if (m.t === 'hello') return hostHello(m, peerId);
  if (peerId !== S.otherPeer) return;          // 승인된 게스트만
  touch();
  const g = S.st.guest; if (!g) return;
  switch (m.t) {
    case 'hb': break;
    case 'ready':
      if (S.st.phase === 'lobby' && g.where === 'lobby') { g.ready = !!m.on; broadcastState(); }
      break;
    case 'where': g.where = ['lobby', 'battle', 'result'].includes(m.where) ? m.where : 'lobby'; if (g.where !== 'lobby') g.ready = false; broadcastState(); break;
    case 'chat': hostChat('guest', m.text, !!m.emote); break;
    case 'live': if (m.round === S.st.round) { S.oppLive = sanitizeLive(m); emit('live', S.oppLive); } break;
    case 'final': if (m.round === S.st.round) recordFinal('guest', cleanResult(m.r), m.quit ? 'quit' : null); break;
    case 'rematch': rematch(); break;
    case 'bye': guestGone('left'); break;
  }
}

function hostHello(m, peerId) {
  if (m.v !== PROTO_V) { tr.send({ t: 'deny', reason: 'version' }, peerId); return; }
  const g = S.st.guest;
  if (g && m.clientId === g.id && m.token && m.token === S.token) {           // 재접속
    S.otherPeer = peerId; touch();
    g.conn = 'ok';
    if ((S.st.phase === 'countdown' || S.st.phase === 'playing') && !S.st.results.guest && !S.st.forfeit.guest) recordFinal('guest', null, 'reload', true);
    tr.send({ t: 'welcome', token: S.token, hostId: S.clientId, resumed: true }, peerId);
    tr.send({ t: 'chatAll', list: S.chat }, peerId);
    broadcastState();
    addSystemChat(g.name + ' 님이 다시 연결됐어요.');
    return;
  }
  if (g) { tr.send({ t: 'deny', reason: 'full' }, peerId); return; }
  if (S.st.phase !== 'lobby') { tr.send({ t: 'deny', reason: 'busy' }, peerId); return; }
  if (S.pending && S.pending.peerId !== peerId) { tr.send({ t: 'deny', reason: 'full' }, peerId); return; }
  S.pending = { peerId, clientId: str(m.clientId, 40) || randomId(8), player: cleanPlayer(m.player) };
  tr.send({ t: 'wait' }, peerId);
  emit('approval', S.pending);
}

export function approve(ok) {
  const p = S.pending; if (!p || !S.isHost) return;
  S.pending = null; emit('approval', null);
  if (!ok) { tr.send({ t: 'deny', reason: 'host' }, p.peerId); return; }
  if (S.st.guest || S.st.phase !== 'lobby') { tr.send({ t: 'deny', reason: 'full' }, p.peerId); return; }
  S.token = randomId(16);
  S.st.guest = { id: p.clientId, ...p.player, ready: false, conn: 'ok', where: 'lobby' };
  S.otherPeer = p.peerId; touch();
  tr.send({ t: 'welcome', token: S.token, hostId: S.clientId }, p.peerId);
  tr.send({ t: 'chatAll', list: S.chat }, p.peerId);
  addSystemChat(S.st.guest.name + ' 님이 들어왔어요.');
  broadcastState();
}

export function kick() {
  if (!S.isHost || !S.st.guest) return;
  send({ t: 'deny', reason: 'kicked' });
  guestGone('kicked');
}

function guestGone(why) {
  const g = S.st.guest; if (!g) return;
  const ph = S.st.phase;
  if ((ph === 'countdown' || ph === 'playing') && !S.st.results.guest && !S.st.forfeit.guest) {
    recordFinal('guest', null, why === 'left' ? 'left' : 'timeout', true);
  }
  S.st.guest = null; S.token = null; S.otherPeer = null; S.peerConn = 'none'; S.oppLive = null;
  addSystemChat(g.name + (why === 'kicked' ? ' 님을 내보냈어요.' : why === 'left' ? ' 님이 나갔어요.' : ' 님의 연결이 끊겼어요.'));
  if (S.st.phase === 'result' || S.st.phase === 'lobby') { S.st.phase = 'lobby'; S.st.host.ready = false; }
  emit('conn', 'gone');
  broadcastState();
}

function broadcastState() {
  if (!S.isHost) return;
  S.st.seq++;
  send({ t: 'state', st: S.st });
  emit('state', S.st);
  persist();
}

export function setSong(song, difficulty) {
  if (!S.isHost || S.st.phase !== 'lobby') return;
  S.st.song = cleanSong(song); if (difficulty) S.st.difficulty = ['easy', 'normal', 'hard'].includes(difficulty) ? difficulty : 'normal';
  if (S.st.guest) S.st.guest.ready = false;     // 곡이 바뀌면 준비를 다시
  broadcastState();
}

export function canStart() {
  const st = S.st; if (!S.isHost || !st) return { ok: false, why: '' };
  if (st.phase !== 'lobby') return { ok: false, why: '아직 이전 판이 끝나지 않았어요.' };
  if (!st.guest) return { ok: false, why: '친구가 들어오면 시작할 수 있어요.' };
  if (st.guest.conn !== 'ok') return { ok: false, why: '친구 연결이 불안정해요.' };
  if (!st.song) return { ok: false, why: '노래를 먼저 골라 주세요.' };
  if (st.guest.where !== 'lobby') return { ok: false, why: '친구가 아직 결과 화면에 있어요.' };
  if (!st.guest.ready) return { ok: false, why: '친구가 준비하면 시작할 수 있어요.' };
  return { ok: true };
}
export function startBattle() {
  const c = canStart(); if (!c.ok) return c;
  const st = S.st;
  st.round++; st.phase = 'countdown'; st.startAt = Date.now() + START_DELAY_MS; st.results = {}; st.forfeit = {};
  st.host.ready = false; st.guest.ready = false;
  S.myFinal = null; S.oppLive = null;
  broadcastState();
  const r = st.round;
  setTimeout(() => { if (S.st && S.st.round === r && S.st.phase === 'countdown') { S.st.phase = 'playing'; broadcastState(); } }, START_DELAY_MS);
  return { ok: true };
}

function recordFinal(slot, r, forfeitReason, silent) {
  const st = S.st; if (st.phase !== 'countdown' && st.phase !== 'playing') return;
  if (r && !r.quit && !forfeitReason) st.results[slot] = r;
  else { st.forfeit[slot] = forfeitReason || 'quit'; if (r) st.results[slot] = r; }
  const done = (s) => !!st.results[s] || !!st.forfeit[s];
  if (done('host') && done('guest')) { st.phase = 'result'; }
  if (!silent) broadcastState(); else { st.seq++; send({ t: 'state', st }); emit('state', st); persist(); }
  if (st.phase === 'result') snapshotResult();
}

export function rematch() {
  if (S.isHost) {
    if (S.st.phase === 'result') { S.st.phase = 'lobby'; S.st.host.ready = false; if (S.st.guest) S.st.guest.ready = false; broadcastState(); }
  } else send({ t: 'rematch' });
}

function addSystemChat(text) { pushChat({ id: randomId(6), from: 'sys', name: '', text, at: S.hostNow() }); }
function pushChat(m) {
  S.chat.push(m); if (S.chat.length > CHAT_KEEP) S.chat.splice(0, S.chat.length - CHAT_KEEP);
  emit('chat', m);
  if (S.isHost) { send({ t: 'chat', m }); persist(); }
}

/** 연속 전송 제한: 일반 0.8초 간격 + 10초에 6개, 이모트는 0.4초 */
export function chatAllowed(slot, emote) {
  const now = Date.now(); const arr = chatTimes[slot] || (chatTimes[slot] = []);
  while (arr.length && now - arr[0] > 10000) arr.shift();
  const last = arr[arr.length - 1] || 0;
  if (now - last < (emote ? 400 : 800) || arr.length >= (emote ? 10 : 6)) return false;
  arr.push(now); return true;
}
function hostChat(slot, text, emote, checked) {
  text = str(text, CHAT_MAX); if (!text) return;
  if (!checked && !chatAllowed(slot, emote)) return;
  const p = S.st[slot]; if (!p) return;
  pushChat({ id: randomId(6), from: slot, name: p.name, text, at: Date.now(), emote: !!emote });
}

// ================= 게스트 =================
export function joinRoom(code, me, resume) {
  reset();
  Object.assign(S, { active: true, role: 'guest', code, me, hostId: resume?.hostId || null, clientId: resume?.clientId || randomId(8), token: resume?.token || null, playedRound: resume?.playedRound || 0, resultSeenRound: resume?.resultSeenRound || 0, rewarded: resume?.rewarded || {}, lastResult: resume?.lastResult || null, closedReason: null });
  setStatus('searching');
  tr = createTransport(code, {
    onPeerJoin(peerId) { tr.send({ t: 'hello', v: PROTO_V, clientId: S.clientId, token: S.token, player: cleanPlayer(me) }, peerId); },
    onPeerLeave(peerId) { if (peerId === S.otherPeer) { S.lastSeen = Math.min(S.lastSeen, Date.now() - UNSTABLE_MS - 1); watchdog(); } },
    onError: (e) => emit('neterror', e),
    onMessage: guestOnMessage,
  });
  notFoundTimer = setTimeout(() => { if (S.status === 'searching') emit('notfound', code); }, 20000);
  startTimers();
  persist();
}

function guestOnMessage(m, peerId) {
  if (m.t === 'host') { return; }              // 방장이 자신을 알림. hello는 onPeerJoin에서 이미 보냄
  if (m.t === 'wait') { if (!S.otherPeer) setStatus('waiting-approval'); return; }
  if (m.t === 'deny') {
    if (S.otherPeer && peerId !== S.otherPeer) return;
    S.closedReason = m.reason; setStatus('denied'); emit('closed', m.reason); clearSaved(); reset(); return;
  }
  if (m.t === 'welcome') {
    if (S.hostId && m.hostId !== S.hostId) return;        // 다른 사람이 방장인 척하는 것 무시
    S.otherPeer = peerId; S.token = m.token; S.hostId = m.hostId; touch();
    clearTimeout(notFoundTimer);
    setStatus('connected'); persist();
    syncClock();
    return;
  }
  if (peerId !== S.otherPeer) return;
  touch();
  if (S.status === 'host-lost') setStatus('connected');
  switch (m.t) {
    case 'state': {
      const st = m.st; if (!st || typeof st !== 'object') return;
      S.st = st; emit('state', st);
      if (st.phase === 'result') snapshotResult();
      persist(); break;
    }
    case 'chat': if (m.m) { S.chat.push(m.m); if (S.chat.length > CHAT_KEEP) S.chat.shift(); emit('chat', m.m); } break;
    case 'chatAll': S.chat = Array.isArray(m.list) ? m.list.slice(-CHAT_KEEP) : []; emit('chatAll', S.chat); break;
    case 'pong': onPong(m); break;
    case 'live': if (S.st && m.round === S.st.round) { S.oppLive = sanitizeLive(m); emit('live', S.oppLive); } break;
    case 'closed': S.closedReason = 'host-left'; setStatus('closed'); emit('closed', 'host-left'); clearSaved(); reset(); break;
  }
}

// 시계 맞추기: ping 10회, RTT가 가장 짧은 표본의 offset 사용
let pingSamples = [], syncResolve = null;
export function syncClock(n = 10) {
  if (S.isHost) return Promise.resolve(0);
  pingSamples = [];
  return new Promise((res) => {
    syncResolve = res;
    for (let i = 0; i < n; i++) setTimeout(() => send({ t: 'ping', t0: Date.now() }), i * 60);
    setTimeout(() => finishSync(), n * 60 + 1500);
  });
}
function onPong(m) {
  const t1 = Date.now(); const rtt = t1 - m.t0; if (!(rtt >= 0) || !Number.isFinite(m.th)) return;
  pingSamples.push({ rtt, off: m.th - (m.t0 + t1) / 2 });
  if (pingSamples.length >= 10) finishSync();
}
function finishSync() {
  if (!syncResolve) return;
  if (pingSamples.length) { const best = pingSamples.reduce((a, b) => (b.rtt < a.rtt ? b : a)); S.offset = best.off; S.rtt = best.rtt; S.synced = true; }
  const r = syncResolve; syncResolve = null; emit('sync', { offset: S.offset, rtt: S.rtt, samples: pingSamples.length }); r(S.offset);
}

// ================= 공통 =================
export function setReady(on) {
  if (S.isHost) return;
  const go = () => send({ t: 'ready', on: !!on });
  if (on) syncClock().then(go); else go();
}
export function setWhere(where) {
  if (!S.active) return;
  if (S.isHost) { if (S.st.host.where !== where) { S.st.host.where = where; broadcastState(); } }
  else send({ t: 'where', where });
}
export function sendChat(text, emote = false) {
  text = str(text, CHAT_MAX); if (!text) return { ok: false, why: 'empty' };
  if (S.isHost) { if (!chatAllowed('host', emote)) return { ok: false, why: 'fast' }; hostChat('host', text, emote, true); return { ok: true }; }
  if (!chatAllowed('me', emote)) return { ok: false, why: 'fast' };
  if (!S.otherPeer) return { ok: false, why: 'offline' };
  send({ t: 'chat', text, emote }); return { ok: true };
}
function sanitizeLive(m) {
  return { score: Math.round(num(m.score, 0, 1000000)), combo: Math.round(num(m.combo, 0, 99999)), maxCombo: Math.round(num(m.maxCombo, 0, 99999)), accuracy: num(m.accuracy, 0, 100), gauge: num(m.gauge, 0, 100), mood: MOODS.includes(m.mood) ? m.mood : 'basic', phase: str(m.phase, 16), finished: !!m.finished, at: Date.now() };
}
/** 점수 전송: 250ms throttle + 마지막 값 보장(trailing) */
export function sendLive(state, force) {
  if (!S.st) return;
  livePending = { t: 'live', round: S.st.round, score: state.score, combo: state.combo, maxCombo: state.maxCombo, accuracy: state.accuracy, gauge: state.gauge, mood: state.mood, phase: state.phase, finished: !!state.finished };
  const now = Date.now(), wait = 250 - (now - liveLast);
  const flush = () => { liveTimer = null; liveLast = Date.now(); if (livePending) { send(livePending); S.liveSent = (S.liveSent || 0) + 1; livePending = null; } };
  if (force || wait <= 0) { clearTimeout(liveTimer); flush(); } else if (!liveTimer) liveTimer = setTimeout(flush, wait);
}
/** 내 판이 끝남(결과 또는 기권) */
export function finishMine(result, quit) {
  if (!S.st) return;
  const r = cleanResult(result);
  S.myFinal = { round: S.st.round, r, quit: !!quit, raw: result };
  if (r) sendLive({ ...r, combo: 0, gauge: 0, mood: 'basic', phase: 'ended', finished: true }, true);
  if (S.isHost) recordFinal('host', r, quit ? 'quit' : null);
  else send({ t: 'final', round: S.st.round, r, quit: !!quit });
  persist();
}
function snapshotResult() {
  const st = S.st;
  if (S.lastResult && S.lastResult.round === st.round) return;
  S.lastResult = { round: st.round, song: st.song, difficulty: st.difficulty, results: JSON.parse(JSON.stringify(st.results)), forfeit: { ...st.forfeit }, host: st.host, guest: st.guest };
  emit('result', S.lastResult);
  persist();
}
/** 게스트 쪽: 방장이 사라진 채로 내 판이 끝났을 때 결과를 스스로 확정 */
export function localResultWithoutHost() {
  const st = S.st; if (!st) return null;
  S.lastResult = { round: st.round, song: st.song, difficulty: st.difficulty, results: { [S.mySlot]: S.myFinal?.r || null }, forfeit: { [S.oppSlot]: 'timeout' }, host: st.host, guest: st.guest, hostLost: true };
  persist(); return S.lastResult;
}
/** 승패: 'win' | 'lose' | 'draw' (내 기준) */
export function outcome(lr, mine = S.mySlot) {
  const other = mine === 'host' ? 'guest' : 'host';
  const fm = !!lr.forfeit?.[mine], fo = !!lr.forfeit?.[other];
  if (fm && fo) return 'draw'; if (fm) return 'lose'; if (fo) return 'win';
  const a = lr.results?.[mine]?.score ?? 0, b = lr.results?.[other]?.score ?? 0;
  return a > b ? 'win' : a < b ? 'lose' : 'draw';
}

export function leaveRoom() {
  if (!S.active) { clearSaved(); return; }
  if (S.isHost) send({ t: 'closed' }); else send({ t: 'bye' });
  clearSaved();
  const t = tr; tr = null;
  setTimeout(() => t?.leave(), 150);       // 마지막 메시지가 나가도록 잠깐 기다림
  timers.forEach(clearInterval); timers = [];
  S.active = false; S.role = null; S.st = null; S.otherPeer = null; setStatus('idle');
}

/** 새로고침 뒤 복귀 */
export function resumeSaved() {
  const s = savedSession(); if (!s || !s.code || !s.role) return false;
  if (s.role === 'host' && s.st) {
    reset();
    Object.assign(S, { active: true, role: 'host', code: s.code, clientId: s.clientId, token: s.token, me: s.me, st: s.st, chat: s.chat || [], playedRound: s.playedRound || 0, resultSeenRound: s.resultSeenRound || 0, rewarded: s.rewarded || {}, lastResult: s.lastResult || null, synced: true });
    S.st.host.ready = false;
    if (S.st.guest) { S.st.guest.conn = 'unstable'; S.lastSeen = Date.now() - UNSTABLE_MS - 1; S.peerConn = 'unstable'; }
    openHost(); setStatus('connected');
    if (S.st.phase === 'countdown' || S.st.phase === 'playing') {
      if (!S.st.results.host && !S.st.forfeit.host) recordFinal('host', null, 'reload');
      S.playedRound = S.st.round;
    }
    persist(); return true;
  }
  if (s.role === 'guest') { joinRoom(s.code, s.me, s); return true; }
  return false;
}
export function _debug() { return { tr, chatTimes }; }
