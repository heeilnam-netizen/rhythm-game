// [소유: 엔진 팀] 유튜브 분석 곡 + 압축 멜로디/건반 데이터 영구 보관소.
// 3중 저장/조회:
//  1) 브라우저 IndexedDB ('sb5-yt-library') — 캐시 유지 시 즉시 사용
//  2) 로컬 런처 API (/__yt_library) — PC 디스크 yt-library.json 영구 저장(캐시 삭제 무관)
//  3) 정적 파일 (./yt-library.json) — GitHub Pages 배포 시 읽기 전용 공유 목록
import { packEnv, unpackEnv } from './analyze.js';
import { storage } from '../core/storage.js';
import { applyChartConfig, setLocalChartConfig, cleanDiffAll, cleanRank } from './chartconfig.js';
import { cleanPrices } from '../char/catalog.js';
import { PUBLIC_URL } from '../online/code.js';

const DB_NAME = 'sb5-yt-library';
const STORE = 'songs';
const GH_AUTH_KEY = 'gh-auth';
const DEFAULT_GH_REPO = 'heeilnam-netizen/rhythm-game';
// 관리자(업로드 가능) GitHub 계정. 이 계정으로 로그인한 기기에서만 GitHub 업로드를 해요.
// 다른 사람은 접속·플레이·점수·아이디 기록(각자 기기에 저장)은 모두 그대로 할 수 있어요.
export const ADMIN_LOGINS = ['heeilnam-netizen'];
const LAUNCHER_HDR = { 'X-KBRG': '1' };
const REQ_KEY_KEY = 'req-serve-key'; // 분석 신청을 받는 PC 의 열쇠(공개) — 휴대폰이 진행 상황을 믿을 수 있게 목록에 같이 올림
let staticCache = null;

function localApiBase() {
  if (typeof location === 'undefined') return 'http://localhost:8765';
  if (/^(localhost|127\.0\.0\.1)$/i.test(location.hostname)) return '';
  return 'http://localhost:8765';
}

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { resolve(null); return; }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'videoId' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGetAll() {
  try {
    const db = await openDb();
    if (!db) return [];
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    });
  } catch { return []; }
}

async function idbPut(entry) {
  try {
    const db = await openDb();
    if (!db) return false;
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(entry);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch { return false; }
}

async function idbDelete(videoId) {
  try {
    const db = await openDb();
    if (!db) return false;
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(videoId);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch { return false; }
}

async function fetchJsonSafe(url, opts = {}, timeoutMs = 2500) {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs);
    const res = await fetch(url, { ...opts, signal: ctl.signal });
    clearTimeout(t);
    if (!res.ok) return null;
    return await res.json();
  } catch { return null; }
}

// 첫 박이 0 보다 조금 앞이라 0 으로 잘려 저장된 곡(2026-12-20 원본 소리로 다시 잰 값). t0 = 저장된 소리 세기의 시간 보정
const FIRST_BEAT_FIX = { '-e7Cv-G4UmQ': { firstBeat: 0.37 }, Kjw8Mggqyoc: { firstBeat: 0.349, t0: -0.045 } };
// 빠르기를 3분의 2로 잘못 잡아 저장된 곡(예전 버전으로 만든 것). 저장된 값이 이것과 똑같을 때만 바꾸므로, 새 버전에서 직접 고른 값은 건드리지 않음
const BPM_FIX = { '1cKc1rkZwf8': { was: { bpm: 85.3, firstBeat: 0.776 }, bpm: 128, firstBeat: 0.771 } };
function fixFirstBeat(raw, bpm) {
  const bf = Object.hasOwn(BPM_FIX, raw.videoId) ? BPM_FIX[raw.videoId] : null;
  if (bf && bpm === bf.was.bpm && Number(raw.firstBeat) === bf.was.firstBeat) { bpm = bf.bpm; raw = { ...raw, firstBeat: bf.firstBeat }; }
  let firstBeat = Number(raw.firstBeat) || 0; let packedEnv = raw.packedEnv || (raw.env ? packEnv(raw.env) : null);
  const fix = firstBeat === 0 && Object.hasOwn(FIRST_BEAT_FIX, raw.videoId) ? FIRST_BEAT_FIX[raw.videoId] : null;
  if (fix) { firstBeat = fix.firstBeat; if (fix.t0 && packedEnv && typeof packedEnv === 'object') packedEnv = { ...packedEnv, t0: (+packedEnv.t0 || 0) + fix.t0 }; }
  while (firstBeat < 0) firstBeat += 60 / bpm; // 음수를 0 으로 자르면 노트 전체가 밀림
  return { bpm: Math.round(bpm * 100) / 100, firstBeat: Math.round(firstBeat * 1000) / 1000, packedEnv };
}

function normalizeEntry(raw) {
  if (!raw || !raw.videoId || !/^[A-Za-z0-9_-]{11}$/.test(raw.videoId)) return null;
  const bpm = Number(raw.bpm);
  if (!(bpm >= 40 && bpm <= 300)) return null;
  return {
    videoId: raw.videoId,
    title: String(raw.title || '유튜브 노래').slice(0, 60),
    bpm: Math.round(bpm * 100) / 100,
    ...fixFirstBeat(raw, bpm),
    lengthSec: Math.max(0, Number(raw.lengthSec) || 0),
    method: raw.method || 'auto',
    updatedAt: Number(raw.updatedAt) || 0,
  };
}

function mergeLists(...lists) {
  const byId = new Map();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      const e = normalizeEntry(raw);
      if (!e) continue;
      const prev = byId.get(e.videoId);
      if (!prev) { byId.set(e.videoId, e); continue; }
      const pickNew = (!prev.packedEnv && e.packedEnv) || (!!e.packedEnv === !!prev.packedEnv && e.updatedAt >= prev.updatedAt);
      if (pickNew) byId.set(e.videoId, e);
    }
  }
  return [...byId.values()].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

// ── 지운 곡 표시(tombstone): { videoId: 지운 시각 }. 그 시각보다 오래된 사본은 어디서 와도 숨김.
//    다시 분석해서 추가하면(updatedAt 이 더 새것) 다시 보임.
const TOMB_KEY = 'yt-deleted';
const REMOTE_TOMB_KEY = 'yt-deleted-remote';   // 관리자가 모두의 목록에서 지운 곡
const HIDE_KEY = 'yt-hidden';                  // 관리자 아닌 사람이 이 기기에서만 숨긴 곡
function hiddenMap() { const t = storage.get(HIDE_KEY, {}); return t && typeof t === 'object' ? t : {}; }
function remoteTombs() { const t = storage.get(REMOTE_TOMB_KEY, {}); return t && typeof t === 'object' ? t : {}; }
/** 이 기기에서만 숨긴 곡 id 목록 (예전 방식으로 숨긴 것 포함: 관리자 삭제 기록에 없는 것) */
export function hiddenSongIds() {
  const rt = remoteTombs(); const ids = new Set(Object.keys(hiddenMap()));
  if (!isAdmin()) for (const id of Object.keys(localTombs())) if (!rt[id]) ids.add(id);
  return [...ids];
}
/** 숨긴 곡 다시 보이기(관리자가 지운 곡은 그대로 지워진 채) */
export function restoreHiddenSongs() {
  storage.set(HIDE_KEY, {});
  if (!isAdmin()) storage.set(TOMB_KEY, { ...remoteTombs() });
  staticCache = null;
}
function localTombs() { const t = storage.get(TOMB_KEY, {}); return t && typeof t === 'object' ? t : {}; }
function mergeTombs(...maps) {
  const out = {};
  for (const m of maps) if (m && typeof m === 'object') for (const [k, v] of Object.entries(m)) if (/^[A-Za-z0-9_-]{11}$/.test(k) && +v > (out[k] || 0)) out[k] = +v;
  return out;
}
function dropDeleted(list, tombs) { return list.filter((e) => !(tombs[e.videoId] >= (e.updatedAt || 0))); }
function onlineLibUrl() {
  // PC 실행기(localhost)에서도 온라인에 올라간 최신 목록을 같이 읽음
  if (typeof location === 'undefined' || !/^(localhost|127\.0\.0\.1)$/i.test(location.hostname)) return null;
  return (PUBLIC_URL || '').replace(/\/?$/, '/') + 'yt-library.json';
}

export async function loadYtLibrary() {
  const isHttp = typeof location !== 'undefined' && /^https?:$/.test(location.protocol);
  const auth = isAdmin() ? getGhAuth() : null;
  const onUrl = isHttp && PUBLIC_URL ? onlineLibUrl() : null;
  const [idbList, localData, staticData, ghData, onlineData] = await Promise.all([
    idbGetAll(),
    isHttp ? fetchJsonSafe(`${localApiBase()}/__yt_library`) : Promise.resolve(null),
    isHttp && !staticCache ? fetchJsonSafe('./yt-library.json', {}, 2000).then((d) => { staticCache = d || { songs: [] }; return staticCache; }) : Promise.resolve(staticCache),
    auth?.token && auth?.repo ? fetchGhLibrary(auth).catch(() => null) : Promise.resolve(null),
    onUrl ? fetchJsonSafe(onUrl, { cache: 'no-cache' }, 2500) : Promise.resolve(null),
  ]);
  const localSongs = Array.isArray(localData) ? localData : (localData?.songs || []);
  const staticSongs = Array.isArray(staticData) ? staticData : (staticData?.songs || []);
  const ghSongs = ghData?.songs || [];
  if (ghData?.config) applyChartConfig(ghData.config);
  if (staticData?.config) applyChartConfig(staticData.config);
  const rt = mergeTombs(remoteTombs(), staticData?.deleted, ghData?.deleted, onlineData?.deleted, localData?.deleted);
  storage.set(REMOTE_TOMB_KEY, rt);
  const tombs = mergeTombs(localTombs(), rt);
  storage.set(TOMB_KEY, tombs);
  for (const e of idbList) if (tombs[e.videoId] >= (e.updatedAt || 0)) idbDelete(e.videoId);
  const hidden = hiddenMap();
  return dropDeleted(mergeLists(staticSongs, ghSongs, onlineData?.songs || [], idbList, localSongs), tombs).filter((e) => !hidden[e.videoId]);
}

export async function saveYtSong(song) {
  const entry = normalizeEntry({
    ...song,
    packedEnv: song.packedEnv || (song.env ? packEnv(song.env) : null),
    updatedAt: Date.now(),
  });
  if (!entry) return null;
  await idbPut(entry);
  if (typeof location !== 'undefined' && /^https?:$/.test(location.protocol)) {
    await fetchJsonSafe(`${localApiBase()}/__yt_library`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...LAUNCHER_HDR },
      body: JSON.stringify(entry),
    }, 4000);
  }
  const auth = getGhAuth();
  if (isAdmin() && auth.autoUpload !== false) {
    try {
      const all = await loadYtLibrary();
      const merged = mergeLists(all, [entry]);
      const gh = await pushGhLibrary(merged, `Add/Update ${entry.title} (${entry.videoId})`);
      return { ...entry, ghSync: gh };
    } catch (e) {
      return { ...entry, ghSync: { ok: false, error: e?.message || 'upload failed' } };
    }
  }
  return entry;
}

export async function deleteYtSong(videoId) {
  if (!videoId) return false;
  // 관리자가 아니면 모두의 목록은 못 지움 → 이 기기에서만 숨김(다시 보이기 가능)
  if (!isAdmin()) { storage.set(HIDE_KEY, { ...hiddenMap(), [videoId]: Date.now() }); return { shared: false }; }
  storage.set(TOMB_KEY, mergeTombs(localTombs(), { [videoId]: Date.now() }));
  if (staticCache?.songs) staticCache = { ...staticCache, songs: staticCache.songs.filter((x) => x.videoId !== videoId) };
  await idbDelete(videoId);
  if (typeof location !== 'undefined' && /^https?:$/.test(location.protocol)) {
    await fetchJsonSafe(`${localApiBase()}/__yt_library?id=${encodeURIComponent(videoId)}`, {
      method: 'DELETE', headers: LAUNCHER_HDR,
    }, 3000);
  }
  const auth = getGhAuth();
  if (isAdmin() && auth.autoUpload !== false) {
    try {
      const all = await loadYtLibrary();
      await pushGhLibrary(all, `Remove ${videoId}`);
    } catch {}
  }
  return { shared: true };
}

export function unpackYtSongEnv(entry) {
  if (!entry) return null;
  if (entry.env) return entry.env;
  if (entry.packedEnv) return unpackEnv(entry.packedEnv);
  return null;
}

// ───────────── GitHub 로그인 및 yt-library.json 자동 업로드
function toBase64Utf8(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function fromBase64Utf8(b64) {
  const bin = atob(String(b64 || '').replace(/\s+/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function getGhAuth() {
  const a = storage.get(GH_AUTH_KEY, null);
  if (!a || typeof a !== 'object') return { repo: DEFAULT_GH_REPO, branch: 'main', token: '', user: '', autoUpload: true };
  return {
    repo: String(a.repo || DEFAULT_GH_REPO).trim(),
    branch: String(a.branch || 'main').trim() || 'main',
    token: String(a.token || '').trim(),
    user: String(a.user || '').trim(),
    autoUpload: a.autoUpload !== false,
    expiresAt: String(a.expiresAt || ''),
  };
}

/** 관리자 계정으로 로그인된 기기인지 (업로드 버튼·자동 업로드는 이때만) */
export function isAdmin() {
  const a = getGhAuth();
  return !!(a.token && a.user && ADMIN_LOGINS.includes(a.user.toLowerCase()) && a.repo.toLowerCase() === DEFAULT_GH_REPO);
}

/** 토큰 만료까지 남은 날 (모르면 null) */
export function tokenDaysLeft() {
  const t = Date.parse(getGhAuth().expiresAt || '');
  return Number.isFinite(t) ? Math.floor((t - Date.now()) / 86400000) : null;
}

export function setGhAuth(next) {
  const prev = getGhAuth();
  const merged = { ...prev, ...next };
  storage.set(GH_AUTH_KEY, merged);
  return merged;
}

export function logoutGh() {
  const prev = getGhAuth();
  storage.set(GH_AUTH_KEY, { repo: prev.repo || DEFAULT_GH_REPO, branch: prev.branch || 'main', token: '', user: '', autoUpload: true });
}

function ghHeaders(token) {
  const h = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

export async function loginGh({ token, repo, branch = 'main' }) {
  const tk = String(token || '').trim();
  const rp = String(repo || DEFAULT_GH_REPO).trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '');
  const br = String(branch || 'main').trim() || 'main';
  if (!tk) throw new Error('GitHub 토큰을 입력해 주세요.');
  if (!/^[^/\s]+\/[^/\s]+$/.test(rp)) throw new Error('저장소 형식이 올바르지 않아요. (예: owner/repo)');

  const uRes = await fetch('https://api.github.com/user', { headers: ghHeaders(tk) });
  if (!uRes.ok) throw new Error(uRes.status === 401 ? '토큰이 올바르지 않거나 만료됐어요.' : `GitHub 로그인 실패 (${uRes.status})`);
  const uData = await uRes.json();
  const login = String(uData.login || '').toLowerCase();
  if (!ADMIN_LOGINS.includes(login)) throw new Error('관리자 계정만 로그인할 수 있어요. (게임은 로그인 없이 그대로 하면 돼요)');
  if (rp.toLowerCase() !== DEFAULT_GH_REPO) throw new Error(`업로드는 ${DEFAULT_GH_REPO} 저장소만 돼요.`);
  // 옛날식(classic) 토큰은 X-OAuth-Scopes 가 보여요. 'repo' 범위면 모든 저장소를 고칠 수 있어 위험해요.
  const scopes = (uRes.headers.get('x-oauth-scopes') || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (scopes.includes('repo') || scopes.includes('delete_repo') || scopes.includes('admin:org')) {
    throw new Error('이 토큰은 모든 저장소를 바꿀 수 있는 넓은 권한이에요. 안내대로 "rhythm-game 저장소 전용 토큰"을 새로 만들어 넣어 주세요.');
  }
  const expiresAt = uRes.headers.get('github-authentication-token-expiration') || '';

  const rRes = await fetch(`https://api.github.com/repos/${rp}`, { headers: ghHeaders(tk) });
  if (!rRes.ok) throw new Error(rRes.status === 404 ? `저장소(${rp})를 찾을 수 없어요.` : `저장소 확인 실패 (${rRes.status})`);
  const rData = await rRes.json();
  if (rData.permissions && rData.permissions.push === false) throw new Error('이 저장소에 업로드(push) 권한이 없어요.');

  return setGhAuth({ token: tk, repo: rp, branch: br, user: uData.login, autoUpload: true, expiresAt });
}

async function getGhFile(auth, filePath) {
  const url = `https://api.github.com/repos/${auth.repo}/contents/${filePath}?ref=${encodeURIComponent(auth.branch || 'main')}`;
  // GitHub 응답은 브라우저가 60초 동안 묵혀 둠 → 방금 올린 뒤 또 올리면 옛 sha 로 거절(409)되므로 항상 새로 받기
  const res = await fetch(url, { cache: 'no-store', headers: ghHeaders(auth.token) });
  if (res.status === 404) return { sha: null, text: '' };
  if (!res.ok) throw new Error(`GitHub 조회 실패 (${res.status})`);
  const data = await res.json();
  return { sha: data.sha || null, text: data.content ? fromBase64Utf8(data.content) : '' };
}

/** 큰 파일 원본 내용(1MB 넘어도 받음). 실패하면 '' */
async function getGhRaw(auth, filePath) {
  try {
    const url = `https://api.github.com/repos/${auth.repo}/contents/${filePath}?ref=${encodeURIComponent(auth.branch || 'main')}`;
    const res = await fetch(url, { cache: 'no-store', headers: { ...ghHeaders(auth.token), Accept: 'application/vnd.github.raw' } });
    return res.ok ? await res.text() : '';
  } catch { return ''; }
}
async function remoteVersionStamp(auth) {
  try { const f = await getGhFile(auth, 'version.json'); return f.text ? (Date.parse(JSON.parse(f.text).build) || 0) : 0; } catch { return 0; }
}

async function putGhFile(auth, filePath, textContent, message, sha = null) {
  const body = {
    message,
    content: toBase64Utf8(textContent),
    branch: auth.branch || 'main',
  };
  if (sha) body.sha = sha;
  const res = await fetch(`https://api.github.com/repos/${auth.repo}/contents/${filePath}`, {
    method: 'PUT',
    headers: { ...ghHeaders(auth.token), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const e = new Error(err?.message || `GitHub 업로드 실패 (${filePath}: ${res.status})`); e.status = res.status; throw e;
  }
  return res.json();
}

export async function fetchGhLibrary(auth = getGhAuth()) {
  if (!auth?.repo) return { sha: null, songs: [] };
  const f = await getGhFile(auth, 'yt-library.json');
  let parsed = {};
  try { if (f.text) parsed = JSON.parse(f.text); } catch {}
  return { sha: f.sha, songs: Array.isArray(parsed.songs) ? parsed.songs : [], config: parsed.config || null, deleted: parsed.deleted || null, reqKey: typeof parsed.reqKey === 'string' ? parsed.reqKey : '' };
}

function newerConfig(a, b) {
  const ok = (c) => c && ([1, 2, 3].includes(+c.hardStyle) || (c.diff && typeof c.diff === 'object'));
  const norm = (c) => ({ hardStyle: [1, 2, 3].includes(+c.hardStyle) ? +c.hardStyle : 1, ...(c.diff ? { diff: cleanDiffAll(c.diff) } : {}), ...(c.rank ? { rank: cleanRank(c.rank) } : {}), ...(c.prices ? { prices: cleanPrices(c.prices) } : {}), updatedAt: +c.updatedAt || 0 });
  if (!ok(a)) return ok(b) ? norm(b) : null;
  if (!ok(b)) return norm(a);
  return norm((+b.updatedAt || 0) > (+a.updatedAt || 0) ? b : a);
}

/** 관리자: 보통·어려움 방식 바꾸기(옛 1·2·3) → 이 기기 바로 적용 + GitHub 에 올려 모두에게 */
export async function setSharedHardStyle(n) {
  if (!isAdmin()) throw new Error('관리자 로그인이 필요해요.');
  setLocalChartConfig({ hardStyle: n });
  return pushGhLibrary(null, `보통·어려움 방식 ${n}번으로 변경`);
}
/** 관리자: 보통·어려움 자세한 설정 저장 → 모두에게 */
export async function setSharedDiffConfig(diff) {
  if (!isAdmin()) throw new Error('관리자 로그인이 필요해요.');
  setLocalChartConfig({ diff });
  return pushGhLibrary(null, '난이도 설정 변경(보통·어려움)');
}

/** 관리자: 곡별 통합 순위 가중치·목록 방식 저장 → 모두에게 */
export async function setSharedRankConfig(rank) {
  if (!isAdmin()) throw new Error('관리자 로그인이 필요해요.');
  setLocalChartConfig({ rank });
  return pushGhLibrary(null, '순위 가중치 설정 변경');
}

/** 관리자: 상점 가격 저장 → 모두에게 */
/** 분석 신청을 받는 PC 로 이 기기를 알림(관리자). 이미 같으면 올리지 않음 */
export async function setSharedReqKey(pubkey) {
  if (!isAdmin() || !/^[0-9a-f]{64}$/.test(pubkey || '')) return false;
  storage.set(REQ_KEY_KEY, pubkey);
  const remote = await fetchGhLibrary(getGhAuth());
  if (remote.reqKey === pubkey) return false;
  await pushGhLibrary(null, '분석 신청 받는 PC 등록');
  return true;
}

export async function setSharedPrices(prices) {
  if (!isAdmin()) throw new Error('관리자 로그인이 필요해요.');
  setLocalChartConfig({ prices });
  return pushGhLibrary(null, '상점 가격 변경');
}

export async function pushGhLibrary(songsList = null, message = 'Update yt-library.json', replace = false) {
  // 다른 기기가 그 사이에 올렸으면(409) 최신 목록을 다시 받아 합쳐서 한 번 더
  for (let i = 0; ; i++) {
    try { return await pushGhLibraryOnce(songsList, message, replace); }
    catch (e) { if (e?.status !== 409 || i >= 2) throw e; await new Promise((r) => setTimeout(r, 700 * (i + 1))); }
  }
}
async function pushGhLibraryOnce(songsList, message, replace) {
  const auth = getGhAuth();
  if (!isAdmin()) throw new Error('관리자 로그인이 필요해요.');
  const remote = await fetchGhLibrary(auth);
  const localSongs = songsList || await loadYtLibrary();
  const finalSongs = replace ? mergeLists(localSongs) : mergeLists(remote.songs, localSongs);
  const config = newerConfig(remote.config, storage.get('chart-config', null));
  const deleted = mergeTombs(remote.deleted, localTombs());
  const songs = dropDeleted(finalSongs, deleted);
  const reqKey = storage.get(REQ_KEY_KEY, '') || remote.reqKey || '';
  await putGhFile(auth, 'yt-library.json', JSON.stringify({ ...(config ? { config } : {}), ...(reqKey ? { reqKey } : {}), deleted, songs }), message, remote.sha);
  staticCache = { songs, deleted };
  return { ok: true, count: songs.length };
}

function buildStamp(html) {
  const m = /<meta name="kbrg-build" content="([^"]+)"/.exec(html || '');
  return m ? Date.parse(m[1]) || 0 : 0;
}

/** 악보 목록을 올리고, PC 실행기(localhost)에서 열었을 때만 그 PC의 게임 파일(index.html)도 올려요.
 *  이미 올라가 있는 게임이 더 새 버전이면 게임 파일은 건너뛰어요(옛 버전으로 덮어쓰기 방지). */
export async function pushGhDeploy(onStage) {
  if (!isAdmin()) throw new Error('관리자 로그인이 필요해요.');
  const auth = getGhAuth();
  onStage?.('악보 목록 올리는 중…');
  const libRes = await pushGhLibrary(null, 'Deploy yt-library.json');
  const onLauncher = typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1)$/i.test(location.hostname);
  if (!onLauncher) return { ok: true, count: libRes.count, html: 'skip-online' };
  const res = await fetch('./index.html', { cache: 'no-store' }).catch(() => null);
  const htmlText = res?.ok ? await res.text() : '';
  if (!htmlText || !/<meta name="kbrg-build"/.test(htmlText)) return { ok: true, count: libRes.count, html: 'skip-nofile' };
  onStage?.('게임 파일 확인 중…');
  // 깃허브 API는 1MB 넘는 파일 내용을 주지 않음(게임 파일은 2.7MB) → 원본(raw)으로 받고, version.json 도 함께 봄
  const remoteHtml = await getGhFile(auth, 'index.html');
  const remoteStamp = Math.max(buildStamp(remoteHtml.text), buildStamp(await getGhRaw(auth, 'index.html')), await remoteVersionStamp(auth));
  const mine = buildStamp(htmlText);
  // 깃허브 쪽 버전을 확인하지 못했거나 같거나 더 새것이면 절대 덮어쓰지 않음
  if (!remoteStamp || remoteStamp >= mine) return { ok: true, count: libRes.count, html: 'skip-older' };
  onStage?.('게임 파일 올리는 중…');
  await putGhFile(auth, 'index.html', htmlText, 'Deploy index.html (PC 실행기)', remoteHtml.sha);
  const ver = await getGhFile(auth, 'version.json').catch(() => ({ sha: null }));
  await putGhFile(auth, 'version.json', JSON.stringify({ build: new Date(mine).toISOString() }), 'Deploy version.json (PC 실행기)', ver.sha).catch(() => {});
  return { ok: true, count: libRes.count, html: 'uploaded' };
}

// ───────────── 점수판 백업 (관리자): relay 점수를 모아 scores.json 으로 GitHub 에 영구 보관
export async function pushScoresBackup({ hide = [], message = '점수판 백업' } = {}) {
  if (!isAdmin()) throw new Error('관리자 로그인이 필요해요.');
  const Scores = await import('../online/scores.js');
  const auth = getGhAuth();
  const snap = await Scores.snapshotForBackup(hide);
  const remote = await getGhFile(auth, 'scores.json').catch(() => ({ sha: null, text: '' }));
  // GitHub 에 있던 것도 합침(다른 관리자 기기에서 올린 것)
  try {
    const old = remote.text ? JSON.parse(remote.text) : null;
    if (old?.entries) { const k = (e) => e.board + '|' + e.id; const m = new Map(snap.entries.map((e) => [k(e), e])); for (const e of old.entries) { const o = m.get(k(e)); if (!o || e.score > o.score) m.set(k(e), e); } snap.entries = [...m.values()]; }
    if (old?.hidden) snap.hidden = [...new Set([...snap.hidden, ...old.hidden])];
  } catch {}
  await putGhFile(auth, 'scores.json', JSON.stringify(snap), message, remote.sha);
  storage.set('scores-backup-at', Date.now());
  Scores.clearBackupCache();
  return { ok: true, count: snap.entries.length };
}
/** 마지막 백업 후 6시간 지났으면 조용히 백업 */
export function maybeAutoBackupScores() {
  if (!isAdmin()) return;
  if (Date.now() - (+storage.get('scores-backup-at', 0) || 0) < 6 * 3600e3) return;
  pushScoresBackup({ message: '점수판 자동 백업' }).catch(() => {});
}
