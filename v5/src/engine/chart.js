// [소유: 엔진 팀] 박(beat) 단위 채보 모델 + 내 노래 채보 생성 + 검사 도구 (DOM 없음)
//
// 노트: {beat, lane, len}  — beat 는 첫 박(firstBeat, 초)부터 센 박 수(분수 가능), len 은 롱노트 길이(박, 0=일반).
// 시각은 언제나 time = firstBeat + beat * 60/bpm 로 계산한다. (오프셋을 두 번 더하는 문제가 구조적으로 없음)

export const DIFFS = ['easy', 'normal', 'hard'];
/** 난이도 이름 → 채보 규칙 단계. 예전보다 한 단계씩 어렵게: 쉬움=예전 보통, 보통=예전 어려움, 어려움=새 단계(expert) */
export const TIER = { easy: 'normal', normal: 'hard', hard: 'expert' };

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
    return { beat: n.beat, lane: n.lane, len: n.len || 0, time, end: n.len ? firstBeat + (n.beat + n.len) * spb : 0, ...(n.src ? { src: n.src } : {}) };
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

const DENSITY = { easy: 1.05, normal: 1.85, hard: 3.2, expert: 4.6 }; // 초당 노트(120BPM 기준)
const GRID = { easy: 2, normal: 2, hard: 4, expert: 4 }; // 한 박을 몇 칸으로
const CHORD_P = { easy: 0, normal: 0.04, hard: 0.12, expert: 0.22 };
const LONG_P = { easy: 0.08, normal: 0.12, hard: 0.12, expert: 0.1 };
const MINJACK = { easy: 0.50, normal: 0.34, hard: 0.21, expert: 0.16 };
const SIMUL = { easy: 1, normal: 2, hard: 3, expert: 3 };

/**
 * 내 노래 채보: (BPM, 첫 박) 격자에 맞추고, 온셋 강도(env)가 있으면 강한 자리부터 고른다.
 * env: {data: Float32Array(0~), rate: 초당 프레임, t0: data[0]의 시각}  — 없으면(유튜브) 박자 패턴만으로.
 */
export function buildCustomChart({ bpm, firstBeat = 0, lengthSec, difficulty = 'normal', keys = 7, env = null, seed = 1, precomputedNotes = null, hardStyle = 1, diffCfg = null }) {
  bpm = Math.max(40, Math.min(260, +bpm || 120));
  if (Array.isArray(precomputedNotes) && precomputedNotes.length) {
    return finalizeChart({ bpm, firstBeat, keys, difficulty, notes: precomputedNotes, lengthSec });
  }
  const label = difficulty; difficulty = TIER[label] || 'hard';   // 아래는 규칙 단계로 계산, 결과에는 원래 이름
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
  // 악기별 분리 정보가 있으면(새 분석) 실제 드럼·보컬 타격으로 채보
  if (env && env.kick && env.snare && env.pitch) {
    return buildStreamChart({ bpm, firstBeat, lengthSec, difficulty, label, keys, env, rng, musicSpans, startT, endT, unit, beatScale, hardStyle, diffCfg });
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
  const placer = new LanePlacer(keys, { minJackSec: Math.max(MINJACK[difficulty], step * 0.99), maxSimul: SIMUL[difficulty] - (keys === 5 && (difficulty === 'hard' || difficulty === 'expert') ? 1 : 0), rng });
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
  return finalizeChart({ bpm, firstBeat, keys, difficulty: label, notes, lengthSec });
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

// ───────── 악기별 채보 (정박 위주 + 반복 구간 같은 건반)
// 1) 모든 난이도: 노트는 '박'(4분음표 자리)에만. 난이도 차이 = 한 마디 노트 수·동시치기·롱노트
// 2) 어려움은 관리자가 고른 방식(hardStyle): 1 반박(8분) 허용, 2 동시치기 많이, 3 둘 다
// 3) 같은 노래 구간(후렴 등)이 다시 나오면 4마디를 통째로(없으면 1마디 단위로) 앞의 건반 그대로 복사
// 4) 같은 데이터면 언제나 같은 채보 (난수도 고정 씨앗)
const STREAM_CFG = {
  // perBar: 한 마디(4박) 최대 노트 수(120~150BPM 기준), chord: 동시치기 허용 기준 세기(9=없음)
  easy: { perBar: 2, chord: 9, hat: false, longMinBeats: 1.0, longP: 0.6, vocalW: 1.3, minGapBeats: 2 },
  normal: { perBar: 3, chord: 1.15, hat: false, longMinBeats: 1.0, longP: 0.45, vocalW: 1.25, minGapBeats: 1 },
  hard: { perBar: 4, chord: 0.95, hat: true, longMinBeats: 1.0, longP: 0.4, vocalW: 1.2, minGapBeats: 1 },
  expert: { perBar: 4, chord: 0.8, hat: true, longMinBeats: 1.0, longP: 0.3, vocalW: 1.2, minGapBeats: 1 },
};
// 어려움 방식별 덧붙임: halves = 한 마디에 넣을 수 있는 반박 노트 수, chord/chordMax = 동시치기 기준·최대 개수
const HARD_STYLE = {
  1: { halves: 2, chord: 0.95, chordMax: 2 },
  2: { halves: 0, chord: 0.8, chordMax: 3 },
  3: { halves: 2, chord: 0.85, chordMax: 3 },
};
// 그 자리에서 실제로 소리가 시작되는지: 앞뒤 1초 평균보다 이만큼은 세야 노트를 둠(음높이만 바뀐 자리·옆 칸 소리·복사한 자리의 엉뚱한 노트 막기)
// 원본 12곡으로 잰 값: 진짜 소리 95% 유지, 소리 없는 자리 73% 제거
const SOUND_MIN = 1.15;
const VOICE_MIN = 1.6; // 방법 C: 목소리 시작으로 보는 기준(앞뒤 1초 평균의 배수)
const STREAM_THR = { kick: 0.36, snare: 0.36, hat: 0.5, vocal: 0.32 };
export function roleLanes(keys) {
  const last = keys - 1;
  const vocal = []; for (let l = 1; l < last; l++) vocal.push(l);
  return { kick: 0, snare: last, hat: last - 1, vocal };
}
/** 레인이 어느 손 쪽인지: 'L' 왼쪽, 'R' 오른쪽, 'C' 가운데(아무 손) */
export function laneSide(lane, keys) { const c = (keys - 1) / 2; return lane < c ? 'L' : lane > c ? 'R' : 'C'; }

/** 휴대폰을 양손에 들고 엄지 두 개로 같이 누를 수 있는 두 건반인지: 하나는 왼쪽, 하나는 오른쪽(가운데는 아무 엄지), 바로 붙은 건반은 제외 */
export function thumbsOk(a, b, keys) {
  const lo = Math.min(a, b); const hi = Math.max(a, b);
  return hi - lo >= 2 && laneSide(lo, keys) !== 'R' && laneSide(hi, keys) !== 'L';
}

// 레인 고르기 도우미: 같은 레인 너무 빨리 연타 금지 + 동시에 누르는 개수 제한(롱노트 누르는 중 포함)
class HandPlacer {
  constructor(keys, minJackSec, maxSimul, thumbs = false) { this.thumbs = thumbs; this.keys = keys; this.minJack = minJackSec; this.maxSimul = maxSimul; this.freeAt = new Array(keys).fill(-1e9); this.holds = []; this.now = []; this.nowT = -1; }
  _at(t) { if (Math.abs(t - this.nowT) > 1e-6) { this.nowT = t; this.now = []; } return this.now; }
  ok(lane, t) {
    if (lane < 0 || lane >= this.keys || this.freeAt[lane] > t + 1e-6) return false;
    const act = [...this._at(t), ...this.holds.filter((h) => h.s < t - 1e-6 && h.e > t - 1e-3)];
    if (act.some((a) => a.lane === lane)) return false;
    if (this.thumbs && act.some((a) => !thumbsOk(a.lane, lane, this.keys))) return false; // 롱노트를 누르는 중에 치는 것도 포함
    return act.length < this.maxSimul;
  }
  pick(t, want, avoid = []) {
    const order = [want]; for (let k = 1; k < this.keys; k++) order.push(want + k, want - k);
    for (const l of order) { if (avoid.includes(l)) continue; if (this.ok(l, t)) return l; }
    return -1;
  }
  commit(lane, t, endT, unit) {
    this._at(t).push({ lane, e: endT > t ? endT : t });
    if (endT > t) { this.holds.push({ lane, s: t, e: endT }); this.freeAt[lane] = endT + Math.max(this.minJack, unit * 0.5); }
    else this.freeAt[lane] = t + this.minJack;
    if (this.holds.length > 8) this.holds = this.holds.filter((h) => h.e > t - 1);
  }
}

function buildStreamChart({ bpm, firstBeat, lengthSec, difficulty, label = difficulty, keys, env, rng, musicSpans, startT, endT, unit, beatScale, hardStyle = 1, diffCfg = null }) {
  const cfg = { ...(STREAM_CFG[difficulty] || STREAM_CFG.normal), halves: 0, chordMax: difficulty === 'easy' ? 1 : 2 };
  // 관리자 방식(1·2·3)은 보통(hard 단계)·어려움(expert 단계)에 적용. 어려움은 그 위에 반박·동시치기를 더함
  if (difficulty === 'hard' || difficulty === 'expert') Object.assign(cfg, HARD_STYLE[hardStyle] || HARD_STYLE[1]);
  if (difficulty === 'expert') { cfg.halves = (cfg.halves || 0) + 2; cfg.chordMax = 3; cfg.chord = Math.max(0.6, cfg.chord - 0.15); cfg.halfThr = 1.35; }
  // 관리자가 보통·어려움을 항목별로 정해 두었으면 그것을 씀 (chartconfig.js DIFF_FIELDS)
  if (diffCfg && label !== 'easy') {
    const lv = [9, 1.15, 0.95, 0.8, 0.65][Math.max(0, Math.min(4, +diffCfg.chordLv || 0))];
    Object.assign(cfg, { perBar: +diffCfg.perBar || 4, halves: +diffCfg.halves || 0, chordMax: Math.max(1, +diffCfg.chordMax || 1), chord: lv, hat: !!diffCfg.hat, longP: (+diffCfg.longP || 0) / 100, minGapBeats: 1, halfThr: (+diffCfg.halves || 0) > 2 ? 1.35 : 1.8 });
    if (cfg.chordMax <= 1) cfg.chord = 9;
  }
  if (cfg.halves) cfg.minGapBeats = 0.5;
  const spb = 60 / bpm; const step = unit / 4; const R = env.rate; const t0 = env.t0 || 0;
  const idx = (t) => Math.round((t - t0) * R);
  const peak = (arr, t, w) => { const a = Math.max(0, idx(t - w)); const b = Math.min(arr.length - 1, idx(t + w)); let m = 0; for (let i = a; i <= b; i++) if (arr[i] > m) m = arr[i]; return m; };
  const pitchMed = (t1, t2) => { const a = Math.max(0, idx(t1)); const b = Math.min(env.pitch.length - 1, idx(t2)); const v = []; for (let i = a; i <= b; i++) if (env.pitch[i] > 0) v.push(env.pitch[i]); return v.length >= Math.max(1, (b - a + 1) * 0.4) ? median(v) : 0; };
  const w = Math.min(0.035, step * 0.45);
  const mel = env.melodyData || env.data;
  const cum = new Float64Array(env.data.length + 1); for (let i = 0; i < env.data.length; i++) cum[i + 1] = cum[i] + env.data[i];
  const avg = (t1, t2) => { const a = Math.max(0, idx(t1)); const b = Math.min(env.data.length, idx(t2)); return b > a ? (cum[b] - cum[a]) / (b - a) : 0; };
  const sounds = (t) => peak(env.data, t, w) >= SOUND_MIN * avg(t - 1, t + 1) && avg(t - 1, t + 1) > 0;
  // 방법 C(env.ai): melodyData 가 '목소리(없으면 멜로디 악기)만의 시작 세기'라서 음높이 변화로 짐작하지 않고 그대로 믿음
  const ai = !!env.ai;
  const cumM = new Float64Array(ai ? mel.length + 1 : 1); if (ai) for (let i = 0; i < mel.length; i++) cumM[i + 1] = cumM[i] + mel[i];
  const avgM = (t1, t2) => { const a = Math.max(0, idx(t1)); const b = Math.min(mel.length, idx(t2)); return b > a ? (cumM[b] - cumM[a]) / (b - a) : 0; };
  const floorM = ai ? (cumM[mel.length] / Math.max(1, mel.length)) * 0.8 : 0;
  const sings = (t) => ai && peak(mel, t, w) >= Math.max(floorM, VOICE_MIN * avgM(t - 1, t + 1));
  if (ai && label === 'hard' && step >= 0.1) cfg.quarters = 2; // 반의반박(16분) 노트: 어려움에서만, 너무 빠른 곡은 제외
  const tempo = bpm * beatScale; // 1분당 '채보 박' 수
  const perBar = Math.max(1, Math.round(cfg.perBar * (tempo > 165 ? 0.75 : tempo < 90 ? 1.25 : 1) * (difficulty === 'expert' && tempo > 165 ? 4 / 3 : 1)));

  // 1) 16분 칸마다 악기별 세기(반복 찾기용) → 박마다 이벤트(노트 후보)
  const k0 = Math.ceil((startT - firstBeat) / step - 1e-9); const k1 = Math.floor((endT - firstBeat) / step + 1e-9);
  const sub = new Map();
  const all = [];
  for (let k = k0; k <= k1; k++) {
    const t = firstBeat + k * step;
    const pb = pitchMed(t - 0.09, t - 0.02); const pa = pitchMed(t + 0.02, t + 0.09);
    const change = pa > 0 ? (pb > 0 ? Math.min(1, Math.abs(pa - pb) / 0.07) : 1) : 0;
    const x = { k, t, inM: inMusic(musicSpans, t), on: sounds(t) || sings(t), sing: sings(t), kick: peak(env.kick, t, w), snare: peak(env.snare, t, w), hat: env.hat ? peak(env.hat, t, w) : 0, melR: peak(mel, t, w), pitch: pa, change };
    sub.set(k, x); all.push(x);
  }
  if (!all.length) return finalizeChart({ bpm, firstBeat, keys, difficulty: label, notes: [], lengthSec });
  const norm = (key) => { const v = all.filter((x) => x.inM).map((x) => x[key]).filter((x) => x > 0).sort((a, b) => a - b); const q = v.length ? v[Math.floor(v.length * 0.9)] : 1; const d = q > 1e-9 ? q : 1; for (const x of all) x[key] = Math.min(2, x[key] / d); };
  ['kick', 'snare', 'hat', 'melR'].forEach(norm);
  for (const x of all) {
    const drumHit = Math.max(x.kick, x.snare, x.hat) > 0.55;
    if (drumHit && x.change > 0) {
      const pb = pitchMed(x.t - 0.09, x.t - 0.02); const pLate = pitchMed(x.t + 0.1, x.t + 0.17);
      if (x.pitch < 7.6 || (pb > 0 && pLate > 0 && Math.abs(pLate - pb) < 0.03)) x.change = 0;
    }
    if (ai) { x.vocal = x.sing ? 0.35 + 0.65 * Math.min(1.5, x.melR) : 0; continue; }
    x.vocal = x.pitch > 0 ? 0.6 * x.change + 0.4 * Math.min(1.5, x.melR) * (drumHit && x.change < 0.5 ? 0.25 : 1) : 0;
  }
  // 박(4분) 단위: 박 자리와 바로 옆 16분(살짝 이르거나 늦은 소리)까지 봄
  const beats = [];
  const bk0 = Math.ceil(k0 / 4); const bk1 = Math.floor(k1 / 4);
  const types = cfg.hat ? ['kick', 'snare', 'vocal', 'hat'] : ['kick', 'snare', 'vocal'];
  const weight = { kick: 0.95, snare: 0.9, vocal: cfg.vocalW, hat: 0.5 };
  for (let bi = bk0; bi <= bk1; bi++) {
    const x = sub.get(bi * 4); if (!x) continue;
    // 소리가 없는 박은 후보(ev)를 비워 둠. 지문(f)은 반복 찾기에 필요해서 남김
    const near = ai ? [x] : [sub.get(bi * 4 - 1), x, sub.get(bi * 4 + 1)].filter(Boolean);
    const b = { bi, t: x.t, inM: x.inM, pitch: x.pitch || pitchMed(x.t, x.t + unit * 0.5), ev: [] };
    if (x.on) for (const ty of types) {
      const v = Math.max(x[ty], ...near.map((y) => y[ty] * 0.8));
      if (v < STREAM_THR[ty]) continue;
      b.ev.push({ type: ty, str: v, score: v * weight[ty] + rng() * 0.01 });
    }
    b.ev.sort((p, q) => q.score - p.score);
    // 반복 찾기용 지문: 16분 4칸 × (킥, 스네어, 보컬) + 박의 대표 음높이
    b.f = []; for (let j = 0; j < 4; j++) { const y = sub.get(bi * 4 + j); b.f.push(y ? y.kick : 0, y ? y.snare : 0, y ? y.vocal : 0); }
    b.pm = pitchMed(x.t, x.t + unit * 0.9);
    beats.push(b);
  }
  const byBi = new Map(beats.map((b) => [b.bi, b]));
  // 반박(8분) 자리: 실제 소리가 꽤 셀 때만 후보 (어려움 1·3 방식)
  const halves = new Map();
  if (cfg.halves) for (let bi = bk0; bi <= bk1; bi++) {
    const x = sub.get(bi * 4 + 2); if (!x || !x.inM || !x.on) continue;
    const near = ai ? [x] : [sub.get(bi * 4 + 1), x, sub.get(bi * 4 + 3)].filter(Boolean);
    const hb = { bi: bi + 0.5, t: x.t, inM: true, pitch: x.pitch || pitchMed(x.t, x.t + unit * 0.3), ev: [] };
    for (const ty of types) {
      const v = Math.max(x[ty], ...near.map((y) => y[ty] * 0.7));
      if (v < STREAM_THR[ty] * (cfg.halfThr || 1.8)) continue;
      hb.ev.push({ type: ty, str: v, score: v * weight[ty] + rng() * 0.01 });
    }
    if (hb.ev.length) { hb.ev.sort((p, q) => q.score - p.score); halves.set(bi + 0.5, hb); }
  }

  // 반의반박(16분) 자리: 방법 C 의 어려움에서, 목소리나 드럼이 뚜렷할 때만
  const quarters = new Map();
  if (cfg.quarters) for (let k = bk0 * 4; k <= bk1 * 4 + 3; k++) {
    if (k % 2 === 0) continue;
    const x = sub.get(k); if (!x || !x.inM || !x.on) continue;
    const q = { bi: k / 4, t: x.t, inM: true, pitch: x.pitch || pitchMed(x.t, x.t + unit * 0.2), ev: [] };
    for (const ty of types) if (ty !== 'hat' && x[ty] >= STREAM_THR[ty] * 2.2) q.ev.push({ type: ty, str: x[ty], score: x[ty] * weight[ty] + rng() * 0.01 });
    if (q.ev.length) { q.ev.sort((p, r) => r.score - p.score); quarters.set(k / 4, q); }
  }

  // 2) 구간 닮음 비교: n박짜리 두 구간. 드럼·보컬 모양 코사인 + 박마다 대표음의 '음이름' 차이(옥타브 오검출 무시)
  const segOf = (start, n) => { const arr = []; for (let i = 0; i < n; i++) { const b = byBi.get(start + i); if (!b || !b.inM) return null; arr.push(b); } return arr; };
  const simSeg = (A, B, cosMin, pcMax) => {
    let d = 0, na = 0, nb = 0;
    for (let i = 0; i < A.length; i++) for (let j = 0; j < A[i].f.length; j++) { d += A[i].f[j] * B[i].f[j]; na += A[i].f[j] ** 2; nb += B[i].f[j] ** 2; }
    const c = na < 1e-6 || nb < 1e-6 ? 0 : d / Math.sqrt(na * nb);
    if (c < cosMin) return 0;
    let pd = 0, pc = 0; for (let i = 0; i < A.length; i++) if (A[i].pm > 0 && B[i].pm > 0) { let x = Math.abs((A[i].pm - B[i].pm) * 12) % 12; x = Math.min(x, 12 - x); pd += x; pc++; }
    if (pc < Math.max(3, A.length * 0.4)) return c >= 0.95 ? 0.01 : 0;
    const dist = pd / pc; if (dist > pcMax) return 0;
    return (pcMax - dist) + c * 0.1; // 음이름이 가까울수록 높은 점수
  };
  // 마디 시작 위치(0~3박 밀기): 마디 단위 반복이 가장 많은 쪽
  const PH = 16;
  let bestO = 0; let bestRep = -1;
  for (let o = 0; o < 4; o++) {
    let rep = 0; const segs = [];
    for (let s0 = Math.floor((bk0 - o) / 4) * 4 + o; s0 <= bk1; s0 += 4) segs.push(segOf(s0, 4));
    for (let i = 0; i < segs.length; i++) { if (!segs[i]) continue; for (let j = 0; j < i - 0; j++) if (segs[j] && simSeg(segs[j], segs[i], 0.85, 1.0)) { rep++; break; } }
    if (rep > bestRep) { bestRep = rep; bestO = o; }
  }
  if (ai) bestO = 0; // 첫 박이 이미 마디의 첫 박으로 맞춰져 있음

  // 3) 채보: 4마디 구간씩. 앞의 닮은 구간이 있으면 통째 복사, 아니면 마디별(닮은 마디 복사 또는 새로 만들기)
  const lanes = roleLanes(keys);
  const placer = new HandPlacer(keys, Math.max(MINJACK[difficulty] * 0.75, unit * (cfg.halves ? 0.45 : 0.45)), cfg.chordMax, label !== 'easy' && cfg.chordMax === 2);
  const vocalHist = []; let prevVocal = null; let lastDrumLane = -1; let sameDrumRun = 0;
  const notes = [];
  const vocalLane = (t, pitch) => {
    while (vocalHist.length && vocalHist[0][0] < t - 8) vocalHist.shift();
    let below = 0; for (const [, p] of vocalHist) { if (p < pitch - 0.02) below++; else if (Math.abs(p - pitch) <= 0.02) below += 0.5; }
    const q = vocalHist.length ? below / vocalHist.length : 0.5;
    const pool = lanes.vocal; let lane = pool[Math.round(q * (pool.length - 1))];
    if (prevVocal) {
      const semi = (pitch - prevVocal.pitch) * 12; const pi = pool.indexOf(prevVocal.lane);
      if (Math.abs(semi) < 0.6 && pi >= 0) lane = prevVocal.lane;
      else if (pi >= 0) { const dir = semi > 0 ? 1 : -1; const j = Math.max(0, Math.min(pool.length - 1, pi + dir * Math.max(1, Math.min(2, Math.round(Math.abs(semi) / 3))))); lane = pool[j]; }
    }
    return lane;
  };
  const sustainBeats = (t, p0) => { let tt = t + 0.06; const tEnd = Math.min(endT - 0.2, t + unit * 2.2); while (tt < tEnd) { const p = pitchMed(tt, tt + 0.05); if (!p || Math.min(Math.abs(p - p0), Math.abs(Math.abs(p - p0) - 1)) > 0.06) break; tt += 0.05; } return (tt - t) / unit; };
  const place = (bi, lane, len, src) => {
    const t = firstBeat + bi * unit; const endTime = len ? t + len * unit : 0;
    if (!inMusic(musicSpans, t) || t > endT || (endTime && endTime > endT)) return false;
    if (!sub.get(Math.round(bi * 4))?.on) return false; // 앞 구간을 복사해 올 때도 여기서 소리가 나야 함
    if (!placer.ok(lane, t)) return false;
    placer.commit(lane, t, endTime, unit);
    notes.push({ beat: bi * beatScale, lane, len: len * beatScale, src });
    return true;
  };
  let lastBi = -1e9; let holdEndBi = -1e9;
  const makeBar = (bs, limitBi) => { // 마디(4박) 새로 만들기 → [{r, lane, len, src}]
    const out = [];
    const cand = []; for (let i = 0; i < 4; i++) { const b = byBi.get(bs + i); if (b && b.inM && b.ev.length) cand.push(b); }
    cand.sort((p, q) => (q.ev[0].score + ((q.bi - bestO) % 4 === 0 ? 0.15 : 0)) - (p.ev[0].score + ((p.bi - bestO) % 4 === 0 ? 0.15 : 0)));
    const chosen = [];
    for (const b of cand) {
      if (chosen.length >= perBar) break;
      if (chosen.some((c) => Math.abs(c.bi - b.bi) < cfg.minGapBeats) || b.bi - lastBi < cfg.minGapBeats || b.bi <= holdEndBi) continue;
      chosen.push(b);
    }
    if (cfg.halves) {
      const hc = []; for (let i = 0; i < 4; i++) { const h = halves.get(bs + i + 0.5); if (h) hc.push(h); }
      hc.sort((p, q) => q.ev[0].score - p.ev[0].score);
      let n = 0; for (const h of hc) { if (n >= cfg.halves) break; if (h.bi <= holdEndBi) continue; chosen.push(h); n++; }
    }
    if (cfg.quarters) {
      const qc = []; for (let i = 0; i < 4; i++) for (const f of [0.25, 0.75]) { const q = quarters.get(bs + i + f); if (q && q.bi > holdEndBi) qc.push(q); }
      qc.sort((p, q) => q.ev[0].score - p.ev[0].score);
      chosen.push(...qc.slice(0, cfg.quarters));
    }
    chosen.sort((p, q) => p.bi - q.bi);
    for (const b of chosen) {
      if (b.bi <= holdEndBi && difficulty === 'easy') continue;
      const evs = [b.ev[0]];
      for (const e of b.ev.slice(1)) { if (evs.length >= cfg.chordMax) break; if (e.type !== evs[0].type && e.str >= cfg.chord && b.ev[0].str >= cfg.chord) evs.push(e); }
      const used = [];
      for (const e of evs) {
        let want; let len = 0;
        if (e.type === 'vocal') {
          want = vocalLane(b.t, b.pitch || 7.5);
          const sb = sustainBeats(b.t, b.pitch);
          if (evs.length === 1 && Number.isInteger(b.bi) && sb >= cfg.longMinBeats && rng() < cfg.longP) len = Math.min(2, Math.floor(sb));
          if (len && b.bi + len > limitBi) len = 0; // 롱노트는 구간 밖으로 넘기지 않음(복사해도 안전하게)
        } else {
          want = lanes[e.type];
          if (want === lastDrumLane && sameDrumRun >= 2) want = e.type === 'kick' ? want + 1 : want - 1;
        }
        if (used.length) { // 동시치기: 이미 고른 레인과 너무 붙지 않게
          if (used.some((u) => Math.abs(u - want) < 2)) want = used[0] < keys / 2 ? Math.min(keys - 1, used[0] + 2 + used.length) : Math.max(0, used[0] - 2 - used.length);
        }
        const lane = placer.pick(b.t, want, used);
        if (lane < 0) continue;
        if (!place(b.bi, lane, len, e.type)) continue;
        if (e.type === 'vocal') { vocalHist.push([b.t, b.pitch]); prevVocal = { pitch: b.pitch, lane }; sameDrumRun = 0; lastDrumLane = -1; }
        else { sameDrumRun = lane === lastDrumLane ? sameDrumRun + 1 : 1; lastDrumLane = lane; }
        out.push({ r: b.bi - bs, lane, len, src: e.type });
        used.push(lane);
        lastBi = b.bi; if (len) holdEndBi = b.bi + len;
      }
    }
    return out;
  };
  // 이미 만든 노트(박 번호별) → 닮은 앞 구간을 찾아 그대로 복사
  const placedAt = new Map();
  const _place = place;
  const placeRec = (bi, lane, len, src) => { const ok = _place(bi, lane, len, src); if (ok) { if (!placedAt.has(bi)) placedAt.set(bi, []); placedAt.get(bi).push({ lane, len, src: src.replace('*', '') }); } return ok; };
  const copyRange = (from, to, n) => {
    const ks = [...placedAt.keys()].filter((k) => k >= from - 1e-9 && k < from + n - 1e-9).sort((a, b) => a - b);
    for (const k of ks) { const i = k - from; for (const x of placedAt.get(k)) {
      if (x.len && i + x.len > n) continue;
      if (placeRec(to + i, x.lane, x.len, x.src + '*')) { lastBi = to + i; if (x.len) holdEndBi = to + i + x.len; }
    } }
  };
  const findSrc = (s0, n, cosMin, pcMax) => {
    const B = segOf(s0, n); if (!B) return -1;
    let best = 0; let src = -1;
    for (let j = firstBar; j + n <= s0; j += 4) { const A = segOf(j, n); if (!A) continue; const sc = simSeg(A, B, cosMin, pcMax); if (sc > best) { best = sc; src = j; } }
    return src;
  };
  const firstBar = Math.floor((bk0 - bestO) / 4) * 4 + bestO;
  const _makeBar = makeBar;
  const makeBarRec = (bs, lim) => { const out = _makeBar(bs, lim); for (const n of out) { const bi = bs + n.r; if (!placedAt.has(bi)) placedAt.set(bi, []); placedAt.get(bi).push({ lane: n.lane, len: n.len, src: n.src }); } return out; };
  for (let s0 = firstBar; s0 <= bk1; s0 += PH) {
    const src = findSrc(s0, PH, 0.78, 1.5);
    if (src >= 0) { copyRange(src, s0, PH); continue; }
    for (let bs = s0; bs < s0 + PH && bs <= bk1; bs += 4) {
      const bsrc = findSrc(bs, 4, 0.85, 1.0);
      if (bsrc >= 0) copyRange(bsrc, bs, 4); else makeBarRec(bs, bs + 4);
    }
  }
  return finalizeChart({ bpm, firstBeat, keys, difficulty: label, notes, lengthSec });
}
