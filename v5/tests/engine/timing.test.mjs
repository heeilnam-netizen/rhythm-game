// 첫 박 잘림·곡별 박자 맞추기: node tests/engine/timing.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
const mem = new Map(); globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), key: () => null, length: 0 };
const A = await import('../../src/engine/analyze.js'); const T = await import('../../src/engine/ytadjust.js');
// 첫 소리가 박보다 살짝 뒤: 예전엔 첫 박이 음수로 나와 저장 때 0 으로 잘렸음
for (const off of [0.0, 0.02, 0.38, 0.45]) {
  const rate = 200, P = 0.48, n = rate * 60; const data = new Float32Array(n);
  for (let t = off; t < 59; t += P) for (let j = -2; j <= 2; j++) { const i = Math.round(t * rate) + j; if (i >= 0) data[i] = 1 - Math.abs(j) * 0.3; }
  const r = A.analyzeEnvelope({ data, rate, t0: -0.03 }, 60);
  assert.ok(r.firstBeat >= 0, `음수 ${r.firstBeat}`);
  let d = ((r.firstBeat - (off - 0.03)) / P) % 1; if (d > 0.5) d -= 1; if (d < -0.5) d += 1;
  assert.ok(Math.abs(d * P) < 0.012, `박 어긋남 ${d * P}`);
}
// 잘려 저장된 두 곡은 읽을 때 바로잡고, 다른 곡은 그대로
const lib = JSON.parse(fs.readFileSync(new URL('../../deploy/yt-library.json', import.meta.url), 'utf8'));
globalThis.location = { protocol: 'https:', hostname: 'x.test', search: '' };
globalThis.fetch = async (u) => (String(u).includes('yt-library.json') ? new Response(JSON.stringify(lib)) : new Response('', { status: 404 }));
const L = await import('../../src/engine/ytlibrary.js'); const got = await L.loadYtLibrary(); assert.ok(got.length >= 10);
for (const s of got) { const o = lib.songs.find((x) => x.videoId === s.videoId); if (o.bpm === 85.3) assert.deepEqual([s.bpm, s.firstBeat], [128, 0.771]); else if (o.firstBeat > 0) { assert.equal(s.firstBeat, o.firstBeat); assert.deepEqual(s.packedEnv, o.packedEnv); } else assert.ok(s.firstBeat > 0.3, s.title); assert.ok(L.unpackYtSongEnv(s)); }
// 빠르기를 3분의 2로 잘못 저장한 곡은 바로잡되, 새 버전에서 직접 고른 값(85.33)은 그대로
{ const art = { videoId: '1cKc1rkZwf8', title: 'x', method: 'auto', updatedAt: Date.now() + 1e9 /* 실제 목록에 지운 기록이 있어도 보이게 */ };
  for (const [bpm, firstBeat, want] of [[85.3, 0.776, [128, 0.771]], [85.33, 0.776, [85.33, 0.776]], [128, 0.771, [128, 0.771]]]) {
    L.restoreHiddenSongs(); /* 기억해 둔 목록 비우기 */ lib.songs = [{ ...art, bpm, firstBeat }]; const [s] = (await L.loadYtLibrary()).filter((x) => x.videoId === art.videoId); assert.deepEqual([s.bpm, s.firstBeat], want); } }
// 맞추기: 늦게 쳤으면 노트를 늦춤(-), 되풀이하면 이어서 조절
assert.equal(T.hitTiming(new Array(10).fill(40)), null);
const t = T.hitTiming([...new Array(40).fill(42), ...new Array(5).fill(-120)]); assert.equal(t.median, 42);
assert.equal(T.suggestAdjust(0, t), -40); assert.equal(T.suggestAdjust(-40, { median: -10 }), -30); assert.equal(T.suggestAdjust(-290, { median: 100 }), -300);
assert.equal(T.setYtAdjust('abc', -42), -40); assert.equal(T.getYtAdjust('abc'), -40);
console.log('첫 박·박자 맞추기: 모두 통과');
