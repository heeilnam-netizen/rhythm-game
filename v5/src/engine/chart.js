// [소유: 엔진 팀] 박(beat) 단위 채보 모델 + 내 노래 채보 생성 + 검사 도구 (DOM 없음)
//
// 노트: {beat, lane, len}  — beat 는 첫 박(firstBeat, 초)부터 센 박 수(분수 가능), len 은 롱노트 길이(박, 0=일반).
// 시각은 언제나 time = firstBeat + beat * 60/bpm 로 계산한다. (오프셋을 두 번 더하는 문제가 구조적으로 없음)

export const DIFFS = ['easy', 'normal', 'hard'];

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hashStr(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

/** 박 단위 노트 배열에 시각을 붙여 채보 객체로 */
export function finalizeChart({ bpm, firstBeat, keys, difficulty, notes, lengthSec, extra }) {
  const spb = 60 / bpm;
  const out = notes.map((n) => {
    const time = firstBeat + n.beat * spb;
    return { beat: n.beat, lane: n.lane, len: n.len || 0, time, end: n.len ? firstBeat + (n.beat + n.len) * spb : 0 };
  }).sort((a, b) => a.time - b.time || a.lane - b.lane);
  const lastNoteEnd = out.reduce((m, n) => Math.max(m, n.end || n.time), 0);
  const units = out.reduce((s, n) => s + (n.len ? 2 : 1), 0);
  return { bpm, spb, firstBeat, keys, difficulty, notes: out, lengthSec, lastNoteEnd, units, ...(extra || {}) };
}

/** 채보 검사: 롱노트 겹침, 같은 레인 최소 간격, 최대 동시 누름, 격자 이탈 */
export function inspectChart(chart, { grid = 4 } = {}) {
  const byLane = new Map();
  let overlaps = 0; let minSameLaneGap = Infinity; let offGrid = 0; let longs = 0; let chords = 0;
  for (const n of chart.notes) {
    if (n.len) longs++;
    if (Math.abs(n.beat * grid - Math.round(n.beat * grid)) > 1e-6) offGrid++;
    const prev = byLane.get(n.lane);
    if (prev) {
      const prevEnd = prev.end || prev.time;
      if (n.time < prevEnd + 1e-6) overlaps++;
      minSameLaneGap = Math.min(minSameLaneGap, n.time - prevEnd);
    }
    byLane.set(n.lane, n);
  }
  // 최대 동시 누름(롱노트 유지 포함)
  const evs = [];
  for (const n of chart.notes) { evs.push([n.time, 1]); evs.push([n.end || n.time + 0.0001, -1]); }
  evs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let cur = 0; let maxSimul = 0; for (const [, d] of evs) { cur += d; maxSimul = Math.max(maxSimul, cur); }
  const times = new Map(); for (const n of chart.notes) { const k = Math.round(n.time * 1000); times.set(k, (times.get(k) || 0) + 1); }
  for (const c of times.values()) if (c > 1) chords++;
  const span = chart.notes.length ? (chart.notes[chart.notes.length - 1].time - chart.notes[0].time) : 0;
  return { notes: chart.notes.length, units: chart.units, longs, chords, overlaps, minSameLaneGap, maxSimul, offGrid,
    nps: span > 0 ? chart.notes.length / span : 0, first: chart.notes[0]?.time ?? 0, lastEnd: chart.lastNoteEnd };
}

/**
 * 레인 배정기: 같은 레인 최소 간격, 롱노트 점유, 최대 동시 누름을 지킨다.
 * want: 원하는 레인(없으면 걷기), 반환: 레인 번호 또는 -1(배치 불가)
 */
export class LanePlacer {
  constructor(keys, { minJackSec, maxSimul, rng }) {
    this.keys = keys; this.minJack = minJackSec; this.maxSimul = maxSimul; this.rng = rng;
    this.freeAt = new Array(keys).fill(-1e9); // 이 시각 이후 그 레인 사용 가능
    this.holdUntil = new Array(keys).fill(-1e9); // 롱노트 유지 끝
    this.cur = Math.floor(keys / 2); this.prev = -1;
  }
  activeHolds(t) { let c = 0; for (let l = 0; l < this.keys; l++) if (this.holdUntil[l] > t + 1e-6) c++; return c; }
  canUse(l, t, simulNow) {
    return l >= 0 && l < this.keys && this.freeAt[l] <= t + 1e-6 && this.activeHolds(t) + simulNow < this.maxSimul;
  }
  pick(t, { want = null, simulNow = 0, avoid = [] } = {}) {
    let target = want;
    if (target == null) {
      const deltas = [-2, -1, -1, 1, 1, 2, 0];
      let d = deltas[Math.floor(this.rng() * deltas.length)];
      target = this.cur + d;
      if (target < 0) target = -target;
      if (target >= this.keys) target = 2 * (this.keys - 1) - target;
    }
    target = Math.max(0, Math.min(this.keys - 1, target));
    const order = [target];
    for (let k = 1; k < this.keys; k++) { order.push(target + k, target - k); }
    for (const l of order) {
      if (avoid.includes(l)) continue;
      if (this.canUse(l, t, simulNow)) return l;
    }
    return -1;
  }
  commit(l, t, endT, spb) {
    if (endT > t) { this.holdUntil[l] = endT; this.freeAt[l] = endT + Math.max(this.minJack, spb * 0.5); }
    else this.freeAt[l] = t + this.minJack;
    this.prev = l; this.cur = l;
  }
}

const DENSITY = { easy: 1.5, normal: 2.7, hard: 4.4 }; // 초당 노트(120BPM 기준)
const GRID = { easy: 2, normal: 2, hard: 4 }; // 한 박을 몇 칸으로
const CHORD_P = { easy: 0, normal: 0.10, hard: 0.2 };
const LONG_P = { easy: 0.10, normal: 0.14, hard: 0.12 };
const MINJACK = { easy: 0.42, normal: 0.26, hard: 0.17 };
const SIMUL = { easy: 2, normal: 2, hard: 3 };

/**
 * 내 노래 채보: (BPM, 첫 박) 격자에 맞추고, 온셋 강도(env)가 있으면 강한 자리부터 고른다.
 * env: {data: Float32Array(0~), rate: 초당 프레임, t0: data[0]의 시각}  — 없으면(유튜브) 박자 패턴만으로.
 */
export function buildCustomChart({ bpm, firstBeat = 0, lengthSec, difficulty = 'normal', keys = 7, env = null, seed = 1 }) {
  bpm = Math.max(40, Math.min(260, +bpm || 120));
  const spb = 60 / bpm;
  // 너무 빠르거나 느린 BPM 은 격자를 바꿔 손으로 칠 수 있게
  let beatScale = 1;
  if (bpm < 75) beatScale = 0.5; else if (bpm > 190) beatScale = 2; // 박 하나를 반/두 배로 본다
  const unit = spb * beatScale; // 채보 기준 박 길이(초)
  const grid = GRID[difficulty];
  const step = unit / grid;
  const rng = mulberry32(seed ^ hashStr(difficulty + keys));
  const startT = Math.max(1.5, firstBeat);
  const endT = Math.max(startT + 4, (lengthSec || 60) - 1.5);
  let nps = DENSITY[difficulty] * Math.min(1.35, Math.max(0.8, Math.sqrt(bpm * beatScale / 120)));
  if (keys === 5) nps *= 0.85;
  const perBeat = nps * unit;

  // 첫 박부터의 격자 칸
  const k0 = Math.ceil((startT - firstBeat) / step - 1e-9);
  const k1 = Math.floor((endT - firstBeat) / step + 1e-9);
  const slots = [];
  const envAt = env ? makeEnvSampler(env) : null;
  for (let k = k0; k <= k1; k++) {
    const t = firstBeat + k * step;
    const pos = k % grid; const beatIdx = Math.floor(k / grid);
    let metric = pos === 0 ? (beatIdx % 4 === 0 ? 1.25 : beatIdx % 2 === 0 ? 1.05 : 1.0) : (grid === 4 && pos % 2 === 1 ? 0.35 : 0.6);
    slots.push({ k, t, beat: (k * step) / spb, pos, metric, s: envAt ? envAt.peak(t, 0.03) : 0 });
  }
  if (envAt) normalizeStrength(slots);
  else patternStrength(slots, grid, rng);

  // 마디(4 기준박)별로 목표 개수만큼 고르기
  const barLen = grid * 4; const chosen = [];
  const barEnergy = [];
  for (let i = 0; i < slots.length; i += barLen) {
    const bar = slots.slice(i, i + barLen);
    barEnergy.push(bar.reduce((s, x) => s + x.s, 0) / Math.max(1, bar.length));
  }
  const medE = median(barEnergy.filter((x) => x > 0)) || 1;
  for (let i = 0, b = 0; i < slots.length; i += barLen, b++) {
    const bar = slots.slice(i, i + barLen);
    const intensity = envAt ? Math.max(0.45, Math.min(1.3, barEnergy[b] / medE)) : (0.85 + 0.3 * ((b >> 2) % 2));
    const want = Math.round(perBeat * 4 * (bar.length / barLen) * intensity);
    const ranked = bar.map((x) => ({ x, score: x.metric * (0.3 + x.s) + rng() * 0.05 })).sort((p, q) => q.score - p.score);
    let taken = 0;
    for (const { x } of ranked) {
      if (taken >= want) break;
      if (envAt && x.s < 0.12 && x.metric < 1) continue; // 소리가 없는 자리에는 노트를 두지 않음
      if (difficulty === 'easy' && x.pos !== 0 && rng() < 0.5) continue;
      chosen.push(x); taken++;
    }
  }
  chosen.sort((a, b) => a.k - b.k);

  // 레인 배치 + 롱노트 + 동시치기
  const placer = new LanePlacer(keys, { minJackSec: Math.max(MINJACK[difficulty], step * 0.99), maxSimul: SIMUL[difficulty] - (keys === 5 && difficulty === 'hard' ? 1 : 0), rng });
  const notes = [];
  let easyHoldUntil = -1;
  const melody = melodyLanes(env, chosen, keys);
  for (let i = 0; i < chosen.length; i++) {
    const x = chosen[i];
    if (difficulty === 'easy' && x.t < easyHoldUntil) continue;
    const next = chosen[i + 1];
    const gapBeats = next ? (next.k - x.k) / grid : 4;
    let lenUnits = 0;
    // 롱노트: 강박이고 뒤가 비어 있거나(소리가 이어짐) 확률적으로
    if (x.pos === 0 && rng() < LONG_P[difficulty] * (envAt ? (sustainAfter(envAt, x.t, unit) ? 2 : 0.5) : 1)) {
      lenUnits = difficulty === 'easy' ? 2 : (gapBeats >= 2 && rng() < 0.5 ? 2 : 1);
      if (x.t + lenUnits * unit > endT) lenUnits = 0;
    }
    const lane = placer.pick(x.t, melody ? { want: melody[i] } : {});
    if (lane < 0) continue;
    const endTime = lenUnits ? x.t + lenUnits * unit : 0;
    placer.commit(lane, x.t, endTime, unit);
    notes.push({ beat: x.beat, lane, len: lenUnits ? lenUnits * beatScale : 0 });
    if (difficulty === 'easy' && lenUnits) easyHoldUntil = endTime + unit * 0.5;
    if (CHORD_P[difficulty] && x.pos === 0 && !lenUnits && x.metric >= 1 && (envAt ? x.s > 0.75 : true) && rng() < CHORD_P[difficulty]) {
      const l2 = placer.pick(x.t, { want: lane + (rng() < 0.5 ? 2 : -2), simulNow: 1, avoid: [lane, lane - 1, lane + 1] });
      if (l2 >= 0) { placer.commit(l2, x.t, 0, unit); notes.push({ beat: x.beat, lane: l2, len: 0 }); placer.cur = lane; }
    }
  }
  return finalizeChart({ bpm, firstBeat, keys, difficulty, notes, lengthSec });
}

// 멜로디에 맞춘 레인: 노트 자리의 주된 음높이를 앞뒤 8초 안에서 순위로 바꿔(높은 음 → 오른쪽) 레인 번호로
function melodyLanes(env, chosen, keys) {
  if (!env || !env.pitch || !chosen.length) return null;
  const { pitch, rate } = env; const t0 = env.t0 || 0;
  const at = (t) => {
    const a = Math.max(0, Math.floor((t - 0.02 - t0) * rate)); const b = Math.min(pitch.length - 1, Math.ceil((t + 0.09 - t0) * rate));
    const v = []; for (let i = a; i <= b; i++) if (pitch[i] > 0) v.push(pitch[i]);
    return v.length ? median(v) : 0;
  };
  const ps = chosen.map((x) => at(x.t));
  if (ps.filter((p) => p > 0).length < chosen.length * 0.5) return null;
  const lanes = new Array(chosen.length);
  let j0 = 0; let j1 = 0;
  for (let i = 0; i < chosen.length; i++) {
    const t = chosen[i].t;
    while (chosen[j0].t < t - 8) j0++;
    while (j1 + 1 < chosen.length && chosen[j1 + 1].t <= t + 8) j1++;
    const p = ps[i];
    if (!p) { lanes[i] = null; continue; }
    let below = 0; let cnt = 0;
    for (let k = j0; k <= j1; k++) { if (!ps[k]) continue; cnt++; if (ps[k] < p - 0.02) below++; else if (Math.abs(ps[k] - p) <= 0.02) below += 0.5; }
    const q = cnt ? below / cnt : 0.5;
    lanes[i] = Math.max(0, Math.min(keys - 1, Math.round(q * (keys - 1))));
  }
  return lanes;
}
function median(a) { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; }

function makeEnvSampler(env) {
  const { data, rate } = env; const t0 = env.t0 || 0;
  return {
    peak(t, w) {
      const a = Math.max(0, Math.floor((t - w - t0) * rate)); const b = Math.min(data.length - 1, Math.ceil((t + w - t0) * rate));
      let m = 0; for (let i = a; i <= b; i++) if (data[i] > m) m = data[i]; return m;
    },
    mean(t1, t2) {
      const a = Math.max(0, Math.floor((t1 - t0) * rate)); const b = Math.min(data.length - 1, Math.ceil((t2 - t0) * rate));
      let s = 0; let c = 0; for (let i = a; i <= b; i++) { s += data[i]; c++; } return c ? s / c : 0;
    },
  };
}
function sustainAfter(envAt, t, unit) {
  // 노트 뒤 한 박 동안 새 온셋이 약하면 "길게 끄는 소리"로 본다
  return envAt.mean(t + unit * 0.2, t + unit * 1.2) < envAt.peak(t, 0.03) * 0.25;
}
function normalizeStrength(slots) {
  // 32칸 이동 창의 90% 분위수로 나눠 0~1.x 로
  const W = 32;
  const vals = slots.map((x) => x.s);
  for (let i = 0; i < slots.length; i++) {
    const a = Math.max(0, i - W); const b = Math.min(slots.length, i + W);
    const win = vals.slice(a, b).sort((p, q) => p - q);
    const ref = win[Math.floor(win.length * 0.9)] || 1e-9;
    slots[i].s = Math.min(1.5, vals[i] / ref);
  }
}
function patternStrength(slots, grid, rng) {
  // 소리 정보가 없을 때(유튜브): 2마디 리듬 패턴을 만들어 4마디마다 바꿔 가며 반복
  const barLen = grid * 4; const patterns = [];
  for (let p = 0; p < 8; p++) {
    const pat = []; for (let i = 0; i < barLen * 2; i++) pat.push(rng());
    patterns.push(pat);
  }
  for (const x of slots) {
    const bar = Math.floor(x.k / barLen); const pat = patterns[(bar >> 2) % patterns.length];
    x.s = pat[((x.k % (barLen * 2)) + barLen * 2) % (barLen * 2)];
  }
}
