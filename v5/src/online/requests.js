// [소유: 온라인 팀] 유튜브 분석 신청 — 휴대폰은 링크만 보내고, 집 PC(관리자·실행기)가 C 방식으로 분석해 공유 목록에 올림.
// - 통로: 점수판과 같은 공개 Nostr relay. 기기 열쇠(점수판과 같은 것)로 서명 → 기기를 알아봄(로그인 없음).
// - 처음 보는 기기의 신청은 관리자가 PC에서 한 번 허락해야 분석함. 허락한 기기는 그다음부터 자동.
// - PC 는 진행 상황(대기·분석 중·완료·실패·거절)을 자기 열쇠로 올리고, 그 열쇠는 yt-library.json 의 reqKey 로 공유.
import { storage } from '../core/storage.js';
import { bus } from '../core/bus.js';
import { nostrKit as K } from './scores.js';
import { PUBLIC_URL } from './code.js';

const TAG_REQ = 'kbrg5q';
const TAG_ST = 'kbrg5qs';
const KEY_MINE = 'req-mine';        // 이 기기가 보낸 신청 { videoId: { title, lengthSec, at } }
const KEY_DEV = 'req-devices';      // (PC) 기기 { pubkey: { state: 'allow'|'deny'|'wait', name, dev, at } }
const KEY_DONE = 'req-done';        // (PC) 처리한 신청 이벤트 id → 시각
const KEY_SERVE = 'req-serve';      // (PC) 신청 받기 켜짐(기본 켜짐)
const DAY = 86400;

export const STATE_LABEL = { sent: '보냄 · 집 PC가 켜지면 분석해요', wait: '관리자 허락을 기다리는 중', queued: '분석 순서를 기다리는 중', analyzing: '분석 중…', done: '완료!', failed: '분석하지 못했어요', denied: '관리자가 거절했어요' };

// ───────── 공통
async function publishEv(tags, content) {
  const s = K.signer();
  const ev = await K.signEvent({ kind: K.KIND, pubkey: s.pubkey, created_at: Math.floor(Date.now() / 1000), tags, content: JSON.stringify(content) }, s);
  const got = await Promise.all(K.relays().map((url) => K.talk(url, [['EVENT', ev]], { waitOk: 1, timeoutMs: 5000 })));
  return got.filter((g) => g > 0).length;
}
async function fetchEvs(filter, timeoutMs = 3500) {
  const evs = new Map();
  await Promise.all(K.relays().map((url) => K.talk(url, [['REQ', 'q' + Math.random().toString(36).slice(2, 8), filter]], { timeoutMs, onEvent: (ev) => { if (ev?.id && !evs.has(ev.id)) evs.set(ev.id, ev); } })));
  const out = [];
  for (const ev of evs.values()) if (ev.kind === K.KIND && await K.verifyEvent(ev)) { try { out.push({ ev, c: JSON.parse(ev.content) }); } catch {} }
  return out;
}
const okId = (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{11}$/.test(v);
export function myPubkey() { return K.signer().pubkey; }
export function _resetForTest() { reqKeyCache = null; server?.stop(); }

// ───────── 휴대폰(신청하는 쪽)
export function myRequests() {
  const m = storage.get(KEY_MINE, {}) || {};
  return Object.entries(m).map(([videoId, v]) => ({ videoId, ...v })).sort((a, b) => b.at - a.at);
}
export function forgetRequest(videoId) { const m = storage.get(KEY_MINE, {}) || {}; delete m[videoId]; storage.set(KEY_MINE, m); }

/** 분석 신청 보내기. 돌려줌: 받은 relay 수(0 이면 실패) */
export async function sendRequest({ videoId, title, lengthSec, name, dev }) {
  if (!okId(videoId)) throw new Error('유튜브 링크가 이상해요.');
  const n = await publishEv([['d', `${TAG_REQ}:${videoId}`], ['t', TAG_REQ]], { v: 1, videoId, title: String(title || '').slice(0, 80), lengthSec: Math.round(+lengthSec || 0), name: String(name || '').slice(0, 20), dev: String(dev || '').slice(0, 10) });
  if (n > 0) { const m = storage.get(KEY_MINE, {}) || {}; m[videoId] = { title: String(title || '유튜브 노래').slice(0, 80), lengthSec: Math.round(+lengthSec || 0), at: Date.now() }; storage.set(KEY_MINE, m); }
  return n;
}

let reqKeyCache = null;
async function servingKey() {
  if (reqKeyCache) return reqKeyCache;
  const urls = []; if (PUBLIC_URL) urls.push(PUBLIC_URL.replace(/\/?$/, '/') + 'yt-library.json'); urls.push('./yt-library.json');
  for (const u of urls) {
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 2500);
      const r = await fetch(u, { cache: 'no-cache', signal: ctl.signal }); clearTimeout(t);
      if (!r.ok) continue;
      const j = await r.json();
      if (/^[0-9a-f]{64}$/.test(j?.reqKey || '')) return (reqKeyCache = j.reqKey);
    } catch {}
  }
  return '';
}
/** 내 신청들의 진행 상황 { videoId: { state, msg, at } } (집 PC 가 올린 것만 믿음) */
export async function loadMyStatus() {
  const mine = myRequests(); if (!mine.length) return {};
  const key = await servingKey(); if (!key) return {};
  const me = myPubkey(); const ids = new Set(mine.map((r) => r.videoId)); const out = {};
  for (const { ev, c } of await fetchEvs({ kinds: [K.KIND], authors: [key], '#t': [TAG_ST], since: Math.floor(Date.now() / 1000) - 30 * DAY, limit: 500 })) {
    if (ev.pubkey !== key || !ids.has(c?.videoId) || (c.to && c.to !== me)) continue;
    const at = ev.created_at * 1000; const mineAt = mine.find((r) => r.videoId === c.videoId).at;
    if (at < mineAt - 60000) continue; // 예전 신청에 대한 소식
    if (!out[c.videoId] || out[c.videoId].at < at) out[c.videoId] = { state: c.state, msg: String(c.msg || '').slice(0, 120), at };
  }
  return out;
}

// ───────── 집 PC(받는 쪽, 관리자 + 실행기)
export function serveEnabled() { return storage.get(KEY_SERVE, true) !== false; }
export function setServeEnabled(on) { storage.set(KEY_SERVE, !!on); bus.emit('req:changed'); if (on) server?.kick(); }
export function devices() { return storage.get(KEY_DEV, {}) || {}; }
export function setDevice(pubkey, state) {
  const d = devices(); if (!d[pubkey]) return;
  d[pubkey] = { ...d[pubkey], state, at: Date.now() }; storage.set(KEY_DEV, d);
  bus.emit('req:changed'); server?.kick();
}
export function forgetDevice(pubkey) { const d = devices(); delete d[pubkey]; storage.set(KEY_DEV, d); bus.emit('req:changed'); }
/** 최근 신청(관리자 화면용) */
export function recentJobs() { return server ? [...server.jobs.values()].sort((a, b) => b.at - a.at).slice(0, 20) : []; }
export function serverRunning() { return !!server; }

let server = null;
/**
 * deps: { analyze(videoId, {signal}) → 결과, save(song) → 저장, has(videoId) → 이미 목록에 있나, busy() → 지금 게임 중인가,
 *         onNewDevice(info), announce(pubkey) → reqKey 공유 }
 */
export function startRequestServer(deps) {
  if (server) return server;
  const done = () => storage.get(KEY_DONE, {}) || {};
  const markDone = (id) => { const d = done(); d[id] = Date.now(); const keep = Object.entries(d).sort((a, b) => b[1] - a[1]).slice(0, 400); storage.set(KEY_DONE, Object.fromEntries(keep)); };
  const S = { jobs: new Map(), queue: [], working: false, timer: 0, stopped: false, kick: () => {}, stop: () => {} };
  const status = (job, state, msg = '') => {
    job.state = state; job.msg = msg; bus.emit('req:changed');
    publishEv([['d', `${TAG_ST}:${job.videoId}:${job.pubkey.slice(0, 16)}`], ['t', TAG_ST]], { v: 1, videoId: job.videoId, to: job.pubkey, state, msg }).catch(() => {});
  };

  async function poll() {
    if (S.stopped || !serveEnabled()) return;
    const list = await fetchEvs({ kinds: [K.KIND], '#t': [TAG_REQ], since: Math.floor(Date.now() / 1000) - 14 * DAY, limit: 500 }).catch(() => []);
    const dv = devices(); const fin = done(); let changed = false;
    for (const { ev, c } of list) {
      if (!okId(c?.videoId) || fin[ev.id] || S.jobs.has(ev.id)) continue;
      const job = { id: ev.id, pubkey: ev.pubkey, videoId: c.videoId, title: String(c.title || '유튜브 노래').slice(0, 80), lengthSec: +c.lengthSec || 0, name: String(c.name || '?').slice(0, 20), dev: String(c.dev || ''), at: ev.created_at * 1000, state: '', msg: '' };
      S.jobs.set(ev.id, job); changed = true;
      if (await deps.has(job.videoId)) { markDone(job.id); status(job, 'done', '이미 분석된 곡이에요.'); continue; }
      const d = dv[job.pubkey];
      if (!d) {
        dv[job.pubkey] = { state: 'wait', name: job.name, dev: job.dev, at: Date.now() }; storage.set(KEY_DEV, dv);
        status(job, 'wait'); deps.onNewDevice?.(job);
      } else if (d.state === 'deny') { markDone(job.id); status(job, 'denied'); }
      else if (d.state === 'allow') { S.queue.push(job); status(job, 'queued'); }
      else status(job, 'wait');
    }
    if (changed) bus.emit('req:changed');
  }
  // 허락·거절이 바뀌면 기다리던 신청을 다시 봄
  function recheck() {
    const dv = devices();
    for (const job of S.jobs.values()) {
      if (job.state !== 'wait') continue;
      const st = dv[job.pubkey]?.state;
      if (st === 'allow') { S.queue.push(job); status(job, 'queued'); }
      else if (st === 'deny') { markDone(job.id); status(job, 'denied'); }
    }
  }
  async function work() {
    if (S.working || S.stopped) return;
    S.working = true;
    try {
      while (S.queue.length && !S.stopped && serveEnabled()) {
        if (deps.busy?.()) { await new Promise((r) => setTimeout(r, 15000)); continue; } // 게임하는 동안은 기다림
        const job = S.queue.shift();
        if (await deps.has(job.videoId)) { markDone(job.id); status(job, 'done', '이미 분석된 곡이에요.'); continue; }
        status(job, 'analyzing');
        try {
          const r = await deps.analyze(job.videoId, {});
          await deps.save({ videoId: job.videoId, title: job.title, bpm: r.bpm, firstBeat: +r.firstBeat || 0, lengthSec: job.lengthSec || r.lengthSec || 0, method: 'auto', env: r.env || null });
          markDone(job.id); status(job, 'done', `빠르기 ${Math.round(r.bpm)}`);
        } catch (e) {
          markDone(job.id); status(job, 'failed', String(e?.message || '').slice(0, 100));
        }
      }
    } finally { S.working = false; }
  }
  const tick = async () => { try { await poll(); recheck(); await work(); } catch (e) { console.warn('[req]', e); } };
  S.kick = () => { tick(); };
  S.stop = () => { S.stopped = true; clearInterval(S.timer); server = null; };
  S.timer = setInterval(tick, 45000);
  server = S;
  deps.announce?.(myPubkey());
  tick();
  return S;
}
