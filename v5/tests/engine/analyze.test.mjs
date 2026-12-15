// 박자 분석 정확도 시험 (node). 먼저: python3 tests/engine/genwav.py out/engine/media
// 사용: node tests/engine/analyze.test.mjs [미디어폴더...]
// 기준: BPM 오차 ±1, 첫 박 위상 오차 ±20ms, 박자 없는 소리는 신뢰도 0.35 미만
import fs from 'node:fs'; import path from 'node:path';
import { readWav } from './wav.mjs';
import { analyzeSamples, TapTempo } from '../../src/engine/analyze.js';
const dirs = process.argv.slice(2).length ? process.argv.slice(2) : ['out/engine/media'];
let pass = 0; let fail = 0; const rows = [];
for (const dir of dirs) {
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
  for (const [name, m] of Object.entries(meta)) {
    if (!name.endsWith('.wav')) continue;
    const { mono, sr } = readWav(path.join(dir, name));
    // 브라우저 경로(22050Hz 디코딩)와 같게 절반으로 줄임
    const ds = new Float32Array(mono.length >> 1); for (let i = 0; i < ds.length; i++) ds[i] = (mono[2 * i] + mono[2 * i + 1]) / 2;
    const t0 = Date.now(); const r = analyzeSamples(ds, sr / 2); const ms = Date.now() - t0;
    let ok; let bpmErr = null; let phErr = null;
    if (m.bpm) {
      const spb = 60 / m.bpm; let ph = (((r.firstBeat - m.first) % spb) + spb) % spb; if (ph > spb / 2) ph -= spb;
      bpmErr = r.bpm - m.bpm; phErr = ph * 1000;
      ok = Math.abs(bpmErr) <= 1 && Math.abs(phErr) <= 20;
    } else ok = r.confidence < 0.35;
    ok ? pass++ : fail++;
    rows.push({ file: name, bpm: m.bpm, first: m.first, got: r.bpm, firstBeat: r.firstBeat, bpmErr: bpmErr == null ? '-' : bpmErr.toFixed(2), phaseErrMs: phErr == null ? '-' : phErr.toFixed(1), exactFirstErrMs: m.bpm ? ((r.firstBeat - m.first) * 1000).toFixed(0) : '-', conf: r.confidence, cands: r.candidates.join('/'), ms, ok: ok ? 'OK' : 'FAIL' });
  }
}
console.table(rows);
// 두드리기
const tt = new TapTempo(); let res; for (let i = 0; i < 12; i++) res = tt.tap(1000 + i * 468.75 + (i % 3 - 1) * 8);
const tapOk = Math.abs(res.bpm - 128) < 1.5; tapOk ? pass++ : fail++;
console.log('TapTempo 128 BPM ±8ms 흔들림 →', res, tapOk ? 'OK' : 'FAIL');
console.log(`analyze: ${pass} 통과, ${fail} 실패`);
fs.mkdirSync('tests/engine/results', { recursive: true });
fs.writeFileSync('tests/engine/results/analyze.json', JSON.stringify(rows, null, 1));
process.exitCode = fail ? 1 : 0;
