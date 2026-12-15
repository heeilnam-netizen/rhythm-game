// 실제 곡(배포된 yt-library.json 의 압축 분석 데이터)으로 채보 회귀 검사
// node tests/beat/real-illit.mjs  → 조건을 어기면 exit 1
import fs from 'node:fs';
import { unpackEnv } from '../../src/engine/analyze.js';
import { buildCustomChart } from '../../src/engine/chart.js';
globalThis.atob ??= (s) => Buffer.from(s, 'base64').toString('binary');
globalThis.btoa ??= (s) => Buffer.from(s, 'binary').toString('base64');
const lib = JSON.parse(fs.readFileSync(new URL('../../deploy/yt-library.json', import.meta.url), 'utf8'));
const MUSIC_END = { Kjw8Mggqyoc: 178.5 }; // 노래가 끝나고 포즈·함성만 남는 시각
let fail = 0;
const bad = (m) => { fail++; console.log('  ✗ ' + m); };

export function handViolations(notes, keys) {
  // 휴대폰 두 엄지: 왼쪽 레인 / 오른쪽 레인 / 가운데(어느 손이든)
  const side = (l) => { const c = (keys - 1) / 2; return l < c ? 'L' : l > c ? 'R' : 'C'; };
  const times = [...new Set(notes.map((n) => n.time.toFixed(3)))].map(Number);
  let v = 0; const eps = 1e-3;
  for (const t of times) {
    const act = notes.filter((n) => Math.abs(n.time - t) < eps || (n.end > n.time && n.time < t - eps && n.end > t - eps));
    if (act.length > 2) { v++; continue; }
    if (act.length === 2) { const [a, b] = act.map((n) => side(n.lane)); if (a === b && a !== 'C') v++; }
  }
  return v;
}
function phraseRepeats(notes, spb, firstBeat) {
  // 4마디(16박) 구간의 노트 모양이 그 앞 어딘가(아무 박 위치)에 똑같이 나온 적 있는 구간 수
  const byB = new Map();
  for (const n of notes) { const b = Math.round((n.time - firstBeat) / spb); if (!byB.has(b)) byB.set(b, []); byB.get(b).push(`${n.lane}:${n.len}`); }
  const key = (s0) => { const a = []; let c = 0; for (let i = 0; i < 16; i++) { const x = byB.get(s0 + i); if (x) { c += x.length; a.push(i + '=' + x.sort().join('+')); } } return c >= 4 ? a.join(',') : null; };
  const maxB = Math.max(...byB.keys()); const minB = Math.min(...byB.keys());
  let best = { rep: 0, tot: 0 };
  for (let o = 0; o < 4; o++) {
    let rep = 0, tot = 0;
    for (let s0 = minB - ((minB - o) % 4 + 4) % 4; s0 <= maxB; s0 += 16) {
      const k = key(s0); if (!k) continue; tot++;
      for (let j = s0 - 16; j >= minB - 16; j--) if (key(j) === k) { rep++; break; }
    }
    if (rep > best.rep || !best.tot) best = { rep, tot };
  }
  return best;
}
for (const s of lib.songs) {
  if (!s.packedEnv) continue;
  console.log(`# ${s.title} (${s.bpm} BPM)`);
  const env = unpackEnv(s.packedEnv); const spb = 60 / s.bpm;
  for (const keys of [5, 7]) for (const d of ['easy', 'normal', 'hard']) {
    const mk = () => buildCustomChart({ bpm: s.bpm, firstBeat: s.firstBeat, lengthSec: s.lengthSec, difficulty: d, keys, seed: 7, env });
    const ch = mk(); const ch2 = mk();
    const ns = ch.notes;
    const off = ns.filter((n) => { const b = (n.time - s.firstBeat) / spb; return Math.abs(b - Math.round(b)) > 0.02; }).length;
    const last = ns.at(-1)?.time || 0;
    const hv = handViolations(ns, keys);
    const { rep, tot } = phraseRepeats(ns, spb, s.firstBeat);
    const copied = ns.filter((n) => n.src?.includes('*')).length;
    const longs = ns.filter((n) => n.end > n.time).length;
    const chords = new Set(ns.map((n) => n.time.toFixed(3))).size; const chordN = ns.length - chords;
    const src = {}; ns.forEach((n) => { const k = (n.src || '?').replace('*', ''); src[k] = (src[k] || 0) + 1; });
    console.log(`${keys}키 ${d.padEnd(6)} 노트 ${String(ns.length).padStart(4)} 엇박 ${off} 마지막 ${last.toFixed(1)}s 손불가 ${hv} 롱 ${longs} 동시 ${chordN} 4마디반복 ${rep}/${tot} 복사 ${copied} 출처 ${JSON.stringify(src)}`);
    if (off) bad(`${keys}키 ${d}: 박자에 안 맞는(엇박) 노트 ${off}개`);
    if (MUSIC_END[s.videoId] && last > MUSIC_END[s.videoId]) bad(`${keys}키 ${d}: 노래 끝난 뒤 노트 (${last.toFixed(1)}s)`);
    if (hv) bad(`${keys}키 ${d}: 휴대폰 두 손으로 못 치는 자리 ${hv}곳`);
    if (JSON.stringify(ch.notes) !== JSON.stringify(ch2.notes)) bad(`${keys}키 ${d}: 같은 데이터인데 채보가 달라짐`);
    if (tot >= 8 && rep / tot < 0.25) bad(`${keys}키 ${d}: 반복 구간(후렴) 재사용이 너무 적음 ${rep}/${tot}`);
  }
}
console.log(fail ? `FAIL ${fail}` : 'PASS');
process.exit(fail ? 1 : 0);
