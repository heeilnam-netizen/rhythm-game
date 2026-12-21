// [소유: 온라인 팀] 방 세션(최대 4명: 방장 + 친구 3명). 방장(host)이 상태의 주인(권위)이고 게스트는 요청만 보낸다.
// 상태 머신: lobby → countdown → playing → result → lobby (라운드 번호로 구분)
import { createTransport } from './net.js';
import { randomId } from './code.js';
import { CHARACTERS, ITEMS } from '../char/catalog.js';
import { cleanDiffAll, diffConfig, rankConfig } from '../engine/chartconfig.js';
import { scoreFactor, deviceKind } from './scores.js';

export const PROTO_V = 1;
export const HB_MS = 2000, UNSTABLE_MS = 6000, GONE_MS = 15000;
export const START_DELAY_MS = 5000;     // 시작 버튼 → 카운트다운 끝(곡 시작)까지
export const CHAT_MAX = 200, CHAT_KEEP = 50;
const SS_KEY = 'sb5:online';
const MOODS = ['hype', 'happy', 'basic', 'worry', 'cry'];
export const MAX_PLAYERS = 4;
/** 자리 이름. 첫 친구는 예전처럼 'guest'(2인 호환), 그 뒤는 g2, g3 */
export const SLOTS = ['host', 'guest', 'g2', 'g3'];
export const GUEST_SLOTS = SLOTS.slice(1);

// ---------- 작은 도우미 ----------
const num = (v, lo, hi, d = 0) => { v = Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
const str = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
export function cleanPlayer(p = {}) {
  const chars = CHARACTERS.map((c) => c.id);
  const items = new Set(ITEMS.map((i) => i.id));
  const equip = {};
  if (p.equip && typeof p.equip === 'object') for (const k of ['outfit', 'inear', 'mic', 'acc', 'light', 'bg', 'lane']) { const v = p.equip[k]; if (typeof v === 'string' && (items.size === 0 || items.has(v))) equip[k] = v.slice(0, 40); }
  const adjust = {};
  if (p.adjust && typeof p.adjust === 'object') for (const [k, a] of Object.entries(p.adjust).slice(0, 20)) { if (a && typeof a === 'object') adjust[str(k, 40)] = { x: num(a.x, -500, 500), y: num(a.y, -500, 500), s: num(a.s, 0.2, 5, 1), r: num(a.r, -360, 360) }; }
  return { name: str(p.name, 16) || '친구', character: chars.includes(p.character) ? p.character : (chars[0] || 'ari'), equip, adjust };
}
function cleanResult(r) {
  if (!r || typeof r !== 'object') return null;
  return { score: Math.round(num(r.score, 0, 1000000)), accuracy: num(r.accuracy, 0, 100), maxCombo: Math.round(num(r.maxCombo, 0, 99999)), rank: str(r.rank, 2) || '-', cleared: !!r.cleared, quit: !!r.quit, totalNotes: Math.round(num(r.totalNotes, 0, 99999)),
    ...(r.keys === 5 || r.keys === 7 ? { keys: r.keys } : {}), ...(['pc', 'tablet', 'phone'].includes(r.dev) ? { dev: r.dev } : {}) };
}
function cleanSong(s) {
  if (!s || typeof s !== 'object') return null;
  if (s.type === 'original') return { type: 'original', id: str(s.id, 40), title: str(s.title, 60), ...(s.diffCfg ? { diffCfg: cleanDiffAll(s.diffCfg) } : {}) };
  if (s.type === 'youtube' && /^[A-Za-z0-9_-]{11}$/.test(s.videoId)) {
    const out = { type: 'youtube', videoId: s.videoId, title: str(s.title, 80) || '유튜브 곡', bpm: num(s.bpm, 40, 300, 120), firstBeat: num(s.firstBeat, 0, 30), lengthSec: num(s.lengthSec, 0, 1200) };
    const es = s.envSummary;
    if (es && typeof es === 'object' && typeof es.b === 'string' && es.b.length <= 200000) {
      out.envSummary = { r: num(es.r, 5, 100, 20), t0: num(es.t0, -5, 5, 0), b: es.b, ...(es.v === 2 ? { v: 2 } : {}), ...(es.ai ? { ai: 1 } : {}) };
    }
    if ([1, 2, 3].includes(+s.hardStyle)) out.hardStyle = +s.hardStyle;
    if (s.diffCfg) out.diffCfg = cleanDiffAll(s.diffCfg);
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
  myFinal: null, oppLive: null, lives: {}, pending: null, pendingQ: [], lastResult: null, closedReason: null,
  slot: null, peerOf: {}, seen: {}, tokens: {},
  on(name, fn) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); return () => listeners.get(name)?.delete(fn); },
  get isHost() { return this.role === 'host'; },
  get mySlot() { return this.role === 'host' ? 'host' : (this.slot || 'guest'); },
  /** 나를 뺀, 방에 있는 사람 자리들 */
  oppSlots() { return this.st ? SLOTS.filter((k) => k !== this.mySlot && this.st[k]) : []; },
  get oppSlot() { return this.oppSlots()[0] || (this.role === 'host' ? 'guest' : 'host'); },
  me_() { return this.st?.[this.mySlot] || null; },
  opp() { return this.st?.[this.oppSlot] || null; },
  opps() { return this.oppSlots().map((k) => [k, this.st[k]]); },
  guestSlots() { return this.st ? GUEST_SLOTS.filter((k) => this.st[k]) : []; },
  hostNow() { return Date.now() + this.offset; },
};
let tr = null, timers = [], liveTimer = null, liveLast = 0, livePending = null, saveTimer = null, chatTimes = {}, notFoundTimer = null;

function setStatus(s) { if (S.status !== s) { S.status = s; emit('status', s); } }
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (!S.active) return;
    const o = { role: S.role, slot: S.slot, hostId: S.hostId, code: S.code, clientId: S.clientId, token: S.token, me: S.me, playedRound: S.playedRound, resultSeenRound: S.resultSeenRound, rewarded: S.rewarded, lastResult: S.lastResult };
    if (S.isHost) { o.st = S.st; o.chat = S.chat; o.tokens = S.tokens; }
    try { sessionStorage.setItem(SS_KEY, JSON.stringify(o)); } catch {}
  }, 50);
}
export function savedSession() { try { return JSON.parse(sessionStorage.getItem(SS_KEY) || 'null'); } catch { return null; } }
function clearSaved() { try { sessionStorage.removeItem(SS_KEY); } catch {} }

function reset() {
  timers.forEach(clearInterval); timers = []; clearTimeout(notFoundTimer);
  tr?.leave(); tr = null;
  Object.assign(S, { active: false, role: null, slot: null, code: null, token: null, st: null, chat: [], offset: 0, synced: false, peerConn: 'none', otherPeer: null, lastSeen: 0, myFinal: null, oppLive: null, lives: {}, pending: null, pendingQ: [], peerOf: {}, seen: {}, tokens: {} });
}

/** 게스트: 방장에게. 방장: 들어온 친구 모두에게(또는 except 자리 빼고) */
function send(msg, except) {
  if (!tr) return;
  if (S.isHost) { for (const k of GUEST_SLOTS) { const pid = S.peerOf[k]; if (pid && k !== except && S.st?.[k]) tr.send(msg, pid); } }
  else if (S.otherPeer) tr.send(msg, S.otherPeer);
}
function slotOfPeer(peerId) { return GUEST_SLOTS.find((k) => S.peerOf[k] === peerId) || null; }

function startTimers() {
  timers.push(setInterval(() => {
    if (S.isHost) { if (S.guestSlots().length) broadcastState(); }
    else if (S.otherPeer) send({ t: 'hb' });
  }, HB_MS));
  timers.push(setInterval(watchdog, 1000));
}

/** 방장 쪽 전체 연결 상태: 한 명이라도 불안정하면 unstable */
function hostConnSummary() {
  const gs = S.guestSlots(); const v = !gs.length ? 'none' : gs.some((k) => S.st[k].conn !== 'ok') ? 'unstable' : 'ok';
  if (S.peerConn !== v) { S.peerConn = v; emit('conn', v); }
}
function touch(slot) {
  if (S.isHost) {
    if (!slot) return; S.seen[slot] = Date.now();
    const g = S.st[slot]; if (g && g.conn !== 'ok') { g.conn = 'ok'; broadcastState(); }
    hostConnSummary(); return;
  }
  S.lastSeen = Date.now();
  if (S.peerConn !== 'ok') { S.peerConn = 'ok'; emit('conn', 'ok'); }
}

function watchdog() {
  if (S.isHost) {
    for (const k of S.guestSlots()) {
      const gap = Date.now() - (S.seen[k] || 0);
      if (gap > GONE_MS) guestGone(k, 'timeout');
      else if (gap > UNSTABLE_MS && S.st[k].conn === 'ok') { S.st[k].conn = 'unstable'; broadcastState(); emit('conn', 'unstable'); }
    }
    hostConnSummary(); return;
  }
  if (!(S.status === 'connected' || S.status === 'host-lost')) return;
  const gap = Date.now() - S.lastSeen;
  if (gap > GONE_MS) { if (S.status !== 'host-lost') { S.peerConn = 'none'; setStatus('host-lost'); emit('conn', 'gone'); } }
  else if (gap > UNSTABLE_MS && S.peerConn === 'ok') { S.peerConn = 'unstable'; emit('conn', 'unstable'); }
}

// ================= 방장 =================
function newState(code) {
  return { v: PROTO_V, code, seq: 0, round: 0, phase: 'lobby', song: null, difficulty: 'normal', startAt: 0, host: null, guest: null, g2: null, g3: null, inRound: [], roundPlayers: {}, results: {}, forfeit: {} };
}
function hostPlayer(me, id) { return { id, ...cleanPlayer(me), ready: false, conn: 'ok', where: 'lobby' }; }

export function createRoom(code, me) {
  reset();
  Object.assign(S, { active: true, role: 'host', code, clientId: randomId(8), me, st: newState(code), chat: [], playedRound: 0, resultSeenRound: 0, rewarded: {}, lastResult: null, closedReason: null });
  S.st.host = hostPlayer(me, S.clientId);
  S.synced = true;
  openHost();
  setStatus('connected');
  addSystemChat('방을 만들었어요. 친구에게 방 코드를 알려 주세요. (최대 4명)');
  persist();
}

function openHost() {
  tr = createTransport(S.code, {
    onPeerJoin(peerId) { tr.send({ t: 'host', v: PROTO_V, hostId: S.clientId }, peerId); },
    onPeerLeave(peerId) {
      if (S.pendingQ.some((p) => p.peerId === peerId)) { S.pendingQ = S.pendingQ.filter((p) => p.peerId !== peerId); nextPending(); }
      const k = slotOfPeer(peerId);
      if (k) { delete S.peerOf[k]; S.seen[k] = Math.min(S.seen[k] || 0, Date.now() - UNSTABLE_MS - 1); watchdog(); }
    },
    onError: (e) => emit('neterror', e),
    onMessage: hostOnMessage,
  });
  startTimers();
}

function hostOnMessage(m, peerId) {
  const slot = slotOfPeer(peerId);
  if (m.t === 'ping') { tr.send({ t: 'pong', t0: m.t0, th: Date.now() }, peerId); if (slot) touch(slot); return; }
  if (m.t === 'hello') return hostHello(m, peerId);
  if (!slot) return;          // 승인된 친구만
  touch(slot);
  const g = S.st[slot]; if (!g) return;
  switch (m.t) {
    case 'hb': break;
    case 'ready':
      if (S.st.phase === 'lobby' && g.where === 'lobby') { g.ready = !!m.on; broadcastState(); }
      break;
    case 'where': g.where = ['lobby', 'battle', 'result'].includes(m.where) ? m.where : 'lobby'; if (g.where !== 'lobby') g.ready = false; broadcastState(); break;
    case 'chat': hostChat(slot, m.text, !!m.emote); break;
    case 'live':
      if (m.round === S.st.round) {
        const l = sanitizeLive(m, slot); S.lives[slot] = l; if (slot === S.oppSlot) S.oppLive = l; emit('live', l);
        send({ ...m, t: 'live', from: slot }, slot);     // 다른 친구들에게도 전달
      }
      break;
    case 'final': if (m.round === S.st.round) recordFinal(slot, cleanResult(m.r), m.quit ? 'quit' : null); break;
    case 'rematch': rematch(); break;
    case 'bye': guestGone(slot, 'left'); break;
  }
}

function hostHello(m, peerId) {
  if (m.v !== PROTO_V) { tr.send({ t: 'deny', reason: 'version' }, peerId); return; }
  const cid = str(m.clientId, 40);
  const back = GUEST_SLOTS.find((k) => S.st[k] && S.st[k].id === cid && m.token && m.token === S.tokens[k]);
  if (back) {           // 재접속
    const g = S.st[back];
    S.peerOf[back] = peerId; S.seen[back] = 0; touch(back);
    g.conn = 'ok';
    if ((S.st.phase === 'countdown' || S.st.phase === 'playing') && S.st.inRound?.includes(back) && !S.st.results[back] && !S.st.forfeit[back]) recordFinal(back, null, 'reload', true);
    tr.send({ t: 'welcome', token: S.tokens[back], hostId: S.clientId, slot: back, resumed: true }, peerId);
    tr.send({ t: 'chatAll', list: S.chat }, peerId);
    broadcastState();
    addSystemChat(g.name + ' 님이 다시 연결됐어요.');
    return;
  }
  if (S.st.phase !== 'lobby') { tr.send({ t: 'deny', reason: 'busy' }, peerId); return; }
  if (S.pendingQ.some((p) => p.peerId === peerId)) { tr.send({ t: 'wait' }, peerId); return; }
  if (S.guestSlots().length + S.pendingQ.length >= MAX_PLAYERS - 1) { tr.send({ t: 'deny', reason: 'full' }, peerId); return; }
  S.pendingQ.push({ peerId, clientId: cid || randomId(8), player: cleanPlayer(m.player) });
  tr.send({ t: 'wait' }, peerId);
  if (!S.pending) nextPending();
}
function nextPending() {
  const head = S.pendingQ[0] || null;
  if (head !== S.pending) { S.pending = head; emit('approval', head); }
}

export function approve(ok) {
  const p = S.pending; if (!p || !S.isHost) return;
  S.pendingQ.shift(); S.pending = null; emit('approval', null);
  if (!ok) tr.send({ t: 'deny', reason: 'host' }, p.peerId);
  else {
    const slot = GUEST_SLOTS.find((k) => !S.st[k]);
    if (!slot || S.st.phase !== 'lobby') tr.send({ t: 'deny', reason: slot ? 'busy' : 'full' }, p.peerId);
    else {
      S.tokens[slot] = randomId(16);
      S.st[slot] = { id: p.clientId, ...p.player, ready: false, conn: 'ok', where: 'lobby' };
      S.peerOf[slot] = p.peerId; touch(slot);
      tr.send({ t: 'welcome', token: S.tokens[slot], hostId: S.clientId, slot }, p.peerId);
      tr.send({ t: 'chatAll', list: S.chat }, p.peerId);
      addSystemChat(S.st[slot].name + ' 님이 들어왔어요.');
      broadcastState();
    }
  }
  setTimeout(nextPending, 0);
}

export function kick(slot = 'guest') {
  if (!S.isHost || !GUEST_SLOTS.includes(slot) || !S.st[slot]) return;
  const pid = S.peerOf[slot]; if (pid) tr.send({ t: 'deny', reason: 'kicked' }, pid);
  guestGone(slot, 'kicked');
}

function guestGone(slot, why) {
  const g = S.st[slot]; if (!g) return;
  const ph = S.st.phase;
  if ((ph === 'countdown' || ph === 'playing') && S.st.inRound?.includes(slot) && !S.st.results[slot] && !S.st.forfeit[slot]) {
    recordFinal(slot, null, why === 'left' ? 'left' : 'timeout', true);
  }
  S.st[slot] = null; delete S.tokens[slot]; delete S.peerOf[slot]; delete S.lives[slot]; delete S.seen[slot];
  if (S.oppSlot !== slot) S.oppLive = S.lives[S.oppSlot] || null;
  addSystemChat(g.name + (why === 'kicked' ? ' 님을 내보냈어요.' : why === 'left' ? ' 님이 나갔어요.' : ' 님의 연결이 끊겼어요.'));
  if (S.st.phase === 'result' || S.st.phase === 'lobby') { S.st.phase = 'lobby'; S.st.host.ready = false; }
  hostConnSummary();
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
  // 모두 방장의 난이도 설정으로 같은 건반
  S.st.song = cleanSong(song ? { ...song, diffCfg: song.diffCfg || diffConfig() } : song); if (difficulty) S.st.difficulty = ['easy', 'normal', 'hard'].includes(difficulty) ? difficulty : 'normal';
  for (const k of S.guestSlots()) S.st[k].ready = false;     // 곡이 바뀌면 준비를 다시
  broadcastState();
}

export function canStart() {
  const st = S.st; if (!S.isHost || !st) return { ok: false, why: '' };
  if (st.phase !== 'lobby') return { ok: false, why: '아직 이전 판이 끝나지 않았어요.' };
  const gs = S.guestSlots();
  if (!gs.length) return { ok: false, why: '친구가 들어오면 시작할 수 있어요. (최대 4명)' };
  if (gs.some((k) => st[k].conn !== 'ok')) return { ok: false, why: '친구 연결이 불안정해요.' };
  if (!st.song) return { ok: false, why: '노래를 먼저 골라 주세요.' };
  if (gs.some((k) => st[k].where !== 'lobby')) return { ok: false, why: '친구가 아직 결과 화면에 있어요.' };
  if (gs.some((k) => !st[k].ready)) return { ok: false, why: gs.length > 1 ? '모든 친구가 준비하면 시작할 수 있어요.' : '친구가 준비하면 시작할 수 있어요.' };
  return { ok: true };
}
export function startBattle() {
  const c = canStart(); if (!c.ok) return c;
  const st = S.st;
  st.round++; st.phase = 'countdown'; st.startAt = Date.now() + START_DELAY_MS; st.results = {}; st.forfeit = {};
  st.inRound = SLOTS.filter((k) => st[k]);
  st.roundPlayers = {}; for (const k of st.inRound) { const p = st[k]; st.roundPlayers[k] = { name: p.name, character: p.character, equip: p.equip, adjust: p.adjust }; p.ready = false; }
  S.myFinal = null; S.oppLive = null; S.lives = {};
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
  const who = st.inRound?.length ? st.inRound : ['host', 'guest'];
  if (who.every(done)) { st.phase = 'result'; }
  if (!silent) broadcastState(); else { st.seq++; send({ t: 'state', st }); emit('state', st); persist(); }
  if (st.phase === 'result') snapshotResult();
}

export function rematch() {
  if (S.isHost) {
    if (S.st.phase === 'result') { S.st.phase = 'lobby'; S.st.host.ready = false; for (const k of S.guestSlots()) S.st[k].ready = false; broadcastState(); }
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
  Object.assign(S, { active: true, role: 'guest', slot: resume?.slot || null, code, me, hostId: resume?.hostId || null, clientId: resume?.clientId || randomId(8), token: resume?.token || null, playedRound: resume?.playedRound || 0, resultSeenRound: resume?.resultSeenRound || 0, rewarded: resume?.rewarded || {}, lastResult: resume?.lastResult || null, closedReason: null });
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
    S.otherPeer = peerId; S.token = m.token; S.hostId = m.hostId; if (GUEST_SLOTS.includes(m.slot)) S.slot = m.slot; else S.slot = 'guest'; touch();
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
    case 'live': if (S.st && m.round === S.st.round) {
      const from = SLOTS.includes(m.from) ? m.from : 'host'; if (from === S.mySlot) break;
      const l = sanitizeLive(m, from); S.lives[from] = l; if (from === S.oppSlot) S.oppLive = l; emit('live', l);
    } break;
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
function sanitizeLive(m, slot) {
  return { slot: slot || 'host', score: Math.round(num(m.score, 0, 1000000)), combo: Math.round(num(m.combo, 0, 99999)), maxCombo: Math.round(num(m.maxCombo, 0, 99999)), accuracy: num(m.accuracy, 0, 100), gauge: num(m.gauge, 0, 100), mood: MOODS.includes(m.mood) ? m.mood : 'basic', phase: str(m.phase, 16), finished: !!m.finished, at: Date.now() };
}
/** 점수 전송: 250ms throttle + 마지막 값 보장(trailing) */
export function sendLive(state, force) {
  if (!S.st) return;
  livePending = { t: 'live', from: S.mySlot, round: S.st.round, score: state.score, combo: state.combo, maxCombo: state.maxCombo, accuracy: state.accuracy, gauge: state.gauge, mood: state.mood, phase: state.phase, finished: !!state.finished };
  const now = Date.now(), wait = 250 - (now - liveLast);
  const flush = () => { liveTimer = null; liveLast = Date.now(); if (livePending) { send(livePending); S.liveSent = (S.liveSent || 0) + 1; livePending = null; } };
  if (force || wait <= 0) { clearTimeout(liveTimer); flush(); } else if (!liveTimer) liveTimer = setTimeout(flush, wait);
}
/** 내 판이 끝남(결과 또는 기권) */
export function finishMine(result, quit) {
  if (!S.st) return;
  const r = cleanResult(result && { ...result, dev: deviceKind() });
  S.myFinal = { round: S.st.round, r, quit: !!quit, raw: result };
  if (r) sendLive({ ...r, combo: 0, gauge: 0, mood: 'basic', phase: 'ended', finished: true }, true);
  if (S.isHost) recordFinal('host', r, quit ? 'quit' : null);
  else send({ t: 'final', round: S.st.round, r, quit: !!quit });
  persist();
}
function snapshotResult() {
  const st = S.st;
  if (S.lastResult && S.lastResult.round === st.round) return;
  const slots = st.inRound?.length ? [...st.inRound] : ['host', 'guest'];
  S.lastResult = { round: st.round, song: st.song, difficulty: st.difficulty, results: JSON.parse(JSON.stringify(st.results)), forfeit: { ...st.forfeit }, slots };
  for (const k of slots) S.lastResult[k] = st[k] || st.roundPlayers?.[k] || null;
  emit('result', S.lastResult);
  persist();
}
/** 게스트 쪽: 방장이 사라진 채로 내 판이 끝났을 때 결과를 스스로 확정 */
export function localResultWithoutHost() {
  const st = S.st; if (!st) return null;
  const slots = st.inRound?.length ? [...st.inRound] : ['host', 'guest'];
  const forfeit = {}; for (const k of slots) if (k !== S.mySlot && !st.results?.[k]) forfeit[k] = 'timeout';
  S.lastResult = { round: st.round, song: st.song, difficulty: st.difficulty, results: { ...(st.results || {}), [S.mySlot]: S.myFinal?.r || null }, forfeit, slots, hostLost: true };
  for (const k of slots) S.lastResult[k] = st[k] || st.roundPlayers?.[k] || null;
  persist(); return S.lastResult;
}
/** 순위용 값: 기권은 -1 */
function val(lr, k) { return lr.forfeit?.[k] ? -1 : weightedOf(lr, k); }
/** 대결 점수 = 원점수 × 건반·기기 배율(난이도는 모두 같음). 곡별 순위와 같은 기준 */
export function weightedOf(lr, k) {
  const r = lr.results?.[k]; if (!r) return 0;
  try { return Math.round((r.score || 0) * scoreFactor({ diff: lr.difficulty, keys: r.keys, dev: r.dev }, rankConfig().w)); } catch { return r.score || 0; }
}
/** 이번 판에 나온 자리들 */
export function resultSlots(lr) { return lr.slots?.length ? lr.slots : ['host', 'guest']; }
/** 등수(1부터, 같은 점수는 같은 등수) */
export function placement(lr, slot) { const v = val(lr, slot); return 1 + resultSlots(lr).filter((k) => val(lr, k) > v).length; }
/** 승패: 'win' | 'lose' | 'draw' (내 기준). 여럿이면 1등만 win, 공동 1등은 draw */
export function outcome(lr, mine = S.mySlot) {
  const others = resultSlots(lr).filter((k) => k !== mine);
  if (!others.length) return 'draw';
  const a = val(lr, mine), best = Math.max(...others.map((k) => val(lr, k)));
  return a > best ? 'win' : a < best ? 'lose' : 'draw';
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
    Object.assign(S, { active: true, role: 'host', code: s.code, clientId: s.clientId, token: s.token, tokens: s.tokens || {}, me: s.me, st: s.st, chat: s.chat || [], playedRound: s.playedRound || 0, resultSeenRound: s.resultSeenRound || 0, rewarded: s.rewarded || {}, lastResult: s.lastResult || null, synced: true });
    S.st.host.ready = false;
    for (const k of GUEST_SLOTS) { if (S.st[k] === undefined) S.st[k] = null; if (S.st[k]) { S.st[k].conn = 'unstable'; S.seen[k] = Date.now() - UNSTABLE_MS - 1; S.peerConn = 'unstable'; } }
    if (!S.tokens.guest && s.token && S.st.guest) S.tokens.guest = s.token;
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
