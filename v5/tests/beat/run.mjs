// 박자·구간 정확도 측정: node tests/beat/run.mjs
import { synthLive } from './synth.mjs';
import { analyzeSamples } from '../../src/engine/analyze.js';
import { buildCustomChart, detectMusicSpans } from '../../src/engine/chart.js';
const cases = [{ bpm: 146, seed: 7 }, { bpm: 146, seed: 21, firstBeatInMusic: 0.3 }, { bpm: 104, seed: 3 }, { bpm: 128, seed: 11, intro: 3, outro: 25 }, { bpm: 146, seed: 5, breakdown: [20, 28], crowdUnder: 0.08 }];
for (const c of cases) {
  const { x, sr, truth, total } = synthLive(c);
  const r = analyzeSamples(x, sr);
  const spb = 60 / truth.bpm;
  // 추정 박 격자와 실제 박의 위상 차(ms)
  const phaseErr = ((((r.firstBeat - truth.firstBeat) / (60 / r.bpm)) % 1 + 1.5) % 1 - 0.5) * (60 / r.bpm) * 1000;
  const out = { bpm: truth.bpm, estBpm: r.bpm, conf: r.confidence, phaseErrMs: +phaseErr.toFixed(1) };
  for (const diff of ['normal', 'hard']) {
    const ch = buildCustomChart({ bpm: r.bpm, firstBeat: r.firstBeat, lengthSec: total, difficulty: diff, keys: 7, env: r.env, seed: 1 });
    const ts = ch.notes.map((n) => n.time);
    const outside = ts.filter((t) => t < truth.musicStart - 0.2 || t > truth.musicEnd + 0.3).length;
    const drums = [...truth.kicks, ...truth.snares].sort((a, b) => a - b);
    const ev = [...drums, ...truth.melody.map((m) => m.t)].sort((a, b) => a - b);
    // 각 노트에서 가장 가까운 실제 소리(드럼 또는 멜로디) 까지 거리
    const d = ts.filter((t) => t >= truth.musicStart && t <= truth.musicEnd).map((t) => { let lo = 0, hi = ev.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ev[m] < t) lo = m; else hi = m; } return Math.min(Math.abs(ev[lo] - t), Math.abs(ev[hi] - t)) * 1000; });
    d.sort((a, b) => a - b);
    out[diff] = { notes: ts.length, first: ts[0]?.toFixed(2), last: ts[ts.length - 1]?.toFixed(2), outside, medMs: d[d.length >> 1]?.toFixed(1), p90Ms: d[Math.floor(d.length * 0.9)]?.toFixed(1), onSound30ms: (d.filter((v) => v <= 30).length / d.length * 100).toFixed(0) + '%' };
  }
  out.spans = (detectMusicSpans(r.env, r.bpm, r.firstBeat, 1.5, total - 1.5) || []).map((s) => s.start.toFixed(2) + '~' + s.end.toFixed(2)).join(',');
  out.notesInBreakdown = c.breakdown ? buildCustomChart({ bpm: r.bpm, firstBeat: r.firstBeat, lengthSec: total, difficulty: 'normal', keys: 7, env: r.env, seed: 1 }).notes.filter((n) => n.time > (c.intro ?? 6) + c.breakdown[0] && n.time < (c.intro ?? 6) + c.breakdown[1]).length : undefined;
  out.truth = `${truth.musicStart.toFixed(2)}~${truth.musicEnd.toFixed(2)} / total ${total}`;
  console.log(JSON.stringify(out));
}
