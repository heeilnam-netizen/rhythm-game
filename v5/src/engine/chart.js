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
  pick(t, { want = null, dir = 0, simulNow = 0, avoid = [] } = {}) {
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
    for (let k = 1; k < this.keys; k++) {
      if (dir < 0) order.push(target - k, target + k);
      else order.push(target + k, target - k);
    }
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

const DENSITY = { easy: 1.05, normal: 1.85, hard: 3.2 }; // 초당 노트(120BPM 기준)
const GRID = { easy: 2, normal: 2, hard: 4 }; // 한 박을 몇 칸으로
const CHORD_P = { easy: 0, normal: 0.04, hard: 0.12 };
const LONG_P = { easy: 0.08, normal: 0.12, hard: 0.12 };
const MINJACK = { easy: 0.50, normal: 0.34, hard: 0.21 };
const SIMUL = { easy: 1, normal: 2, hard: 3 };

/**
 * 내 노래 채보: (BPM, 첫 박) 격자에 맞추고, 온셋 강도(env)가 있으면 강한 자리부터 고른다.
 * env: {data: Float32Array(0~), rate: 초당 프레임, t0: data[0]의 시각}  — 없으면(유튜브) 박자 패턴만으로.
 */
export function buildCustomChart({ bpm, firstBeat = 0, lengthSec, difficulty = 'normal', keys = 7, env = null, seed = 1, precomputedNotes = null }) {
  bpm = Math.max(40, Math.min(260, +bpm || 120));
  if (Array.isArray(precomputedNotes) && precomputedNotes.length) {
    return finalizeChart({ bpm, firstBeat, keys, difficulty, notes: precomputedNotes, lengthSec });
  }
  const spb = 60 / bpm;
  // 너무 빠르거나 느린 BPM 은 격자를 바꿔 손으로 칠 수 있게
  let beatScale = 1;
  if (bpm < 75) beatScale = 0.5; else if (bpm > 190) beatScale = 2; // 박 하나를 반/두 배로 본다
  const unit = spb * beatScale; // 채보 기준 박 길이(초)
  const grid = env ? (difficulty === 'easy' ? 2 : 4) : GRID[difficulty];
  const step = unit / grid;
  const rng = mulberry32(seed ^ hashStr(difficulty + keys));
  const startT = Math.max(1.5, firstBeat);
  let endT = Math.max(startT + 4, (lengthSec || 60) - 1.5);
  let musicSpans = null;
  if (env) {
    const activeEnd = detectMusicEnd(env, startT, endT);
    if (activeEnd > startT + 4) endT = Math.min(endT, activeEnd);
    // 라이브 영상: 곡 전후의 함성·박수·포즈·MC 구간은 박자에 맞는 소리가 없으므로 노트를 두지 않는다
    musicSpans = detectMusicSpans(env, bpm, firstBeat, startT, endT);
  }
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
    if (!inMusic(musicSpans, t)) continue;
    slots.push({ k, t, beat: (k * step) / spb, pos, metric, s: envAt ? envAt.peak(t, Math.min(0.045, step * 0.48)) : 0 });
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
    const intensity = envAt ? Math.max(0.25, Math.min(1.45, barEnergy[b] / medE)) : (0.85 + 0.3 * ((b >> 2) % 2));
    const want = Math.round(perBeat * 4 * (bar.length / barLen) * intensity);
    const ranked = bar.map((x, idx) => {
      const prevS = idx > 0 ? bar[idx - 1].s : 0;
      const nextS = idx + 1 < bar.length ? bar[idx + 1].s : 0;
      const isPeak = envAt && x.s >= 0.22 && x.s >= prevS && x.s >= nextS ? 0.35 : 0;
      // 강박(정박)에 실제 타격이 있으면 드럼 비트가 빠지지 않도록 우선권 부여
      const beatLock = envAt && x.pos === 0 && x.s >= 0.32 ? 0.45 : 0;
      return {
        x,
        score: envAt ? (x.s * 0.72 + x.metric * 0.28 + isPeak + beatLock + rng() * 0.015) : (x.metric * (0.3 + x.s) + rng() * 0.05),
      };
    }).sort((p, q) => q.score - p.score);
    let taken = 0;
    for (const { x } of ranked) {
      if (taken >= want) break;
      if (envAt && x.s < 0.18) continue; // 소리가 없는 자리(엔딩 포즈·간주 공백)에는 노트를 두지 않음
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
    const mel = melody ? melody[i] : null;
    const lane = placer.pick(x.t, mel ? { want: mel.lane, dir: mel.dir } : {});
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

// 멜로디에 맞춘 레인: 노트 자리의 주된 음높이를 앞뒤 8초 순위 + 직전 음과의 높낮이 윤곽으로 레인 번호 결정
function melodyLanes(env, chosen, keys) {
  if (!env || !env.pitch || !chosen.length) return null;
  const { pitch, rate } = env; const t0 = env.t0 || 0;
  const at = (t) => {
    const a = Math.max(0, Math.floor((t - 0.02 - t0) * rate)); const b = Math.min(pitch.length - 1, Math.ceil((t + 0.09 - t0) * rate));
    const v = []; for (let i = a; i <= b; i++) if (pitch[i] > 0) v.push(pitch[i]);
    return v.length ? median(v) : 0;
  };
  const ps = chosen.map((x) => at(x.t));
  if (ps.filter((p) => p > 0).length < chosen.length * 0.35) return null;
  const out = new Array(chosen.length);
  let j0 = 0; let j1 = 0;
  let prevP = 0; let prevLane = Math.floor(keys / 2);
  for (let i = 0; i < chosen.length; i++) {
    const t = chosen[i].t;
    while (chosen[j0].t < t - 8) j0++;
    while (j1 + 1 < chosen.length && chosen[j1 + 1].t <= t + 8) j1++;
    const p = ps[i];
    if (!p) { out[i] = null; continue; }
    let below = 0; let cnt = 0;
    for (let k = j0; k <= j1; k++) { if (!ps[k]) continue; cnt++; if (ps[k] < p - 0.02) below++; else if (Math.abs(ps[k] - p) <= 0.02) below += 0.5; }
    const q = cnt ? below / cnt : 0.5;
    let lane = Math.max(0, Math.min(keys - 1, Math.round(q * (keys - 1))));
    let dir = 0;
    if (prevP > 0) {
      const dp = p - prevP;
      const semi = dp * 12; // 반음 단위 차이
      if (Math.abs(semi) < 0.6) {
        dir = 0; lane = prevLane;
      } else {
        dir = semi > 0 ? 1 : -1;
        const stepLanes = Math.max(1, Math.min(3, Math.round(Math.abs(semi) / 2.5)));
        const byStep = Math.max(0, Math.min(keys - 1, prevLane + dir * stepLanes));
        lane = Math.round((byStep * 0.7) + (lane * 0.3));
        if (dir > 0 && lane <= prevLane) lane = Math.min(keys - 1, prevLane + 1);
        if (dir < 0 && lane >= prevLane) lane = Math.max(0, prevLane - 1);
      }
    }
    prevP = p; prevLane = lane;
    out[i] = { lane, dir };
  }
  // 반복되는 4음 멜로디 모티프에 일관된 손가락 패턴 적용
  const motifMap = new Map();
  for (let i = 0; i + 3 < chosen.length; i++) {
    if (!ps[i] || !ps[i + 1] || !ps[i + 2] || !ps[i + 3] || !out[i] || !out[i + 1] || !out[i + 2] || !out[i + 3]) continue;
    const step = (d) => Math.max(-2, Math.min(2, Math.round(d * 12 / 2)));
    const sig = `${step(ps[i + 1] - ps[i])},${step(ps[i + 2] - ps[i + 1])},${step(ps[i + 3] - ps[i + 2])}`;
    const saved = motifMap.get(sig);
    if (saved) {
      const base = out[i].lane;
      for (let k = 1; k <= 3; k++) {
        const target = Math.max(0, Math.min(keys - 1, base + saved[k]));
        out[i + k] = { lane: target, dir: Math.sign(target - out[i + k - 1].lane) };
      }
    } else {
      const b = out[i].lane;
      motifMap.set(sig, [0, out[i + 1].lane - b, out[i + 2].lane - b, out[i + 3].lane - b]);
    }
  }
  return out;
}
function median(a) { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; }

// 곡 끝(엔딩 포즈·박수·무음 구간) 직전의 실제 음악/멜로디 종료 시각을 찾는다.
/**
 * 박자에 맞는 소리가 이어지는 구간(음악)만 찾는다. [{start, end}] (없으면 null)
 * 창(3초)마다 "곡의 8분음표 격자 위치의 소리 세기"를 "격자를 엇갈리게 옮긴 위치"와 비교한다.
 * 음악은 격자 위에서 훨씬 세고(비율 > 1.3), 관객 함성·박수·말소리는 박자와 무관해 비율이 1 근처다.
 */
export function detectMusicSpans(env, bpm, firstBeat, startT, endT) {
  const { data, rate } = env; const t0 = env.t0 || 0;
  const spb = 60 / bpm; const step = spb / 2; // 8분음표
  const win = 3.0, hop = 0.25, half = Math.max(1, Math.round(0.012 * rate));
  const at = (t) => { const c = Math.round((t - t0) * rate); let m = 0; for (let i = c - half; i <= c + half; i++) if (i >= 0 && i < data.length && data[i] > m) m = data[i]; return m; };
  const gridScore = (a, b, shift) => { let s = 0, c = 0; let k = Math.ceil((a - firstBeat - shift) / step); for (let t = firstBeat + shift + k * step; t < b; t += step) { s += at(t); c++; } return c ? s / c : 0; };
  const ws = [];
  for (let c = startT; c <= endT; c += hop) {
    const a = c - win / 2, b = c + win / 2;
    const on = gridScore(a, b, 0);
    let off = 0; for (const f of [0.2, 0.4, 0.6, 0.8]) off += gridScore(a, b, f * step); off /= 4;
    ws.push({ t: c, on, ratio: on / (off + 1e-9) });
  }
  if (ws.length < 8) return null;
  const onSorted = ws.map((w) => w.on).sort((x, y) => x - y); const onMed = onSorted[Math.floor(onSorted.length * 0.6)] || 1e-9;
  const isMusic = ws.map((w) => w.ratio >= 1.3 && w.on >= onMed * 0.12);
  // 짧은 끊김(2초 미만)은 메우고, 짧은 음악 조각(2초 미만)은 버린다
  const fill = (arr, val, maxRun) => { let i = 0; while (i < arr.length) { if (arr[i] === val) { let j = i; while (j < arr.length && arr[j] === val) j++; if (i > 0 && j < arr.length && (j - i) * hop < maxRun) for (let k = i; k < j; k++) arr[k] = !val; i = j; } else i++; } };
  fill(isMusic, false, 2.0);
  fill(isMusic, true, 2.0);
  const spans = []; let i = 0;
  while (i < ws.length) { if (!isMusic[i]) { i++; continue; } let j = i; while (j < ws.length && isMusic[j]) j++;
    const s0 = ws[i].t - (i === 0 ? win / 2 : hop * 2), s1 = ws[j - 1].t + (j === ws.length ? win / 2 : hop * 2);
    if (s1 - s0 >= 4) spans.push({ start: Math.max(startT, s0), end: Math.min(endT, s1) }); i = j; }
  // 안쪽의 짧은 비음악 구간(8초 미만, 예: 드럼 빠진 브릿지)은 음악으로 본다
  for (let k = spans.length - 1; k > 0; k--) if (spans[k].start - spans[k - 1].end < 8) { spans[k - 1].end = spans[k].end; spans.splice(k, 1); }
  // 경계 다듬기: 창(3초) 때문에 넓게 잡힌 시작·끝을, 격자 위 소리가 실제로 이어지는 첫·마지막 박까지 좁힌다
  for (const sp of spans) {
    const pts = []; let k = Math.ceil((sp.start - firstBeat) / step); for (let t = firstBeat + k * step; t <= sp.end; t += step) pts.push({ t, v: at(t) });
    if (pts.length < 8) continue;
    const sorted = pts.map((p) => p.v).sort((x, y) => x - y); const thr = sorted[Math.floor(sorted.length * 0.5)] * 0.3;
    const strongRun = (i, dir) => { let c = 0; for (let j = 0; j < 4; j++) { const p = pts[i + dir * j]; if (p && p.v >= thr) c++; } return c >= 3; };
    let a = 0; while (a < pts.length - 4 && !(pts[a].v >= thr && strongRun(a, 1))) a++;
    let b = pts.length - 1; while (b > a + 4 && !(pts[b].v >= thr && strongRun(b, -1))) b--;
    sp.start = Math.max(sp.start, pts[a].t - step * 0.4); sp.end = Math.min(sp.end, pts[b].t + step * 0.4);
  }
  return spans.length ? spans : null;
}
export function inMusic(spans, t) { if (!spans) return true; for (const s of spans) if (t >= s.start && t <= s.end) return true; return false; }

function detectMusicEnd(env, startT, maxEndT) {
  const { data, melodyData, pitch, rate } = env;
  const t0 = env.t0 || 0;
  const winSec = 0.5;
  const step = Math.max(1, Math.round(rate * winSec));
  const wins = [];
  for (let i = 0; i < data.length; i += step) {
    const t = t0 + i / rate;
    if (t < startT || t > maxEndT) continue;
    const end = Math.min(data.length, i + step);
    let e = 0; let pCnt = 0;
    for (let j = i; j < end; j++) {
      const v = melodyData ? (0.4 * data[j] + 0.6 * melodyData[j]) : data[j];
      e += v;
      if (pitch && pitch[j] > 0) pCnt++;
    }
    const len = Math.max(1, end - i);
    wins.push({ t: t + winSec, e: e / len, hasPitch: pCnt >= len * 0.12 });
  }
  if (wins.length < 6) return maxEndT;
  const active = wins.map((w) => w.e).filter((e) => e > 0).sort((a, b) => a - b);
  const med = active[Math.floor(active.length * 0.5)] || 0;
  if (!med) return maxEndT;
  const thr = med * 0.15;
  let lastActive = wins.length - 1;
  while (lastActive > 0 && wins[lastActive].e < thr && !wins[lastActive].hasPitch) lastActive--;
  return Math.min(maxEndT, wins[lastActive].t + 0.35);
}

function makeEnvSampler(env) {
  const { data, melodyData, rate } = env; const t0 = env.t0 || 0;
  const val = (i) => melodyData ? (0.45 * data[i] + 0.55 * melodyData[i]) : data[i];
  return {
    peak(t, w) {
      const a = Math.max(0, Math.floor((t - w - t0) * rate)); const b = Math.min(data.length - 1, Math.ceil((t + w - t0) * rate));
      let m = 0; for (let i = a; i <= b; i++) { const v = val(i); if (v > m) m = v; } return m;
    },
    mean(t1, t2) {
      const a = Math.max(0, Math.floor((t1 - t0) * rate)); const b = Math.min(data.length - 1, Math.ceil((t2 - t0) * rate));
      let s = 0; let c = 0; for (let i = a; i <= b; i++) { s += val(i); c++; } return c ? s / c : 0;
    },
  };
}
function sustainAfter(envAt, t, unit) {
  // 노트 뒤 한 박 동안 새 온셋이 약하면 "길게 끄는 소리"로 본다
  return envAt.mean(t + unit * 0.2, t + unit * 1.2) < envAt.peak(t, 0.03) * 0.25;
}
function normalizeStrength(slots) {
  // 32칸 이동 창의 90% 분위수 + 전역 기준을 함께 사용해 조용한 구간 잡음 증폭 방지
  const W = 32;
  const vals = slots.map((x) => x.s);
  const sortedAll = [...vals].sort((p, q) => p - q);
  const globalFloor = (sortedAll[Math.floor(sortedAll.length * 0.85)] || 1e-9) * 0.35;
  for (let i = 0; i < slots.length; i++) {
    const a = Math.max(0, i - W); const b = Math.min(slots.length, i + W);
    const win = vals.slice(a, b).sort((p, q) => p - q);
    const ref = Math.max(globalFloor, win[Math.floor(win.length * 0.9)] || 1e-9);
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
