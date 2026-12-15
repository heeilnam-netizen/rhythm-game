// 판정·점수·채보 규칙 단위 시험(node): node tests/engine/judge.test.mjs
import { Judge, WIN, RULES } from '../../src/engine/judge.js';
import { buildOriginalChart, ORIGINAL_SONGS } from '../../src/engine/songs.js';
import { buildCustomChart, inspectChart } from '../../src/engine/chart.js';
import { summarizeTaps } from '../../src/engine/calibrate-core.js';
let pass = 0, fail = 0; const out = [];
const ok = (name, cond, info = '') => { cond ? pass++ : fail++; out.push(`${cond ? 'OK  ' : 'FAIL'} ${name} ${info}`); };
const play = (notes, plan) => { const evs = []; const j = new Judge(notes, { onJudge: (e) => evs.push(e) }); plan(j); j.flush(); return { j, r: j.result(), evs }; };
const taps = (n, gap = 0.5, t0 = 2) => Array.from({ length: n }, (_, i) => ({ time: t0 + i * gap, lane: i % 7 }));

// 1) 판정창 경계
for (const [d, want] of [[0, 'perfect'], [44, 'perfect'], [46, 'great'], [-89, 'great'], [91, 'good'], [-144, 'good'], [146, 'miss'], [-150, 'empty']]) {
  const { evs } = play([{ time: 2, lane: 0 }], (j) => j.press(0, 2 + d / 1000));
  ok(`경계 ${d}ms → ${want}`, evs[0].judge === want, evs.map((e) => e.judge).join(','));
}
// 2) 전부 PERFECT = 1,000,000, S, 클리어
{ const notes = [...taps(100), { time: 60, end: 61, lane: 3 }];
  const { r } = play(notes, (j) => { for (const n of notes) { j.press(n.lane, n.time); if (n.end) j.advance(n.end + 0.01); j.release(n.lane, (n.end || n.time) + 0.02); } });
  ok('만점 정규화', r.score === 1000000 && r.rank === 'S' && r.cleared && r.totalNotes === 102, JSON.stringify(r)); }
// 3) 롱노트: 일찍 떼면 BREAK, 정확도·랭크에 반영(G-02)
{ const notes = Array.from({ length: 20 }, (_, i) => ({ time: 2 + i * 2, end: 3 + i * 2, lane: i % 5 }));
  const { r } = play(notes, (j) => notes.forEach((n, i) => { j.press(n.lane, n.time); j.release(n.lane, i % 2 ? n.end - 0.3 : n.end - 0.1); }));
  ok('롱노트 BREAK 집계', r.counts.break === 10 && r.counts.perfect + r.counts.great + r.counts.good === 30 && r.accuracy < 80 && r.rank !== 'S', JSON.stringify(r.counts) + ' acc ' + r.accuracy + ' ' + r.rank);
  const { r: r2 } = play(notes, () => {}); ok('롱노트 머리 놓치면 끝도 MISS', r2.counts.miss === 40, JSON.stringify(r2.counts)); }
// 4) 연타 악용(G-03): 7레인을 60ms마다 동시에 누르기 → 클리어 불가, 점수 낮음
for (const id of ['neon', 'hyper']) {
  const c = buildOriginalChart(id, 'hard', 7);
  const { r } = play(c.notes, (j) => { for (let t = 0; t < c.lengthSec; t += 0.06) for (let l = 0; l < 7; l++) { j.press(l, t); j.release(l, t + 0.03); } });
  ok(`연타 악용 ${id}`, !r.cleared && r.rank === 'F' && r.score < 100000, `score ${r.score} gauge ${r.gauge} empty ${r.counts.empty}`);
}
// 5) 빈 타격 감점: 정확히 치되 빈 타격 20번
{ const notes = taps(200); const { r } = play(notes, (j) => { notes.forEach((n) => j.press(n.lane, n.time)); for (let k = 0; k < 20; k++) j.press(0, 200 + k); });
  ok('빈 타격 점수·게이지', r.counts.empty === 20 && r.score === Math.round((200 - 0.25 * 20) / 200 * 1e6) && r.cleared, `score ${r.score} gauge ${r.gauge}`); }
// 6) 클리어 기준: 게이지 70%
{ const notes = taps(100); const { r } = play(notes, (j) => notes.forEach((n, i) => { if (i % 3) j.press(n.lane, n.time); }));
  ok('클리어 기준 게이지 70%', r.cleared === (r.gauge >= RULES.gaugeClear), `gauge ${r.gauge} cleared ${r.cleared} rank ${r.rank}`); }
// 7) 오리지널 채보 검사: 겹침 0, 격자 이탈 0, 동시 누름 ≤3, 난이도 밀도 증가, 5건반이 덜 촘촘(G-14, G-21)
for (const s of ORIGINAL_SONGS) for (const k of [5, 7]) {
  const st = ['easy', 'normal', 'hard'].map((d) => inspectChart(buildOriginalChart(s.id, d, k)));
  ok(`채보 ${s.id} ${k}K`, st.every((x) => x.overlaps === 0 && x.offGrid === 0 && x.maxSimul <= 3 && x.minSameLaneGap >= 0.13) && st[0].nps < st[1].nps && st[1].nps < st[2].nps,
    st.map((x) => `${x.notes}n/${x.nps.toFixed(2)}nps/L${x.longs}/C${x.chords}/simul${x.maxSimul}`).join('  '));
}
// 8) 내 노래 채보(소리 정보 없음): 여러 BPM
for (const bpm of [70, 90, 128, 174, 200]) for (const d of ['easy', 'normal', 'hard']) {
  const c = buildCustomChart({ bpm, firstBeat: 0.37, lengthSec: 90, difficulty: d, keys: 7 }); const x = inspectChart(c, { grid: 8 });
  ok(`내 노래 ${bpm} ${d}`, x.overlaps === 0 && x.maxSimul <= 3 && x.lastEnd <= 88.5 && x.first >= 1.5, `${x.notes}n ${x.nps.toFixed(2)}nps simul${x.maxSimul} gap${x.minSameLaneGap.toFixed(2)}`);
}
// 9) 박 격자: 모든 노트 시각 = firstBeat + beat*spb
{ const c = buildCustomChart({ bpm: 128, firstBeat: 0.81, lengthSec: 60, difficulty: 'hard', keys: 7 });
  const maxErr = Math.max(...c.notes.map((n) => { const b = (n.time - 0.81) / (60 / 128) * 4; return Math.abs(b - Math.round(b)); }));
  ok('격자 정렬(16분)', maxErr < 1e-6, 'maxErr ' + maxErr); }
// 10) 소리 맞추기 계산
{ const r = summarizeTaps([31, 28, 35, 30, 29, 33, 27, 32, 30, 120]); ok('보정값 중앙값', r.offsetMs === 30.5 || r.offsetMs === 31 || r.offsetMs === 30, JSON.stringify(r)); }
console.log(out.join('\n')); console.log(`judge: ${pass} 통과, ${fail} 실패`); process.exitCode = fail ? 1 : 0;
