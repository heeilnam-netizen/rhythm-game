// [소유: 캐릭터 팀] 아이디(프로필) 저장·검증·마이그레이션·백업.
// 저장 키: sb5:profiles = {schema, currentId, list:[profile]}  (core/storage.js 가 'sb5:' 접두사를 붙임)
// - 읽을 때마다 normalizeProfile()로 모든 필드 기본값·타입·범위를 강제(P-31)
// - JSON이 깨졌으면 원문을 sb5:profiles-backup-<시각> 에 보존하고 새로 시작(P-30). Profiles.loadIssue 로 화면에 알릴 수 있음
// - v4(같은 출처 localStorage 'geonban-rhythm-file-v1')가 있으면 처음 한 번 가져옴(P-32). 원본 키는 지우지 않음
import { bus } from '../core/bus.js';
import { storage } from '../core/storage.js';
import { CHARACTERS, ITEM_BY_ID, DEFAULT_EQUIP, DEFAULT_OWNED, SLOTS, V4_ITEM_MAP, V4_REFUND, V4_CHAR_MAP, RETIRED_REFUND } from '../char/catalog.js';

export const SCHEMA = 1;
export const KEY = 'profiles';
export const V4_KEY = 'geonban-rhythm-file-v1';
export const NAME_MAX = 12;
export const WELCOME_STARS = 300;
export const DEFAULT_SETTINGS = Object.freeze({ keys: 7, speed: 2.0, audioOffsetMs: 0, visualOffsetMs: 0, volume: 0.8, sfx: true, effects: true, laneCover: 0, analysisMode: 'browser' });

// ── 작은 도우미
const num = (v, d, lo = -Infinity, hi = Infinity) => { const n = typeof v === 'string' ? parseFloat(v) : v; return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const int = (v, d, lo, hi) => Math.round(num(v, d, lo, hi));
const str = (v, d = '') => (typeof v === 'string' ? v : v == null ? d : String(v));
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const arr = (v) => (Array.isArray(v) ? v : []);
const uniq = (a) => [...new Set(a)];
export function newId() {
  try { if (crypto.randomUUID) return 'u' + crypto.randomUUID().replace(/-/g, '').slice(0, 16); } catch {}
  return 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

// ── 레벨: 레벨 n → n+1 에 필요한 XP = 100 + (n-1)*40
export function xpForLevel(level) { return 100 + (level - 1) * 40; }
export function levelFromXp(totalXp) {
  let lv = 1; let rest = Math.max(0, totalXp);
  while (rest >= xpForLevel(lv) && lv < 999) { rest -= xpForLevel(lv); lv++; }
  return { level: lv, inLevel: rest, need: xpForLevel(lv) };
}

// ── 이름 검사. 오류 코드: 'empty' | 'long' | 'dup'
export function cleanName(name) {
  return str(name).normalize('NFC').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028\u2029\ufeff]/g, '').replace(/\s+/g, ' ').trim();
}
const nameKey = (n) => cleanName(n).toLowerCase();
function nameError(name, exceptId) {
  const n = cleanName(name);
  if (!n) return 'empty';
  if ([...n].length > NAME_MAX) return 'long';
  if (state.list.some((p) => p.id !== exceptId && nameKey(p.name) === nameKey(n))) return 'dup';
  return null;
}
function err(code, msg) { const e = new Error(msg || code); e.code = code; return e; }
export const NAME_ERRORS = { empty: '이름을 적어 주세요.', long: `이름은 ${NAME_MAX}글자까지 돼요.`, dup: '이미 있는 이름이에요. 다른 이름을 써 주세요.' };

// ── 정규화
export function normalizeSettings(s) {
  s = obj(s); const d = DEFAULT_SETTINGS;
  return {
    ...s, // 다른 팀이 넣은 추가 설정은 보존
    keys: [5, 7].includes(+s.keys) ? +s.keys : d.keys,
    speed: Math.round(num(s.speed, d.speed, 1, 4) * 10) / 10,
    audioOffsetMs: int(s.audioOffsetMs, d.audioOffsetMs, -300, 300),
    visualOffsetMs: int(s.visualOffsetMs, d.visualOffsetMs, -300, 300),
    volume: num(s.volume, d.volume, 0, 1),
    sfx: typeof s.sfx === 'boolean' ? s.sfx : d.sfx,
    effects: typeof s.effects === 'boolean' ? s.effects : d.effects,
    laneCover: num(s.laneCover, d.laneCover, 0, 0.6),
    analysisMode: ['browser', 'python', 'ai'].includes(s.analysisMode) ? s.analysisMode : d.analysisMode,
  };
}
function normalizeRecord(r) {
  r = obj(r);
  return {
    ...r,
    best: int(r.best, 0, 0, 1000000), ...(r.bestW != null ? { bestW: int(r.bestW, 0, 0, 3000000) } : {}), rank: /^[SABCDF]$/.test(r.rank) ? r.rank : 'F',
    maxCombo: int(r.maxCombo, 0, 0, 1e6), accuracy: num(r.accuracy, 0, 0, 100),
    plays: int(r.plays, 0, 0, 1e7), clears: int(r.clears, 0, 0, 1e7),
    title: str(r.title).slice(0, 120), lastAt: int(r.lastAt, 0, 0, 9e15),
  };
}
export function normalizeProfile(p) {
  p = obj(p);
  const charIds = CHARACTERS.map((c) => c.id);
  // 판매를 끝낸 아이템(머리 색)은 별로 돌려줌. 이때 owned 에서 빠지므로 한 번만 돌려줌
  const refund = uniq(arr(p.owned)).reduce((n, id) => n + (Object.hasOwn(RETIRED_REFUND, id) ? RETIRED_REFUND[id] : 0), 0);
  const owned = uniq([...DEFAULT_OWNED, ...arr(p.owned).filter((id) => ITEM_BY_ID[id])]);
  const equip = { ...DEFAULT_EQUIP };
  const pe = obj(p.equip);
  for (const s of SLOTS) {
    const id = pe[s.id];
    if (id === null && DEFAULT_EQUIP[s.id] === null) equip[s.id] = null;
    else if (typeof id === 'string' && ITEM_BY_ID[id]?.slot === s.id && owned.includes(id)) equip[s.id] = id;
  }
  const adjust = {};
  for (const [k, v] of Object.entries(obj(p.adjust))) {
    if (!ITEM_BY_ID[k]) continue; const a = obj(v);
    adjust[k] = { x: num(a.x, 0, -3, 3), y: num(a.y, 0, -3, 3), s: num(a.s, 1, 0.4, 2.5), r: num(a.r, 0, -180, 180) };
  }
  const records = {};
  for (const [k, v] of Object.entries(obj(p.records))) if (k && k.length < 300) records[k] = normalizeRecord(v);
  const xp = int(p.xp, 0, 0, 1e9);
  const stats = obj(p.stats);
  const econ = obj(p.econ);
  return {
    schema: SCHEMA,
    id: typeof p.id === 'string' && p.id ? p.id.slice(0, 64) : (p.id != null ? String(p.id) : newId()),
    name: cleanName(p.name).slice(0, 40) || '이름 없음',
    character: charIds.includes(p.character) ? p.character : charIds[0],
    createdAt: int(p.createdAt, Date.now(), 0, 9e15),
    level: levelFromXp(xp).level,
    xp,
    stars: int(int(p.stars, 0, 0, 1e9) + refund, 0, 0, 1e9),
    hairRefund: int(p.hairRefund, 0, 0, 1e6) + refund, // 상점에서 안내한 뒤 0
    owned, equip, adjust,
    settings: normalizeSettings(p.settings),
    records,
    achievements: uniq(arr(p.achievements).filter((a) => typeof a === 'string')),
    stats: {
      plays: int(stats.plays, 0, 0, 1e9), clears: int(stats.clears, 0, 0, 1e9), notes: int(stats.notes, 0, 0, 1e12),
      perfects: int(stats.perfects, 0, 0, 1e12), totalScore: int(stats.totalScore, 0, 0, 1e15), bestCombo: int(stats.bestCombo, 0, 0, 1e7),
      battles: int(stats.battles, 0, 0, 1e9), wins: int(stats.wins, 0, 0, 1e9), starsEarned: int(stats.starsEarned, 0, 0, 1e12),
      songsCleared: int(stats.songsCleared, 0, 0, 1e7),
    },
    // 경제 내부 상태(보상 중복·반복 감소·시계 조작 방어). rewards.js 만 씀
    econ: {
      seq: int(econ.seq, 0, 0, 1e12),
      lastTs: int(econ.lastTs, 0, 0, 9e15),
      log: arr(econ.log).filter((l) => l && typeof l.k === 'string').slice(-120).map((l) => ({ k: l.k, ts: int(l.ts, 0, 0, 9e15), seq: int(l.seq, 0, 0, 1e12), st: int(l.st, 0, 0, 1e6), c: l.c ? 1 : 0 })),
      paid: arr(econ.paid).filter((x) => typeof x === 'string').slice(-300),
    },
    migratedFrom: p.migratedFrom ? str(p.migratedFrom).slice(0, 20) : undefined,
  };
}

// ── 상태와 저장
const state = { list: [], currentId: null, loaded: false };
export const Profiles = {
  loadIssue: null, // {kind:'corrupt', backupKey} | {kind:'migrated', count, refund} | {kind:'save-failed'}
  list() { load(); return state.list; },
  current() { load(); return state.list.find((p) => p.id === state.currentId) || null; },
  get(id) { load(); return state.list.find((p) => p.id === id) || null; },
  validateName(name, exceptId) { load(); return nameError(name, exceptId); },
  create({ name, character } = {}) {
    load();
    const code = nameError(name); if (code) throw err(code, NAME_ERRORS[code]);
    const p = normalizeProfile({ id: newId(), name: cleanName(name), character, createdAt: Date.now(), stars: WELCOME_STARS });
    state.list.push(p); state.currentId = p.id; save();
    bus.emit('profile:changed', p);
    return p;
  },
  select(id) {
    load(); if (!state.list.some((p) => p.id === id)) return null;
    state.currentId = id; save(); const p = Profiles.current(); bus.emit('profile:changed', p); return p;
  },
  rename(id, name) {
    load(); const p = state.list.find((x) => x.id === id); if (!p) throw err('missing', '아이디를 찾지 못했어요.');
    const code = nameError(name, id); if (code) throw err(code, NAME_ERRORS[code]);
    p.name = cleanName(name); save(); if (id === state.currentId) bus.emit('profile:changed', p); return p;
  },
  remove(id) {
    load(); const i = state.list.findIndex((x) => x.id === id); if (i < 0) return false;
    // 지우기 전에 한 번 더 백업(실수 대비, 최근 3개만)
    try { storage.set('profile-deleted-' + Date.now(), state.list[i]); trimBackups('profile-deleted-', 3); } catch {}
    state.list.splice(i, 1);
    if (state.currentId === id) state.currentId = state.list[0]?.id || null;
    save(); bus.emit('profile:changed', Profiles.current()); return true;
  },
  update(fn) {
    load(); const p = Profiles.current(); if (!p) return null;
    fn(p);
    const n = normalizeProfile(p); Object.assign(p, n); // 같은 객체 유지
    save(); bus.emit('profile:changed', p); return p;
  },
  exportJSON(ids) {
    load();
    const list = ids ? state.list.filter((p) => ids.includes(p.id)) : state.list;
    return JSON.stringify({ app: 'keyboard-rhythm', kind: 'profiles-backup', schema: SCHEMA, exportedAt: new Date().toISOString(), profiles: list }, null, 1);
  },
  importJSON(text) {
    load();
    let data; try { data = JSON.parse(text); } catch { throw err('format', '백업 파일을 읽지 못했어요.'); }
    let incoming = [];
    if (data && Array.isArray(data.profiles)) incoming = data.profiles;
    else if (Array.isArray(data)) incoming = data;
    else if (data && typeof data === 'object' && (data.name || data.id)) incoming = [data];
    else throw err('format', '건반 리듬게임 백업 파일이 아니에요.');
    if (data?.db && Array.isArray(data.db.profiles)) incoming = data.db.profiles.map(fromV4);
    let added = 0; let replaced = 0;
    for (const raw of incoming) {
      const looksV4 = raw && (raw.baseType || raw.totalXp != null || raw.coins != null) && raw.stars == null;
      const p = normalizeProfile(looksV4 ? fromV4(raw) : raw);
      const at = state.list.findIndex((x) => x.id === p.id);
      // 같은 이름이 다른 아이디에 있으면 이름 뒤에 숫자
      let base = p.name; let n = 2;
      while (state.list.some((x, i) => i !== at && nameKey(x.name) === nameKey(p.name))) p.name = `${base.slice(0, NAME_MAX - 2)}${n++}`;
      if (at >= 0) { state.list[at] = p; replaced++; } else { state.list.push(p); added++; }
    }
    if (!state.currentId && state.list[0]) state.currentId = state.list[0].id;
    save(); bus.emit('profile:changed', Profiles.current());
    return { added, replaced };
  },
  backups() { // 손상·삭제 백업 키 목록
    const out = [];
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (/^sb5:(profiles-backup-|profile-deleted-)/.test(k)) out.push(k.slice(4)); } } catch {}
    return out.sort();
  },
  _reset() { state.loaded = false; state.list = []; state.currentId = null; Profiles.loadIssue = null; }, // 테스트용
  _save() { save(); },
};

function trimBackups(prefix, keep) {
  try {
    const keys = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('sb5:' + prefix)) keys.push(k); }
    keys.sort(); while (keys.length > keep) localStorage.removeItem(keys.shift());
  } catch {}
}

function load() {
  if (state.loaded) return; state.loaded = true;
  const raw = storage.raw(KEY);
  if (raw != null) {
    let data = null;
    try { data = JSON.parse(raw); } catch { data = undefined; }
    if (data && Array.isArray(data.list)) {
      const seen = new Set();
      state.list = data.list.map(normalizeProfile).filter((p) => (seen.has(p.id) ? false : seen.add(p.id)));
      state.currentId = state.list.some((p) => p.id === data.currentId) ? data.currentId : (state.list[0]?.id || null);
      if ((data.schema || 0) < SCHEMA || data.list.some((p) => arr(p?.owned).some((id) => Object.hasOwn(RETIRED_REFUND, id)))) save();
      return;
    }
    // 손상: 원문 보존 후 새로 시작
    const backupKey = 'profiles-backup-' + new Date().toISOString().replace(/[:.]/g, '-');
    try { localStorage.setItem('sb5:' + backupKey, raw); } catch {}
    Profiles.loadIssue = { kind: 'corrupt', backupKey };
    console.warn('[data] 저장된 아이디 정보가 손상되어 백업했어요:', backupKey);
    state.list = []; state.currentId = null; save();
    return;
  }
  // 처음 실행: v4 기록 가져오기
  try {
    const v4 = localStorage.getItem(V4_KEY);
    if (v4) {
      const db = JSON.parse(v4);
      if (db && Array.isArray(db.profiles) && db.profiles.length) {
        let refund = 0;
        state.list = db.profiles.map((op) => { const p = normalizeProfile(fromV4(op)); refund += p._refund || 0; return p; });
        const sel = state.list.find((p) => p.id === String(db.selectedId));
        state.currentId = sel ? sel.id : state.list[0].id;
        Profiles.loadIssue = { kind: 'migrated', count: state.list.length };
        save();
      }
    }
  } catch (e) { console.warn('[data] v4 기록을 읽지 못했어요', e); }
}

function save() {
  const ok = storage.set(KEY, { schema: SCHEMA, currentId: state.currentId, list: state.list });
  if (!ok) Profiles.loadIssue = { kind: 'save-failed' };
  return ok;
}

// v4 프로필 → v5 (손해 없이: 대응 아이템이 없으면 별로 환불)
export function fromV4(op) {
  op = obj(op);
  let refund = 0;
  const owned = [];
  for (const id of arr(op.owned)) {
    const m = V4_ITEM_MAP[id];
    if (m) owned.push(m); else if (V4_REFUND[id]) refund += V4_REFUND[id]; else if (typeof id === 'string' && !/-(basic|natural)$/.test(id)) refund += 300;
  }
  const equip = { ...DEFAULT_EQUIP };
  for (const id of arr(op.equipped)) { const m = V4_ITEM_MAP[id]; if (m && ITEM_BY_ID[m]) equip[ITEM_BY_ID[m].slot] = m; }
  let character = V4_CHAR_MAP[op.baseType];
  if (!character) { character = 'ari'; refund += 0; }
  const records = {};
  for (const [k, r] of Object.entries(obj(op.bestRecords))) {
    const rr = obj(r);
    records['v4:' + k] = { best: rr.score, rank: rr.rank, maxCombo: rr.maxCombo, accuracy: rr.accuracy, plays: rr.plays, clears: rr.plays, title: rr.songTitle };
  }
  const achMap = { 'first-clear': 'first-clear', 'combo-50': 'combo-50', 'combo-100': 'combo-100', 'rank-s': 'rank-s', 'accuracy-95': 'acc-95', 'plays-10': 'plays-10', 'plays-30': 'plays-30', 'score-500k': 'score-500k' };
  const p = {
    id: 'v4-' + String(op.id ?? newId()),
    name: op.name, character, createdAt: num(op.id, Date.now()),
    xp: num(op.totalXp, 0), stars: num(op.coins, 0) + refund,
    owned, equip, adjust: {}, records,
    achievements: arr(op.achievements).map((a) => achMap[a]).filter(Boolean),
    stats: { plays: op.totalPlays, totalScore: op.totalScore, bestCombo: op.bestCombo },
    migratedFrom: 'v4',
  };
  Object.defineProperty(p, '_refund', { value: refund, enumerable: false });
  return p;
}
