// 방법 C(AI) 연결: node tests/engine/ai.test.mjs (가짜 실행기 응답, AI 는 돌리지 않음)
import assert from 'node:assert/strict';
globalThis.location = { protocol: 'http:', hostname: 'localhost', search: '' };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 };
const A = await import('../../src/engine/analyze.js'); const { buildCustomChart } = await import('../../src/engine/chart.js');
const R = 200; const P = 60 / 128; const N = R * 90; const z = () => new Float32Array(N); const ch = { data: z(), melody: z(), pitch: z(), kick: z(), snare: z(), hat: z() };
const hit = (a, t, v = 1) => { for (let j = -2; j <= 2; j++) { const i = Math.round(t * R) + j; if (i >= 0 && i < N) a[i] = Math.max(a[i], v * (1 - Math.abs(j) * 0.3)); } };
const F = 0.5 + P * 2; const beats = []; const downs = []; const q16 = [];
for (let k = 0; 0.5 + k * P < 89; k++) { const t = 0.5 + k * P; beats.push(t); if (k % 4 === 2) downs.push(t); // 마디 첫 박은 셋째 박
  hit(ch.data, t); hit(k % 2 ? ch.snare : ch.kick, t); hit(ch.data, t + P / 2, 0.9); hit(ch.hat, t + P / 2, 0.9);
  if (k % 4 === 3) { hit(ch.melody, t + P / 4); hit(ch.data, t + P / 4, 0.7); q16.push(t + P / 4); } else if (k % 2 === 0) hit(ch.melody, t); }
ch.pitch.fill(8.5);
const b64 = (a) => Buffer.from(a.buffer).toString('base64');
const body = (ai) => JSON.stringify({ rate: R, t0: 0, lengthSec: 90, dataB64: b64(ch.data), melodyB64: b64(ch.melody), pitchB64: b64(ch.pitch), kickB64: b64(ch.kick), snareB64: b64(ch.snare), hatB64: b64(ch.hat), ...(ai ? { beats, downbeats: downs } : {}) });
let reply; const urls = []; globalThis.fetch = async (u) => { urls.push(String(u)); return reply(String(u)); };
// 1) C: 박자 AI 로 빠르기가 정해져 묻지 않고, 첫 박은 마디의 첫 박
reply = (u) => new Response(body(u.includes('mode=ai')));
const c = await A.analyzeYouTubeByMode('abcdefghijk', 'ai'); assert.equal(c.mode, 'ai'); assert.ok(Math.abs(c.bpm - 128) < 0.1); assert.equal(c.choices, null);
{ let d = ((c.firstBeat - F) / (4 * P)) % 1; if (d > 0.5) d--; if (d < -0.5) d++; assert.ok(Math.abs(d * 4 * P) < 0.015, '마디 첫 박 ' + c.firstBeat); }
// 2) 저장·공유본에도 C 표시가 남음, 어려움에만 반의반박 노트
const pk = A.packEnv(c.env); assert.equal(pk.ai, 1); const env = A.unpackEnv(JSON.parse(JSON.stringify(pk))); assert.equal(env.ai, true);
const offs = (difficulty, e) => buildCustomChart({ bpm: c.bpm, firstBeat: c.firstBeat, lengthSec: 90, difficulty, keys: 5, env: e, seed: 1 }).notes.filter((n) => q16.some((t) => Math.abs(t - n.time) < 0.03)).length;
assert.ok(offs('hard', env) > 10, '어려움 ' + offs('hard', env)); assert.equal(offs('normal', env), 0); assert.equal(offs('easy', env), 0);
assert.equal(offs('hard', { ...env, ai: undefined }), 0); // A·B 로 만든 곡은 그대로
// 3) C 가 없는 PC·예전 실행기·C 실패 → B 로 대신하고 알림
for (const bad of [() => new Response('{"error":"no-ai"}', { status: 501 }), () => new Response(body(false)), () => new Response('{"error":"x"}', { status: 502 })]) {
  let told = 0; reply = (u) => (u.includes('mode=ai') ? bad() : new Response(body(false)));
  const b = await A.analyzeYouTubeByMode('abcdefghijk', 'ai', { onFallback: () => told++ }); assert.equal(b.mode, 'python'); assert.equal(told, 1); assert.ok(!b.env.ai); }
// 4) 박자 AI 가 엉터리면 믿지 않음
const wrong = A.analyzeEnvelope(c.env, 90, { aiBeats: beats.map((t, i) => t * 1.07 + (i % 5) * 0.06) }); assert.ok(Math.abs(wrong.bpm - 128) < 0.1 || wrong.choices?.some((x) => Math.abs(x.bpm - 128) < 0.1));
console.log('방법 C 연결: 모두 통과');
