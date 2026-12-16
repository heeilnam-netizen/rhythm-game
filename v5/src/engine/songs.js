// [소유: 엔진 팀] 오리지널 3곡: 합성 음악(드럼·베이스·패드·멜로디) + 난이도별 채보 (DOM 없음)
// v4 의 3곡(네온 드라이브 124 / 미드나잇 스크래치 138 / 하이퍼 비트 158)과 음색·진행을 옮겨 오고,
// 길이를 44마디(약 67~85초)로 늘리고, 채보를 easy/normal/hard 로 나눴다.
// 채보는 멜로디를 따라간다: 멜로디 음 높이 → 레인, 멜로디 길게 끄는 음 → 롱노트.
import { mulberry32, finalizeChart, LanePlacer, TIER } from './chart.js';

const DEFS = [
  { id: 'neon', title: '네온 드라이브', artist: 'Stage Beat', bpm: 124, seed: 1234567, style: 'calm',
    levels: { easy: 3, normal: 5, hard: 8 }, nps: { easy: 2.6, normal: 3.8, hard: 5.3 }, desc: '느긋한 신스웨이브. 처음이라면 이 곡부터.' },
  { id: 'mid', title: '미드나잇 스크래치', artist: 'Stage Beat', bpm: 138, seed: 987654, style: 'groove',
    levels: { easy: 5, normal: 7, hard: 10 }, nps: { easy: 3.1, normal: 4.8, hard: 6.6 }, desc: '8비트 연타에 동시치기와 롱노트가 섞여요.' },
  { id: 'hyper', title: '하이퍼 비트', artist: 'Stage Beat', bpm: 158, seed: 555777, style: 'drive',
    levels: { easy: 6, normal: 9, hard: 12 }, nps: { easy: 3.9, normal: 6.4, hard: 8.6 }, desc: '16비트 폭풍. 손가락이 바빠져요.' },
];
// 구성: [이름, 마디 수, 세기(0~1)]
const FORM = [['intro', 2, 0], ['A', 8, 0.55], ['B', 8, 0.75], ['C', 8, 1], ['A2', 8, 0.6], ['C2', 8, 1], ['outro', 2, 0]];
const BARS = FORM.reduce((s, f) => s + f[1], 0);
const PROGS = { // A 마이너 기준 반음
  A: [{ root: 0, tones: [0, 3, 7] }, { root: -4, tones: [0, 4, 7] }, { root: 3, tones: [0, 4, 7] }, { root: -2, tones: [0, 4, 7] }],
  B: [{ root: -4, tones: [0, 4, 7] }, { root: -2, tones: [0, 4, 7] }, { root: -5, tones: [0, 3, 7] }, { root: 0, tones: [0, 3, 7] }],
};
const SCALE = [0, 2, 3, 5, 7, 8, 10]; // 자연 단음계
const STYLE = {
  calm: { q: 0.92, e: 0.6, s: 0.16, hold: 0.2 },
  groove: { q: 0.95, e: 0.78, s: 0.32, hold: 0.13 },
  drive: { q: 0.97, e: 0.78, s: 0.42, hold: 0.1 },
};

export const ORIGINAL_SONGS = DEFS.map((d) => ({
  id: d.id, title: d.title, artist: d.artist, bpm: d.bpm, level: d.levels.normal, levels: { ...d.levels },
  lengthSec: Math.round((BARS * 4 * 60) / d.bpm), difficulties: ['easy', 'normal', 'hard'], desc: d.desc,
}));

export function getSongDef(id) { return DEFS.find((d) => d.id === id) || null; }

const cache = new Map();
/** 곡의 음악(멜로디 포함)을 만든다. 결과: {bpm, spb, bars, melody:[{step, deg, dur, accent}], events:[{t, kind, ...}], lengthSec} */
export function composeSong(id) {
  if (cache.has(id)) return cache.get(id);
  const d = getSongDef(id); if (!d) throw new Error('unknown song ' + id);
  const rng = mulberry32(d.seed);
  const spb = 60 / d.bpm; const stepDur = spb / 4;
  const st = STYLE[d.style];
  const events = []; const melody = [];
  let bar = 0; const motifs = {};
  for (const [sec, nbars, power] of FORM) {
    const prog = sec.startsWith('B') ? PROGS.B : PROGS.A;
    if (power > 0 && !motifs[sec[0]]) motifs[sec[0]] = makeMotif(rng, st, power);
    for (let b = 0; b < nbars; b++, bar++) {
      const chord = prog[bar % 4];
      const barT = bar * 4 * spb;
      const rootFreq = 110 * Math.pow(2, chord.root / 12);
      events.push({ t: barT, kind: 'pad', dur: 4 * spb * 0.98, freqs: chord.tones.map((s) => 220 * Math.pow(2, (chord.root + s) / 12)) });
      for (let step = 0; step < 16; step++) {
        const t = (bar * 16 + step) * stepDur;
        const quiet = power === 0;
        if (step % 4 === 0 && !(sec === 'outro' && b === nbars - 1 && step > 0)) events.push({ t, kind: 'kick' });
        if (d.style === 'drive' && !quiet && (step === 7 || step === 14) && rng() < 0.6) events.push({ t, kind: 'kick' });
        if ((step === 4 || step === 12) && !(sec === 'intro' && b === 0)) events.push({ t, kind: 'snare' });
        if (step % 2 === 0) events.push({ t, kind: 'hat', open: step === 14 });
        else if (d.style !== 'calm' && !quiet) events.push({ t, kind: 'hat', open: false });
        if (step % 2 === 0) {
          const oct = (step === 6 || step === 10 || step === 14) ? 2 : 1;
          events.push({ t, kind: 'bass', freq: rootFreq * oct, dur: stepDur * 1.8 });
        }
      }
      if (power > 0) {
        // 2마디 모티프를 반복하되, 마디 4개마다 음 높이를 코드에 맞춰 옮기고 조금씩 바꾼다
        const motif = motifs[sec[0]];
        const half = motif[b % 2];
        for (const m of half) {
          if (rng() < 0.08 && m.step % 4 !== 0) continue; // 변주: 가끔 빠짐
          const deg = m.deg + (chord.root >= 0 ? 0 : 1) + (sec.endsWith('2') ? 1 : 0);
          const accent = m.step % 4 === 0 ? 1 : m.step % 2 === 0 ? 0.7 : 0.45;
          melody.push({ step: bar * 16 + m.step, deg, dur: m.dur, accent: accent * (0.7 + 0.3 * power) });
        }
      }
    }
  }
  for (const m of melody) {
    const semi = degToSemi(m.deg);
    events.push({ t: m.step * stepDur, kind: 'lead', freq: 440 * Math.pow(2, semi / 12), vol: 0.085, dur: Math.max(0.12, m.dur * stepDur * 0.9) });
  }
  events.sort((a, b) => a.t - b.t);
  const out = { id, bpm: d.bpm, spb, stepDur, bars: BARS, melody, events, lengthSec: BARS * 4 * spb };
  cache.set(id, out);
  return out;
}

function degToSemi(deg) { const o = Math.floor(deg / 7); const i = ((deg % 7) + 7) % 7; return SCALE[i] + 12 * o; }

function makeMotif(rng, st, power) {
  // 2마디짜리: [[{step(0~15), deg, dur}], [...]]
  const bars = [[], []];
  let deg = 2 + Math.floor(rng() * 3);
  for (let b = 0; b < 2; b++) {
    let holdUntil = -1;
    for (let s = 0; s < 16; s++) {
      if (s < holdUntil) continue;
      const p = s % 4 === 0 ? st.q : s % 2 === 0 ? st.e * (0.7 + 0.5 * power) : st.s * (0.6 + 0.6 * power);
      if (rng() >= p) continue;
      deg += [-2, -1, -1, 0, 1, 1, 2][Math.floor(rng() * 7)];
      deg = Math.max(0, Math.min(9, deg));
      let dur = s % 2 === 0 ? 2 : 1;
      if (s % 4 === 0 && rng() < st.hold) dur = (rng() < 0.4 && s <= 8) ? 8 : 4; // 길게 끄는 음
      if (b === 1 && s === 12 && rng() < 0.5) dur = 4; // 프레이즈 끝
      dur = Math.min(dur, 16 - s);
      bars[b].push({ step: s, deg, dur });
      holdUntil = s + (dur >= 4 ? dur : 0);
    }
  }
  return bars;
}

// 채보 규칙 단계(난이도 이름과 따로): 쉬움=normal 규칙, 보통=hard 규칙, 어려움=expert 규칙 (TIER)
const RULE = {
  easy: { keep: (m) => m.step % 4 === 0 || (m.step % 2 === 0 && m.accent > 0.6 && (m.step >> 1) % 4 === 3), longMin: 8, chord: 0, minJack: 0.40, simul: 1, maxNps: 2.2 },
  normal: { keep: (m) => m.step % 2 === 0, longMin: 4, chord: 0.12, minJack: 0.22, simul: 2, maxNps: 4.6 },
  hard: { keep: () => true, longMin: 4, chord: 0.24, minJack: 0.14, simul: 3, maxNps: 8.5 },
  expert: { keep: () => true, longMin: 4, chord: 0.42, minJack: 0.14, simul: 3, maxNps: 10 },
};

/** 오리지널 곡 채보 (박 단위). keys: 5|7 */
export function buildOriginalChart(id, difficulty = 'normal', keys = 7, { origPct = 100 } = {}) {
  const song = composeSong(id); const d = getSongDef(id);
  const tier = TIER[difficulty] || 'hard';
  const rule = RULE[tier];
  const rng = mulberry32(d.seed + keys * 7919 + difficulty.length * 31);
  let mel = song.melody.filter(rule.keep);
  if (keys === 5 && tier !== 'easy') {
    // 5건반은 덜 촘촘하게: 약박 16분 음을 덜어낸다 (G-21)
    mel = mel.filter((m) => !(m.step % 2 === 1 && rng() < 0.45) && !(tier === 'normal' && m.step % 4 === 2 && m.accent < 0.6 && rng() < 0.3));
  }
  // 마디마다 목표 밀도(초당 노트)를 넘으면 약한 음부터 덜어낸다
  // 관리자 설정 '기본 3곡 밀도'(보통·어려움): 노트 양을 % 로 조절
  const pct = difficulty === 'easy' ? 1 : Math.min(1.5, Math.max(0.5, (+origPct || 100) / 100));
  const cap = d.nps[difficulty] * pct * (keys === 5 ? 0.88 : 1) * 4 * song.spb;
  const byBar = new Map();
  for (const m of mel) { const b = m.step >> 4; if (!byBar.has(b)) byBar.set(b, []); byBar.get(b).push(m); }
  mel = [];
  for (const list of byBar.values()) {
    const ranked = list.map((m) => ({ m, p: m.accent + (m.step % 4 === 0 ? 0.5 : 0) + (m.dur >= 4 ? 0.3 : 0) + rng() * 0.1 })).sort((a, b) => b.p - a.p);
    const n = Math.max(1, Math.round(cap * (0.9 + rng() * 0.2)));
    mel.push(...ranked.slice(0, n).map((x) => x.m));
  }
  mel.sort((a, b) => a.step - b.step);
  const placer = new LanePlacer(keys, { minJackSec: rule.minJack, maxSimul: Math.max(rule.simul, 1) + (rule.simul === 1 ? 1 : 0), rng });
  const notes = [];
  const spb = song.spb; const stepDur = song.stepDur;
  const lo = 0; const hi = 10;
  let holdBlock = -1;
  for (let i = 0; i < mel.length; i++) {
    const m = mel[i];
    const t = m.step * stepDur;
    if (tier === 'easy' && t < holdBlock) continue;
    let want = Math.round(((m.deg - lo) / (hi - lo)) * (keys - 1));
    let len = 0;
    if (m.dur >= rule.longMin && m.step % 4 === 0) len = Math.min(m.dur, 8) / 4; // 박
    const lane = placer.pick(t, { want });
    if (lane < 0) continue;
    const end = len ? t + len * spb : 0;
    placer.commit(lane, t, end, spb);
    notes.push({ beat: m.step / 4, lane, len });
    if (tier === 'easy' && len) holdBlock = end + spb * 0.5;
    if (rule.chord && !len && m.step % (tier === 'expert' ? 4 : 8) === 0 && rng() < rule.chord) {
      const l2 = placer.pick(t, { want: lane + (lane < keys / 2 ? 2 : -2), simulNow: 1, avoid: [lane, lane - 1, lane + 1] });
      if (l2 >= 0) { placer.commit(l2, t, 0, spb); notes.push({ beat: m.step / 4, lane: l2, len: 0 }); placer.cur = lane; }
    }
  }
  return finalizeChart({ bpm: song.bpm, firstBeat: 0, keys, difficulty, notes, lengthSec: song.lengthSec,
    extra: { songId: id, events: song.events, title: d.title } });
}
