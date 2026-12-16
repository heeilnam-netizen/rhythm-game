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

export function maxSimul(notes) {
  // 한 순간에 눌러야 하는 건반 수의 최댓값(롱노트 누르는 중 포함)
  let m = 0; const eps = 1e-3;
  for (const n of notes) { const t = n.time; const c = notes.filter((x) => Math.abs(x.time - t) < eps || (x.end > x.time && x.time < t - eps && x.end > t - eps)).length; if (c > m) m = c; }
  return m;
}
function phraseRepeats(notes, spb, firstBeat) {
  // 4마디(16박) 구간의 노트 모양이 그 앞 어딘가(아무 박 위치)에 똑같이 나온 적 있는 구간 수
  const byB = new Map();
  for (const n of notes) { const b = Math.round((n.time - firstBeat) / spb * 2) / 2; if (!byB.has(b)) byB.set(b, []); byB.get(b).push(`${n.lane}:${n.len}`); }
  const key = (s0) => { const a = []; let c = 0; for (let i = 0; i < 16; i += 0.5) { const x = byB.get(s0 + i); if (x) { c += x.length; a.push(i + '=' + x.sort().join('+')); } } return c >= 4 ? a.join(',') : null; };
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
  const cases = []; for (const keys of [5, 7]) { cases.push([keys, 'easy', 1]); for (const st of [1, 2, 3]) cases.push([keys, 'normal', st], [keys, 'hard', st]); }
  for (const [keys, d, st] of cases) {
    const mk = () => buildCustomChart({ bpm: s.bpm, firstBeat: s.firstBeat, lengthSec: s.lengthSec, difficulty: d, keys, seed: 7, env, hardStyle: st });
    const tag = d === 'easy' ? d : `${d}${st}`;
    // 새 난이도: 쉬움=예전 보통, 보통=예전 어려움(방식 적용), 어려움=더 어렵게(반박 항상, 동시치기 3)
    const grid = d === 'hard' || (d === 'normal' && st !== 2) ? 2 : 1; const simulMax = d === 'easy' ? 2 : d === 'normal' ? (st === 1 ? 2 : 3) : 3;
    const ch = mk(); const ch2 = mk();
    const ns = ch.notes;
    const off = ns.filter((n) => { const b = (n.time - s.firstBeat) / spb * grid; return Math.abs(b - Math.round(b)) > 0.02; }).length;
    const last = ns.at(-1)?.time || 0;
    const ms = maxSimul(ns); const nps = (ns.length / Math.max(1, last - ns[0].time)).toFixed(2);
    const { rep, tot } = phraseRepeats(ns, spb, s.firstBeat);
    const copied = ns.filter((n) => n.src?.includes('*')).length;
    const longs = ns.filter((n) => n.end > n.time).length;
    const chords = new Set(ns.map((n) => n.time.toFixed(3))).size; const chordN = ns.length - chords;
    const src = {}; ns.forEach((n) => { const k = (n.src || '?').replace('*', ''); src[k] = (src[k] || 0) + 1; });
    console.log(`${keys}키 ${tag.padEnd(6)} 노트 ${String(ns.length).padStart(4)} 초당 ${nps} 격자밖 ${off} 마지막 ${last.toFixed(1)}s 최대동시 ${ms} 롱 ${longs} 동시 ${chordN} 4마디반복 ${rep}/${tot} 복사 ${copied} 출처 ${JSON.stringify(src)}`);
    if (off) bad(`${keys}키 ${tag}: 허용 격자 밖 노트 ${off}개`);
    if (MUSIC_END[s.videoId] && last > MUSIC_END[s.videoId]) bad(`${keys}키 ${tag}: 노래 끝난 뒤 노트 (${last.toFixed(1)}s)`);
    if (ms > simulMax) bad(`${keys}키 ${tag}: 동시에 ${ms}개`);
    if (JSON.stringify(ch.notes) !== JSON.stringify(ch2.notes)) bad(`${keys}키 ${tag}: 같은 데이터인데 채보가 달라짐`);
    if (tot >= 8 && rep / tot < 0.25) bad(`${keys}키 ${tag}: 반복 구간(후렴) 재사용이 너무 적음 ${rep}/${tot}`);
  }
}
console.log(fail ? `FAIL ${fail}` : 'PASS');
process.exit(fail ? 1 : 0);
