// [소유: 온라인 팀] 곡별 점수판 — 가입 없이 공개 Nostr relay 여러 곳에 점수를 올리고 모아 본다.
// - 기기마다 서명 열쇠(비밀 아님, 점수 주인 구분용)를 만들어 둠. 한 기기의 여러 아이디는 아이디 번호로 구분.
// - 사람(기기+아이디)마다 점수판별 '최고 점수' 1개만 (Nostr 교체형 이벤트 kind 30078, d 태그).
// - relay 는 오래된 기록을 지울 수 있으므로 관리자 기기가 scores.json 으로 GitHub 에 백업 → 모두 같이 읽음.
import { schnorr, utils as secpUtils } from '@noble/secp256k1';
import { storage } from '../core/storage.js';
import { PUBLIC_URL } from './code.js';

export const SCORE_RELAYS = ['wss://relay.damus.io', 'wss://nos.lol', 'wss://relay.primal.net', 'wss://nostr.mom', 'wss://relay.nostr.net'];
const KIND = 30078;
const TAG_ALL = 'kbrg5s';
const KEY_SK = 'score-sk';
const KEY_MINE = 'score-mine';
const KEY_SEEN = 'score-seen';   // 한 번이라도 받아 본 점수: 인터넷이 느려 일부만 받아도 사라져 보이지 않게
const KEY_OUT = 'score-out';     // 내 점수를 온라인에 올렸는지 { 점수판|아이디: { ts, ok } }

function relays() {
  try {
    const q = new URLSearchParams(location.search);
    if (q.get('relay')) return q.get('relay').split(',').map((s) => s.trim()).filter(Boolean);
  } catch {}
  return SCORE_RELAYS;
}
const toHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const fromHex = (h) => new Uint8Array(h.match(/../g).map((x) => parseInt(x, 16)));
function signer() {
  let sk = storage.get(KEY_SK, null);
  if (typeof sk !== 'string' || !/^[0-9a-f]{64}$/.test(sk)) { sk = toHex(secpUtils.randomSecretKey()); storage.set(KEY_SK, sk); }
  const skb = fromHex(sk);
  return { skb, pubkey: toHex(schnorr.getPublicKey(skb)) };
}
async function sha256(str) { return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str))); }
async function signEvent(ev, s) {
  const id = await sha256(JSON.stringify([0, ev.pubkey, ev.created_at, ev.kind, ev.tags, ev.content]));
  return { ...ev, id: toHex(id), sig: toHex(await schnorr.signAsync(id, s.skb)) };
}
async function verifyEvent(ev) {
  try {
    const id = toHex(await sha256(JSON.stringify([0, ev.pubkey, ev.created_at, ev.kind, ev.tags, ev.content])));
    if (id !== ev.id) return false;
    return await schnorr.verifyAsync(fromHex(ev.sig), fromHex(ev.id), fromHex(ev.pubkey));
  } catch { return false; }
}

/** 점수판 이름: 곡 + 난이도 + 건반 수 (+ 어려움 방식). 원곡과 유튜브 곡만 */
export function boardKey(r) {
  const m = /^(original:[^:]+|youtube:[A-Za-z0-9_-]{11}):(easy|normal|hard):(5|7)k$/.exec(r?.songKey || '');
  if (!m) return null;
  // 3판(v3): 보통·어려움은 관리자의 자세한 난이도 설정별로 따로(설정이 같으면 같은 점수판)
  const sig = m[2] !== 'easy' ? `:c${String(r.chartSig || '0').replace(/[^a-z0-9]/g, '').slice(0, 8) || '0'}` : '';
  return `${m[1]}:${m[2]}:${m[3]}k${sig}:v3`;
}

// relay 하나에 연결해서 보내기/받기 (짧게 쓰고 닫음)
function talk(url, msgs, { onEvent, timeoutMs = 4000, waitOk = 0 } = {}) {
  return new Promise((resolve) => {
    let ws; let done = false; let oks = 0; let good = 0; const subs = new Set();
    const end = () => { if (done) return; done = true; try { ws.close(); } catch {} resolve(good); };
    const timer = setTimeout(end, timeoutMs);
    try { ws = new WebSocket(url); } catch { clearTimeout(timer); resolve(0); return; }
    ws.onopen = () => { for (const m of msgs) { if (m[0] === 'REQ') subs.add(m[1]); ws.send(JSON.stringify(m)); } };
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m[0] === 'EVENT' && subs.has(m[1])) onEvent?.(m[2]);
      else if (m[0] === 'EOSE') { subs.delete(m[1]); if (!subs.size && !waitOk) { clearTimeout(timer); end(); } }
      else if (m[0] === 'OK') { oks++; if (m[2] === true || /duplicate|replaced|newer/i.test(String(m[3] || ''))) good++; if (waitOk && oks >= waitOk && !subs.size) { clearTimeout(timer); end(); } }
    };
    ws.onerror = () => { clearTimeout(timer); end(); };
    ws.onclose = () => { clearTimeout(timer); end(); };
  });
}

const DEVICES = ['pc', 'tablet', 'phone'];
/** 지금 기기 종류: 손가락 화면이면 짧은 변이 600px 미만은 휴대폰, 아니면 태블릿. 마우스면 PC */
export function deviceKind() {
  try {
    if (!matchMedia('(pointer: coarse)').matches) return 'pc';
    return Math.min(screen.width, screen.height) < 600 ? 'phone' : 'tablet';
  } catch { return 'pc'; }
}
export const DEVICE_LABEL = { pc: 'PC', tablet: '태블릿', phone: '휴대폰', unknown: '기기 모름' };

function entryFromEvent(ev) {
  try {
    const c = JSON.parse(ev.content);
    if (!c || typeof c.board !== 'string' || !(c.score >= 0 && c.score <= 1000000)) return null;
    return {
      id: `${ev.pubkey}:${String(c.pid || '').slice(0, 40)}`, board: c.board.slice(0, 120),
      name: String(c.name || '?').slice(0, 20), char: String(c.char || '').slice(0, 20),
      score: Math.round(c.score), rank: /^[SABCD]$/.test(c.rank) ? c.rank : 'D', acc: +c.acc || 0, combo: +c.combo || 0,
      title: String(c.title || '').slice(0, 80), at: (+ev.created_at || 0) * 1000,
      ...(DEVICES.includes(c.dev) ? { dev: c.dev } : {}), ...(c.speed >= 1 && c.speed <= 4 ? { speed: +c.speed } : {}),
    };
  } catch { return null; }
}

/** 점수판 이름에서 곡·난이도·건반 수 꺼내기 (옛 점수판 이름도) */
export function parseBoard(board) {
  const m = /^(original:[^:]+|youtube:[A-Za-z0-9_-]{11}):(easy|normal|hard):(5|7)k/.exec(board || '');
  return m ? { song: m[1], diff: m[2], keys: +m[3] } : null;
}
/** 점수 배율 = 난이도 × 건반 수 × 기기 가중치 */
export function scoreFactor({ diff, keys, dev }, w) { return (w[diff] ?? 1) * (w['k' + keys] ?? 1) * (w[dev || 'unknown'] ?? 1); }
/** 환산 점수 = 점수 × 배율 */
export function weightedScore(e, w) {
  const b = parseBoard(e.board); if (!b) return e.score;
  return Math.round(e.score * scoreFactor({ ...b, dev: e.dev }, w));
}
/** 모든 곡의 통합 순위. rank = { w, mode }. 돌려줌: [{ song, title, lastAt, rows:[{ ...entry, diff, keys, wscore, others? }] }] */
export async function loadSongRankings(rank, opts) { return rankSongs((await loadTops(opts)).all, rank); }
/** 곡 하나의 통합 순위(환산 점수 높은 순) */
export async function loadSongRows(song, rank) { return (await loadSongRankings(rank)).find((s) => s.song === song)?.rows || []; }
/** 이 기기에 남아 있는 점수로 바로 만든 순위(인터넷을 기다리지 않음) */
export function cachedSongRankings(rank) { return rankSongs(localScores().all, rank); }
function rankSongs(all, rank) {
  const bySong = new Map();
  for (const e of all) {
    const b = parseBoard(e.board); if (!b) continue;
    const x = { ...e, diff: b.diff, keys: b.keys, wscore: weightedScore(e, rank.w) };
    if (!bySong.has(b.song)) bySong.set(b.song, []);
    bySong.get(b.song).push(x);
  }
  const out = [];
  for (const [song, list] of bySong) {
    list.sort((a, b) => b.wscore - a.wscore || b.score - a.score || a.at - b.at);
    let rows = list;
    if (rank.mode !== 'all') {
      const seen = new Map();
      rows = [];
      for (const e of list) { const o = seen.get(e.id); if (o) o.others.push(e); else { const r = { ...e, others: [] }; seen.set(e.id, r); rows.push(r); } }
    }
    const latest = list.reduce((a, b) => (b.at > a.at ? b : a));
    out.push({ song, title: latest.title || song, lastAt: latest.at, rows });
  }
  return out.sort((a, b) => b.lastAt - a.lastAt);
}

// 같은 사람·같은 점수판은 최고 점수 하나만
function bestOf(list) {
  const m = new Map();
  for (const e of list) {
    if (!e) continue;
    const k = e.board + '|' + e.id; const o = m.get(k);
    if (!o || e.score > o.score || (e.score === o.score && e.at < o.at)) m.set(k, e);
  }
  return [...m.values()];
}

// 이 기기에 남아 있는 점수(전에 받은 것 + 내 것)
function localScores() {
  const seen = storage.get(KEY_SEEN, null) || {};
  const hidden = Array.isArray(seen.hidden) ? seen.hidden : []; const hid = new Set(hidden);
  const all = bestOf([...(Array.isArray(seen.entries) ? seen.entries : []), ...Object.values(storage.get(KEY_MINE, {}) || {})]).filter((e) => !hid.has(e.board + '|' + e.id));
  return { all, hidden };
}
function remember(list, hidden) {
  const entries = [...list].sort((a, b) => b.at - a.at).slice(0, 2000);
  storage.set(KEY_SEEN, { entries, hidden });
}
// 새로 받은 것 + 백업 + 전에 받은 것 + 내 것. 숨긴 기록은 뺌
function mergeScores(relay, bk) {
  const loc = localScores();
  const hidden = bk.ok ? bk.hidden : [...new Set([...bk.hidden, ...loc.hidden])];
  const hid = new Set(hidden);
  const all = bestOf([...relay, ...bk.entries, ...loc.all]).filter((e) => !hid.has(e.board + '|' + e.id));
  remember(all, hidden);
  return all;
}

let backupCache = null; let backupAt = 0;
/** GitHub 에 백업된 점수(scores.json) — 모두가 읽음 */
export async function loadBackup() {
  if (backupCache && Date.now() - backupAt < 60000) return backupCache;
  const urls = []; if (PUBLIC_URL) urls.push(PUBLIC_URL.replace(/\/?$/, '/') + 'scores.json'); urls.push('./scores.json');
  for (const u of urls) {
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 2500);
      const r = await fetch(u, { cache: 'no-cache', signal: ctl.signal }); clearTimeout(t);
      if (!r.ok) continue;
      const j = await r.json();
      backupCache = { entries: Array.isArray(j.entries) ? j.entries : [], hidden: Array.isArray(j.hidden) ? j.hidden : [], ok: true };
      backupAt = Date.now();
      return backupCache;
    } catch {}
  }
  return { entries: [], hidden: [], ok: false }; // 못 받음: 기억해 두지 않고 다음에 다시 시도
}

/** relay 들에서 점수 모으기. board 를 주면 그 점수판만, 없으면 전부 */
export async function fetchRelayScores(board = null, timeoutMs = 3500) {
  const filter = { kinds: [KIND], '#t': [board ? `${TAG_ALL}-${board}` : TAG_ALL], limit: board ? 500 : 3000 };
  const evs = new Map();
  await Promise.all(relays().map((url) => talk(url, [['REQ', 'k' + Math.random().toString(36).slice(2, 8), filter]], { timeoutMs, onEvent: (ev) => { if (ev?.id && !evs.has(ev.id)) evs.set(ev.id, ev); } })));
  const out = [];
  for (const ev of evs.values()) if (ev.kind === KIND && await verifyEvent(ev)) out.push(entryFromEvent(ev));
  return bestOf(out);
}

/** 점수판 하나: relay + 백업 + 내 기기 기록을 합쳐 높은 순 */
export async function loadBoard(board) {
  const [relay, bk] = await Promise.all([fetchRelayScores(board).catch(() => []), loadBackup()]);
  return mergeScores(relay, bk).filter((e) => e.board === board)
    .sort((a, b) => b.score - a.score || a.at - b.at);
}

/** 모든 점수판의 1위 (곡 목록 표시용) */
let topCache = null; let topAt = 0;
export async function loadTops({ force = false } = {}) {
  if (!force && topCache && Date.now() - topAt < 60000) return topCache;
  const [relay, bk] = await Promise.all([fetchRelayScores(null).catch(() => []), loadBackup()]);
  const all = mergeScores(relay, bk);
  const tops = new Map();
  for (const e of all) { const o = tops.get(e.board); if (!o || e.score > o.score) tops.set(e.board, e); }
  topCache = { tops, all }; topAt = relay.length ? Date.now() : Date.now() - 55000; // 못 받았으면 5초 뒤 다시 시도
  resendPending().catch(() => {});
  return topCache;
}

/** 클리어한 결과를 점수판에 올림(내 최고 기록일 때만). 돌려줌: { board, entry, improved } */
export async function submitScore(result, profile) {
  const board = boardKey(result);
  if (!board || !result?.cleared || !profile?.id) return { board, improved: false };
  const s = signer();
  const myId = `${s.pubkey}:${profile.id}`;
  const mine = storage.get(KEY_MINE, {}) || {};
  const k = board + '|' + profile.id;
  const prev = mine[k];
  const entry = { id: myId, board, name: profile.name || '?', char: profile.character || '', score: Math.round(result.score), rank: result.rank, acc: result.accuracy, combo: result.maxCombo, title: result.title || '', at: Date.now(), dev: deviceKind(), ...(result.speed ? { speed: +result.speed } : {}) };
  // 이름이 바뀌었으면 같은 점수라도 다시 올림
  if (prev && prev.score >= entry.score && prev.name === entry.name) return { board, entry: prev, improved: false };
  const best = prev && prev.score > entry.score ? { ...prev, name: entry.name, char: entry.char } : entry;
  mine[k] = best; storage.set(KEY_MINE, mine);
  topCache = null;
  await publish(s, best, profile.id, Math.floor(Date.now() / 1000));
  return { board, entry: best, improved: best === entry };
}

// 점수 하나를 올리고, 몇 곳이 받았는지 적어 둠(2곳 이상이면 올라간 것으로 봄)
async function publish(s, best, pid, ts) {
  const k = best.board + '|' + pid;
  const mark = (ok) => { const out = storage.get(KEY_OUT, {}) || {}; if (ok && out[k]?.ts > ts) return; out[k] = { ts, ok }; storage.set(KEY_OUT, out); };
  mark(false);
  const ev = await signEvent({
    kind: KIND, pubkey: s.pubkey, created_at: ts,
    tags: [['d', `${TAG_ALL}:${best.board}:${pid}`], ['t', TAG_ALL], ['t', `${TAG_ALL}-${best.board}`]],
    content: JSON.stringify({ v: 1, board: best.board, pid, name: best.name, char: best.char, score: best.score, rank: best.rank, acc: best.acc, combo: best.combo, title: best.title, ...(best.dev ? { dev: best.dev } : {}), ...(best.speed ? { speed: best.speed } : {}) }),
  }, s);
  const got = await Promise.all(relays().map((url) => talk(url, [['EVENT', ev]], { waitOk: 1, timeoutMs: 5000 })));
  const n = got.filter((g) => g > 0).length;
  if (n >= Math.min(2, relays().length)) mark(true);
  return n;
}

/** 인터넷이 끊기거나 화면을 일찍 나가서 못 올라간 내 점수를 다시 올림(게임을 켤 때마다 한 번) */
let resent = false;
export async function resendPending({ again = false } = {}) {
  if (resent && !again) return 0; resent = true;
  const mine = storage.get(KEY_MINE, {}) || {}; const out = storage.get(KEY_OUT, {}) || {};
  const s = signer(); let sent = 0;
  for (const [k, e] of Object.entries(mine)) {
    if (out[k]?.ok || !e?.board || !String(e.id).startsWith(s.pubkey + ':')) continue;
    // 처음 기록한 시각 그대로 올려서 날짜가 바뀌거나 더 새 기록을 덮지 않게 함
    if (await publish(s, e, e.id.slice(s.pubkey.length + 1), out[k]?.ts || Math.floor((e.at || Date.now()) / 1000))) sent++;
    if (sent >= 40) break;
  }
  return sent;
}

/** 이 기기 사람의 점수판 아이디(내 기록 강조용) */
export function myEntryId(profile) { return profile?.id ? `${signer().pubkey}:${profile.id}` : ''; }

/** 관리자 백업용: 모든 점수 + 숨김 목록 */
export async function snapshotForBackup(extraHidden = []) {
  const [relay, bk] = await Promise.all([fetchRelayScores(null, 5000).catch(() => []), loadBackup()]);
  const mine = Object.values(storage.get(KEY_MINE, {}) || {});
  const hidden = [...new Set([...(bk.hidden || []), ...extraHidden])];
  const entries = bestOf([...bk.entries, ...relay, ...mine]).sort((a, b) => a.board.localeCompare(b.board) || b.score - a.score);
  return { updatedAt: Date.now(), entries, hidden };
}
export function clearBackupCache() { backupCache = null; topCache = null; }

/** 다른 Nostr 기능(분석 신청)이 같이 쓰는 도구: 같은 기기 열쇠·relay */
export const nostrKit = { KIND, relays, signer, signEvent, verifyEvent, talk };
