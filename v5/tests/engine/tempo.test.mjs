// 빠르기 착각·후보 고르기·소리 없는 노트: node tests/engine/tempo.test.mjs
import assert from 'node:assert/strict';
import { analyzeEnvelope } from '../../src/engine/analyze.js';
import { buildCustomChart } from '../../src/engine/chart.js';
const R = 200;
const hit = (a, t, v) => { for (let j = -2; j <= 2; j++) { const i = Math.round(t * R) + j; if (i >= 0 && i < a.length) a[i] = Math.max(a[i], v * (1 - Math.abs(j) * 0.3)); } };
const err = (fb, truth, P) => { let d = ((fb - truth) / P) % 1; if (d > 0.5) d -= 1; if (d < -0.5) d += 1; return Math.abs(d * P); };
// 1) 8분음표가 고르게 센 곡: 4분의 3·3분의 2 로 착각하지 않거나, 헷갈리면 진짜 빠르기가 고르기 안에 있어야 함
for (const [bpm, half] of [[128, 1], [128, 0.6], [128, 0.3], [112, 0.9], [100, 1], [132, 0.5]]) {
  const P = 60 / bpm; const data = new Float32Array(R * 90);
  for (let k = 0; 0.4 + k * P < 89; k++) { hit(data, 0.4 + k * P, 1); hit(data, 0.4 + (k + 0.5) * P, half); }
  const r = analyzeEnvelope({ data, rate: R, t0: 0 }, 90);
  const opts = r.choices || [{ bpm: r.bpm, firstBeat: r.firstBeat }];
  assert.ok(opts.length === 1 || opts.length === 2);
  assert.deepEqual([opts[0].bpm, opts[0].firstBeat], [r.bpm, r.firstBeat]);
  const ok = opts.find((c) => Math.abs(c.bpm - bpm) < 0.3);
  assert.ok(ok, `${bpm}(반박 ${half}) → ${JSON.stringify(opts)}`);
  for (const c of r.beats) if (Math.abs(c.bpm - bpm) < 0.3) assert.ok(err(c.firstBeat, 0.4, P / 2) < 0.012, '첫 박 ' + JSON.stringify(c));
}
// 2) 셋잇단 곡(6/8)은 사람이 고를 수 있게 두 후보를 내어야 함
{ const P = 60 / 85; const data = new Float32Array(R * 90); for (let k = 0; 0.4 + k * P < 89; k++) for (const f of [0, 1 / 3, 2 / 3]) hit(data, 0.4 + (k + f) * P, f ? 0.9 : 1);
  const r = analyzeEnvelope({ data, rate: R, t0: 0 }, 90); assert.equal(r.choices?.length, 2); assert.ok(r.choices.some((c) => Math.abs(c.bpm - 85) < 0.3), JSON.stringify(r.choices)); }
// 3) 뚜렷한 곡은 묻지 않음
{ const P = 60 / 120; const data = new Float32Array(R * 90); for (let k = 0; 0.4 + k * P < 89; k++) hit(data, 0.4 + k * P, 1);
  const r = analyzeEnvelope({ data, rate: R, t0: 0 }, 90); assert.ok(Math.abs(r.bpm - 120) < 0.2); assert.equal(r.choices, null); }
// 4) 음높이만 바뀌고 소리가 시작되지 않는 박에는 노트가 없어야 함(앞 구간을 복사할 때도)
{ const E = 40; const P = 0.5; const n = E * 80; const z = () => new Float32Array(n); const env = { data: z(), melodyData: z(), kick: z(), snare: z(), hat: z(), pitch: z(), rate: E, t0: 0 };
  const silent = new Set(); for (let k = 0; k * P < 78; k++) { const i = Math.round(k * P * E);
    for (let j = 0; j < P * E; j++) if (i + j < n) env.pitch[i + j] = 8 + (k % 4) * 0.2;
    if (k % 8 === 5 || (k > 64 && k % 8 === 6)) { silent.add(k); continue; } env.data[i] = 1; env.melodyData[i] = 1; env[k % 2 ? 'snare' : 'kick'][i] = 1; }
  for (const difficulty of ['easy', 'normal', 'hard']) { const c = buildCustomChart({ bpm: 120, firstBeat: 0, lengthSec: 80, difficulty, keys: 5, env, seed: 3 });
    assert.ok(c.notes.length > 20, difficulty + c.notes.length); for (const x of c.notes) assert.ok(!silent.has(Math.round(x.time / P * 2) / 2), `${difficulty} ${x.time}`); } }
console.log('빠르기·소리 없는 노트: 모두 통과');
