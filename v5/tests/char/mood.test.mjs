// 감정 엔진 단위 테스트: node tests/char/mood.test.mjs
import { createMoodEngine } from '../../src/char/mood.js';
import assert from 'node:assert/strict';

let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
// 판정 시퀀스를 만들어 엔진에 흘려 보내고, 50ms마다 tick. 기분 변화 기록을 돌려줌
function run(eng, { sec, nps = 5, judgeAt, gaugeAt = () => 0.8, t0 = 0, tick0 = 100000 }) {
  const changes = []; let last = eng.mood; let combo = 0;
  const dtNote = 1000 / nps;
  let nextNote = t0;
  for (let t = t0; t <= t0 + sec * 1000; t += 50) {
    while (nextNote <= t) {
      const j = judgeAt(nextNote);
      combo = j === 'miss' ? 0 : combo + 1;
      eng.onJudge({ judge: j, t: nextNote / 1000, combo, gauge: gaugeAt(nextNote) });
      nextNote += dtNote;
    }
    const m = eng.tick(tick0 + t);
    if (m !== last) { changes.push({ t: t / 1000, from: last, to: m }); last = m; }
  }
  return changes;
}
const results = [];
function test(name, fn) { try { fn(); results.push(['ok', name]); } catch (e) { results.push(['FAIL', name, e.message]); } }

test('모두 perfect → basic→happy→hype 순서로 올라감', () => {
  const e = createMoodEngine();
  const ch = run(e, { sec: 20, judgeAt: () => 'perfect', gaugeAt: (t) => Math.min(1, 0.6 + t / 20000) });
  assert.deepEqual(ch.map((c) => c.to), ['happy', 'hype']);
  assert.ok(ch[0].t >= 1.5, '처음 변화가 너무 빠름 ' + ch[0].t);
});

test('신남 상태에서 미스 1번으로 바뀌지 않음', () => {
  const e = createMoodEngine();
  run(e, { sec: 20, judgeAt: () => 'perfect', gaugeAt: () => 1 });
  assert.equal(e.mood, 'hype');
  // 20초 지점에서 미스 1개(콤보 끊김), 이후 다시 perfect
  const ch = run(e, { sec: 15, t0: 20000, judgeAt: (t) => (Math.abs(t - 21000) < 1 ? 'miss' : 'perfect'), gaugeAt: () => 0.97 });
  assert.equal(ch.length, 0, JSON.stringify(ch));
});

test('미스 2~3개가 띄엄띄엄 있어도 신남 유지', () => {
  const e = createMoodEngine();
  run(e, { sec: 20, judgeAt: () => 'perfect', gaugeAt: () => 1 });
  const ch = run(e, { sec: 20, t0: 20000, judgeAt: (t) => ([22000, 27000, 33000].includes(Math.round(t)) ? 'miss' : 'great'), gaugeAt: () => 0.95 });
  assert.equal(ch.length, 0, JSON.stringify(ch));
});

test('80% 무작위 플레이 60초: 깜빡임 없음(변화 3번 이하, 간격 6초 이상)', () => {
  for (const s of [1, 7, 42, 99, 2024]) {
    seed = s;
    const e = createMoodEngine();
    let g = 0.8;
    const ch = run(e, { sec: 60, nps: 6, judgeAt: () => { const r = rnd(); const j = r < 0.2 ? 'miss' : r < 0.6 ? 'perfect' : r < 0.9 ? 'great' : 'good'; g = Math.max(0, Math.min(1, g + (j === 'miss' ? -0.03 : 0.008))); return j; }, gaugeAt: () => g });
    assert.ok(ch.length <= 3, `seed ${s}: ${ch.length}번 바뀜 ${JSON.stringify(ch)}`);
    for (let i = 1; i < ch.length; i++) assert.ok(ch[i].t - ch[i - 1].t >= 6, 'too fast ' + JSON.stringify(ch));
  }
});

test('60% 무작위 플레이: 걱정↔기본 왕복 없음', () => {
  for (const s of [3, 5, 8]) {
    seed = s; const e = createMoodEngine(); let g = 0.6;
    const ch = run(e, { sec: 60, nps: 6, judgeAt: () => { const r = rnd(); const j = r < 0.4 ? 'miss' : r < 0.7 ? 'great' : 'good'; g = Math.max(0.05, Math.min(1, g + (j === 'miss' ? -0.012 : 0.008))); return j; }, gaugeAt: () => g });
    const flips = ch.filter((c, i) => i > 0 && ch[i - 1].from === c.to).length;
    assert.ok(flips <= 1, `seed ${s}: ${JSON.stringify(ch)}`);
  }
});

test('연속 미스 → 걱정 → 울음, 회복하면 한 단계씩 올라감', () => {
  const e = createMoodEngine();
  run(e, { sec: 10, judgeAt: () => 'great', gaugeAt: () => 0.8 });
  let g = 0.8;
  const ch = run(e, { sec: 12, t0: 10000, judgeAt: () => 'miss', gaugeAt: () => (g = Math.max(0, g - 0.02)) });
  assert.ok(ch.some((c) => c.to === 'worry'), JSON.stringify(ch));
  assert.equal(e.mood, 'cry');
  const up = run(e, { sec: 30, t0: 22000, judgeAt: () => 'perfect', gaugeAt: () => (g = Math.min(1, g + 0.01)) });
  for (const c of up) assert.ok(['worry', 'basic', 'happy', 'hype'].includes(c.to));
  // 한 단계씩
  const order = ['cry', 'worry', 'basic', 'happy', 'hype'];
  for (const c of up) assert.equal(order.indexOf(c.to) - order.indexOf(c.from), 1, JSON.stringify(up));
});

test('일시정지: snapshot/restore 후 상태 유지, 재개 직후 바뀌지 않음', () => {
  const e = createMoodEngine();
  let g = 0.8;
  run(e, { sec: 10, judgeAt: () => 'great', gaugeAt: () => 0.8 });
  run(e, { sec: 12, t0: 10000, judgeAt: () => 'miss', gaugeAt: () => (g = Math.max(0, g - 0.02)) });
  const before = e.mood; const snap = e.snapshot();
  const e2 = createMoodEngine(); e2.restore(snap);
  assert.equal(e2.mood, before);
  // 60초 쉬었다가(실시간 tick 간격 큼) 재개 → 첫 tick에서 바뀌지 않음
  e2.tick(1e6 + 60000); e2.tick(1e6 + 60050);
  assert.equal(e2.mood, before);
});

test('판정 없는 쉬는 구간에도 tick으로 평가(대기 중 후보가 확정됨)', () => {
  const e = createMoodEngine();
  // 2초만 perfect 후 판정 없음
  for (let i = 0; i < 12; i++) e.onJudge({ judge: 'perfect', t: i * 0.2, gauge: 0.9 });
  let m; for (let t = 0; t < 6000; t += 50) m = e.tick(5000 + t);
  assert.equal(m, 'happy');
});

test('빈 건반(empty)은 표정에 영향 없음', () => {
  const e = createMoodEngine();
  run(e, { sec: 10, judgeAt: () => 'perfect', gaugeAt: () => 0.9 });
  const m = e.mood;
  for (let i = 0; i < 50; i++) e.onJudge({ judge: 'empty', t: 10 + i * 0.05, gauge: 0.9 });
  for (let t = 0; t < 4000; t += 50) e.tick(200000 + t);
  assert.equal(e.mood, m);
});

let fail = 0;
for (const r of results) { console.log(r[0].padEnd(4), r[1], r[2] || ''); if (r[0] !== 'ok') fail++; }
console.log(fail ? `${fail}개 실패` : `모두 통과 (${results.length})`);
process.exit(fail ? 1 : 0);
