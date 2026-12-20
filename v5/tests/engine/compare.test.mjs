// A·B·C 비교 화면의 건반 소리: 모든 노트가 한 번씩, 종류마다 소리가 남 — node tests/engine/compare.test.mjs
import assert from 'node:assert/strict'; import fs from 'node:fs';
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 };
globalThis.location = { protocol: 'https:', hostname: 'x.test', search: '' };
const { dueNotes, keySound } = await import('../../src/engine/keysound.js');
const { buildCustomChart } = await import('../../src/engine/chart.js'); const { unpackEnv } = await import('../../src/engine/analyze.js');
const lib = JSON.parse(fs.readFileSync(new URL('../../deploy/yt-library.json', import.meta.url), 'utf8')); const s = lib.songs.find((x) => x.packedEnv);
const notes = buildCustomChart({ bpm: s.bpm, firstBeat: s.firstBeat, lengthSec: s.lengthSec, difficulty: 'hard', keys: 5, env: unpackEnv(typeof s.packedEnv === 'string' ? JSON.parse(s.packedEnv) : s.packedEnv), seed: 1 }).notes.sort((a, b) => a.time - b.time);
let from = -0.001; const heard = []; for (let t = 0; t < s.lengthSec + 1; t += 0.027) { heard.push(...dueNotes(notes, from, t + 0.12)); from = t + 0.12; }
assert.equal(heard.length, notes.length); assert.equal(new Set(heard).size, notes.length);
assert.ok(notes.some((n, i) => i && n.time - notes[i - 1].time < 0.01), '동시 노트가 있는 곡으로 시험');
const kinds = new Set(notes.map((n) => n.src)); assert.ok(kinds.size >= 3);
for (const k of [...kinds, undefined, 'hat', 'hat*']) { let n = 0; const b = { master: {}, tone: (at, f, d, p, ty, out) => { assert.equal(out, b.master); n++; }, noise: (at, d, p, ty, f, out) => { assert.equal(out, b.master); n++; } }; keySound(b, 1, k); assert.ok(n >= 1, String(k)); }
console.log('비교 화면 건반 소리: 모두 통과');
