// 악기별 채보 시험: 구조 있는 합성곡(A A B B A B 악절 반복, 라이브 함성 전후)으로
//  - 노트가 실제 소리(킥·스네어·하이햇·보컬 시작)에 얼마나 맞는지(정밀도), 실제 타격을 얼마나 덮는지(재현율)
//  - 역할 레인(킥=왼쪽 끝, 스네어=오른쪽 끝, 보컬=가운데)이 맞는 소리에 놓였는지
//  - 같은 악절이 반복될 때 같은 노트 모양이 나오는지
//  - 옛 방식(한 덩어리 세기 + 마디당 개수)과 비교
import { synthLive } from './synth.mjs';
import { analyzeSamples } from '../../src/engine/analyze.js';
import { buildCustomChart } from '../../src/engine/chart.js';
const TOL = 0.035;
const near = (arr, t) => arr.some((u) => Math.abs(u - t) <= TOL);
function evalChart(ch, truth, keys) {
  const mel = truth.melody.map((m) => m.t); const all = [...truth.kicks, ...truth.snares, ...truth.hats, ...mel];
  const n = ch.notes; const inM = n.filter((x) => x.time >= truth.musicStart - 0.05 && x.time <= truth.musicEnd + 0.05);
  const r = { notes: n.length, outside: n.length - inM.length, prec: +(n.filter((x) => near(all, x.time)).length / Math.max(1, n.length)).toFixed(3) };
  const main = [...truth.kicks, ...truth.snares, ...mel]; r.precMain = +(n.filter((x) => near(main, x.time)).length / Math.max(1, n.length)).toFixed(3);
  const cov = (arr) => +(arr.filter((t) => n.some((x) => Math.abs(x.time - t) <= TOL)).length / Math.max(1, arr.length)).toFixed(3);
  r.recKick = cov(truth.kicks); r.recSnare = cov(truth.snares); r.recMel = cov(mel); r.recMelOn8 = cov(truth.melody.filter((m) => { const b = (m.t - truth.firstBeat) / (60 / truth.bpm) * 2; return Math.abs(b - Math.round(b)) < 0.05; }).map((m) => m.t));
  // 노트 출처가 맞는 소리인지
  const typed = { kick: truth.kicks, snare: truth.snares, hat: truth.hats, vocal: mel };
  const by = {}; for (const x of n) { if (!x.src) continue; const s = x.src.replace('*', ''); by[s] = by[s] || [0, 0]; by[s][1]++; if (near(typed[s], x.time)) by[s][0]++; }
  r.srcPrec = Object.fromEntries(Object.entries(by).map(([k, [a, b]]) => [k, `${a}/${b}`]));
  // 반복 악절 일치
  const spb = 60 / truth.bpm; const bars = truth.bars;
  const pat = (b) => n.filter((x) => x.time >= b.t - 0.01 && x.time < b.t + 4 * spb - 0.01).map((x) => `${Math.round((x.time - b.t) / spb * 4)}:${x.lane}:${x.len}`).join(',');
  if (bars[0]?.id) {
    let same = 0, sameTot = 0, diffSame = 0, diffTot = 0;
    for (let i = 0; i < bars.length; i++) for (let j = 0; j < i; j++) {
      if (bars[i].t > truth.musicEnd - 4 * spb || bars[j].t < truth.musicStart + 0.5) continue;
      const pi = pat(bars[i]), pj = pat(bars[j]);
      if (bars[i].id === bars[j].id) { sameTot++; if (pi === pj) same++; } else { diffTot++; if (pi && pi === pj) diffSame++; }
    }
    r.repeatSame = `${same}/${sameTot}`; r.diffSame = `${diffSame}/${diffTot}`;
  }
  return r;
}
for (const c of [{ bpm: 146, structured: true, seed: 3 }, { bpm: 104, structured: true, seed: 5 }, { bpm: 128, structured: true, seed: 9, breakdown: [20, 28] }]) {
  const { x, sr, truth } = synthLive(c);
  const a = analyzeSamples(x, sr);
  console.log(`\n=== ${c.bpm} BPM (추정 ${a.bpm.toFixed(1)}) ${c.breakdown ? '중간 드럼 빠짐' : ''}`);
  for (const keys of [5]) for (const d of ['easy', 'normal', 'hard']) {
    const args = { bpm: a.bpm, firstBeat: a.firstBeat, lengthSec: x.length / sr, difficulty: d, keys, seed: 1 };
    const nw = evalChart(buildCustomChart({ ...args, env: a.env }), truth, keys);
    const old = evalChart(buildCustomChart({ ...args, env: { ...a.env, kick: null } }), truth, keys);
    console.log(d.padEnd(6), 'NEW', JSON.stringify(nw));
    console.log(''.padEnd(6), 'OLD', JSON.stringify(old));
  }
}
