// 연습 모드·순위 점수 시험: node tests/engine/practice.test.mjs
import assert from 'node:assert/strict';
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), key: (i) => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
const { Judge } = await import('../../src/engine/judge.js');
const { SynthPlayer } = await import('../../src/engine/audio.js');
const { MediaClock, SynthClock } = await import('../../src/engine/clock.js');
const { Profiles } = await import('../../src/data/profiles.js');
const { grantRewards } = await import('../../src/data/rewards.js');
const results = [];
const test = (n, f) => { try { f(); results.push(['ok', n]); } catch (e) { results.push(['FAIL', n, e.message]); } };

test('연습: 게이지가 0이 돼도 게임 오버 없음', () => {
  const notes = Array.from({ length: 40 }, (_, i) => ({ time: 1 + i * 0.3, lane: 0 }));
  const j = new Judge(notes, { difficulty: 'hard', noFail: true }); j.flush();
  assert.equal(j.failed, false); assert.equal(j.counts.miss, 40);
  const k = new Judge(notes, { difficulty: 'hard' }); k.flush(); assert.equal(k.failed, true);
});

test('합성 음악: 시작 위치부터, 느리게 예약', () => {
  const got = []; const ctx = { state: 'running', currentTime: 10 };
  const bus = { ctx, event: (e, at) => got.push([e.t, at]) };
  const p = new SynthPlayer(bus, [0, 1, 2, 3, 4, 5].map((t) => ({ t })));
  p.start(10, 3, 0.5); // ctx 10초 = 곡 3초, 반 속도
  p.pump(1); // 곡 시각 3 + 1*0.5 = 3.5 까지 → 3
  ctx.currentTime = 11.9; p.pump(0.3); // 3 + 2.2*0.5 = 4.1 까지 → 4
  assert.deepEqual(got.map((g) => g[0]), [3, 4]);
  assert.ok(Math.abs(got[1][1] - 12) < 1e-9, '곡 4초 → ctx 12초');
});

test('합성 시계: 시작 위치·속도', () => {
  const c = new SynthClock({ state: 'running', currentTime: 0 });
  c.setStart(100, 30, 0.75); c.m.observe(104, 1000);
  assert.ok(Math.abs(c.now(1000) - 33) < 1e-9);
  assert.ok(Math.abs(c.now(2000) - 33.75) < 1e-9, '1초 뒤 0.75초 진행');
});

test('파일 시계: 느린 재생에서 보간', () => {
  const el = { paused: false, ended: false, readyState: 4, seeking: false, currentTime: 20 };
  const c = new MediaClock(el); c.setRate(0.5); c.sample(0);
  assert.ok(Math.abs(c.now(1000) - 20.5) < 1e-9);
});

test('내 기록: 순위 점수로 최고 기록 비교', () => {
  mem.clear(); Profiles._reset(); Profiles.create({ name: '가', character: 'ari' });
  const base = { songKey: 'original:twinkle:normal:7k', title: '곡', songType: 'original', difficulty: 'normal', maxCombo: 10, accuracy: 90, counts: { perfect: 10 }, totalNotes: 10, rank: 'A', cleared: true, durationSec: 60 };
  grantRewards({ ...base, playId: 'a', score: 900000, wscore: 810000, dev: 'phone' }, { mode: 'solo' });
  grantRewards({ ...base, playId: 'b', score: 850000, wscore: 850000, dev: 'pc' }, { mode: 'solo' });
  const rec = Profiles.current().records['original:twinkle:normal:7k:normal'];
  assert.equal(rec.best, 850000); assert.equal(rec.bestW, 850000); assert.equal(rec.dev, 'pc');
});

const N = await import('../../src/online/session.js');
test('대결: 건반·기기 배율을 곱한 점수로 승패', () => {
  // 기본 배율: 7건반 1.1, 휴대폰 0.9 → 7건반 PC 800,000(=880,000) 이 5건반 휴대폰 900,000(=810,000) 을 이김
  const lr = { difficulty: 'normal', slots: ['host', 'guest'], forfeit: {}, results: { host: { score: 800000, keys: 7, dev: 'pc' }, guest: { score: 900000, keys: 5, dev: 'phone' } } };
  assert.equal(N.weightedOf(lr, 'host'), 880000); assert.equal(N.weightedOf(lr, 'guest'), 810000);
  assert.equal(N.outcome(lr, 'host'), 'win'); assert.equal(N.placement(lr, 'guest'), 2);
  const old = { difficulty: 'normal', slots: ['host', 'guest'], forfeit: {}, results: { host: { score: 800000 }, guest: { score: 900000 } } };
  assert.equal(N.outcome(old, 'guest'), 'win', '예전 버전(정보 없음)은 원점수 그대로');
});

const bad = results.filter((r) => r[0] !== 'ok');
for (const r of results) console.log(r.join(' '));
if (bad.length) { console.error(`${bad.length} 실패`); process.exit(1); }
