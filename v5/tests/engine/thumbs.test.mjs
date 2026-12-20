// 동시 2개 설정이면 휴대폰을 들고 엄지 두 개로 칠 수 있는 모양만 — node tests/engine/thumbs.test.mjs
import assert from 'node:assert/strict'; import fs from 'node:fs';
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 };
const { buildCustomChart, thumbsOk } = await import('../../src/engine/chart.js'); const { unpackEnv } = await import('../../src/engine/analyze.js'); const { DEFAULT_DIFF } = await import('../../src/engine/chartconfig.js');
for (const [a, b, k, want] of [[0, 4, 5, true], [0, 2, 5, true], [1, 3, 5, true], [2, 4, 5, true], [0, 1, 5, false], [3, 4, 5, false], [2, 3, 5, false], [0, 2, 7, false], [4, 6, 7, false], [0, 3, 7, true], [6, 2, 7, true]]) assert.equal(thumbsOk(a, b, k), want, `${a}-${b}/${k}`);
const songs = JSON.parse(fs.readFileSync(new URL('../../deploy/yt-library.json', import.meta.url), 'utf8')).songs.filter((s) => s.packedEnv).slice(0, 4);
let chords = 0;
for (const s of songs) for (const keys of [5, 7]) for (const difficulty of ['normal', 'hard']) {
  const env = unpackEnv(typeof s.packedEnv === 'string' ? JSON.parse(s.packedEnv) : s.packedEnv);
  const n = buildCustomChart({ bpm: s.bpm, firstBeat: s.firstBeat, lengthSec: s.lengthSec, difficulty, keys, env, seed: 1, diffCfg: { ...DEFAULT_DIFF[difficulty], chordMax: 2, chordLv: 3, longP: 80 } }).notes.sort((a, b) => a.time - b.time);
  for (let i = 0; i < n.length; i++) { let act = 0; for (let j = Math.max(0, i - 40); j < i; j++) if (n[j].time === n[i].time || (n[j].len && n[j].end > n[i].time + 1e-3)) { act++; chords++; assert.ok(thumbsOk(n[j].lane, n[i].lane, keys), `${s.title} ${n[j].lane}-${n[i].lane}`); } assert.ok(act <= 1); }
}
assert.ok(chords > 100); console.log('엄지 두 개로 치는 동시치기: 모두 통과');
