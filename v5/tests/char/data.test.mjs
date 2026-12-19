// 데이터·보상 단위 테스트: node tests/char/data.test.mjs
import assert from 'node:assert/strict';
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), key: (i) => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
const { Profiles, normalizeProfile, V4_KEY } = await import('../../src/data/profiles.js');
const { grantRewards, computeReward } = await import('../../src/data/rewards.js');
const { ITEMS, TOTAL_PRICE } = await import('../../src/char/catalog.js');
const { applyPrices, cleanPrices, ITEM_BY_ID } = await import('../../src/char/catalog.js');
const { laneArt } = await import('../../src/char/lanes.js');
const results = [];
const test = (n, f) => { try { f(); results.push(['ok', n]); } catch (e) { results.push(['FAIL', n, e.message]); } };
const fresh = () => { mem.clear(); Profiles._reset(); };
let pid = 0;
const R = (o = {}) => ({ playId: 'p' + (++pid), songKey: 'original:twinkle', title: '곡', songType: 'original', difficulty: 'normal', score: 800000, maxCombo: 120, accuracy: 88, counts: { perfect: 200, great: 70, good: 20, miss: 10, break: 0, empty: 5 }, totalNotes: 300, rank: 'A', cleared: true, durationSec: 95, quit: false, ...o });

test('이름 오류 코드: empty/long/dup', () => {
  fresh();
  Profiles.create({ name: '민지', character: 'ari' });
  for (const [n, c] of [['  ', 'empty'], ['가나다라마바사아자차카타파', 'long'], [' 민지 ', 'dup'], ['​민지', 'dup']]) {
    assert.throws(() => Profiles.create({ name: n, character: 'ari' }), (e) => e.code === c, n);
  }
});
test('필드 누락·타입 오류 정규화(P-31)', () => {
  const p = normalizeProfile({ name: 'x', stars: '100', owned: 'bad', equip: { outfit: 'nope' }, records: { a: { best: '5' } } });
  assert.equal(p.stars, 100); assert.ok(Array.isArray(p.owned)); assert.equal(p.equip.outfit, 'outfit-basic'); assert.equal(p.records.a.best, 5);
  assert.equal(p.settings.keys, 7);
});
test('머리 색 판매 종료: 산 가격을 한 번만 돌려줌', () => {
  fresh();
  mem.set('sb5:profiles', JSON.stringify({ schema: 1, currentId: 'a', list: [{ id: 'a', name: '딸', character: 'miru', stars: 100, owned: ['hair-natural', 'hair-pink', 'hair-ombre', 'bg-neon'], equip: { hair: 'hair-ombre', bg: 'bg-neon' } }] }));
  let p = Profiles.current();
  assert.equal(p.stars, 1250); assert.equal(p.hairRefund, 1150); assert.equal(p.equip.hair, undefined); assert.equal(p.equip.bg, 'bg-neon'); assert.equal(p.equip.lane, 'lane-basic');
  for (let i = 0; i < 2; i++) { Profiles._reset(); p = Profiles.current(); assert.equal(p.stars, 1250); }
});
test('관리자 가격: 잘못된 값 거르기·적용·되돌리기', () => {
  assert.deepEqual(cleanPrices({ 'lane-ocean': 250, 'lane-basic': 50, 'lane-city': 800, nope: 5, 'bg-neon': -3, 'bg-arena': 'x', 'acc-ribbon': null }), { 'lane-ocean': 250, 'bg-neon': 10 });
  applyPrices({ 'lane-ocean': 250 }); assert.equal(ITEM_BY_ID['lane-ocean'].price, 250);
  applyPrices(null); assert.equal(ITEM_BY_ID['lane-ocean'].price, 400);
});
test('건반 배경 테마마다 그림이 있음', () => { for (const i of ITEMS.filter((x) => x.theme)) assert.ok(laneArt(i.theme)?.startsWith('data:image/svg'), i.id); assert.equal(laneArt(null), null); });
test('손상 JSON → 백업 키 보존(P-30)', () => {
  fresh(); mem.set('sb5:profiles', '{broken');
  assert.equal(Profiles.list().length, 0);
  assert.equal(Profiles.loadIssue.kind, 'corrupt');
  assert.equal(mem.get('sb5:' + Profiles.loadIssue.backupKey), '{broken');
});
test('v4 데이터 자동 가져오기(P-32)', () => {
  fresh();
  mem.set(V4_KEY, JSON.stringify({ selectedId: 5, profiles: [{ id: 5, name: '아빠', baseType: 'idol-jun', coins: 120, totalXp: 350, owned: ['hair-natural', 'outfit-basic', 'outfit-cheer', 'outfit-star', 'mic-gold'], equipped: ['outfit-cheer'], achievements: ['first-clear'], bestRecords: { 'original:a|normal': { score: 5, rank: 'B', plays: 2 } } }] }));
  const p = Profiles.current();
  assert.equal(p.name, '아빠'); assert.equal(p.character, 'jun'); assert.equal(p.stars, 120 + 600);
  assert.ok(p.owned.includes('outfit-cheer') && p.owned.includes('mic-hand-gold')); assert.equal(p.equip.outfit, 'outfit-cheer');
  assert.ok(mem.has(V4_KEY), 'v4 원본 유지');
});
test('내보내기/가져오기', () => {
  fresh(); Profiles.create({ name: 'A', character: 'ari' }); Profiles.update((p) => { p.stars = 999; });
  const j = Profiles.exportJSON(); fresh();
  Profiles.create({ name: 'A', character: 'sera' });
  const r = Profiles.importJSON(j); assert.equal(r.added, 1);
  assert.equal(Profiles.list().length, 2); assert.ok(Profiles.list().some((p) => p.name === 'A2'));
  assert.deepEqual(Profiles.importJSON(j), { added: 0, replaced: 1 });
  assert.throws(() => Profiles.importJSON('nope'), (e) => e.code === 'format');
});
test('한 판에 한 번만 지급(playId)', () => {
  fresh(); Profiles.create({ name: 'k', character: 'ari' });
  const r = R(); const a = grantRewards(r); const b = grantRewards(r);
  assert.ok(a.stars > 0); assert.equal(b.stars, 0); assert.ok(b.duplicate);
});
test('반복 감소 100/70/50/30', () => {
  fresh(); Profiles.create({ name: 'k', character: 'ari' });
  const pct = [1, 2, 3, 4, 5].map(() => grantRewards(R({ maxCombo: 10, rank: 'B' })).decayPct);
  assert.deepEqual(pct, [100, 70, 50, 30, 30]);
});
test('시계 25시간 앞당겨도 최근 6판 반복이면 감소 유지(P-23)', () => {
  fresh(); Profiles.create({ name: 'k', character: 'ari' });
  const t = Date.now(); grantRewards(R(), { now: t }); grantRewards(R(), { now: t + 1000 });
  assert.equal(grantRewards(R(), { now: t + 25 * 3600e3 }).decayPct, 50);
});
test('시계 되돌려도 시간 창이 초기화되지 않음', () => {
  fresh(); Profiles.create({ name: 'k', character: 'ari' });
  const t = Date.now(); grantRewards(R({ songKey: 'x' }), { now: t });
  assert.equal(grantRewards(R({ songKey: 'x' }), { now: t - 48 * 3600e3 }).decayPct, 70);
});
test('짧은 곡 0, 노트 수에 비례(P-21)', () => {
  const p = normalizeProfile({ name: 'a' });
  assert.equal(computeReward(p, R({ durationSec: 12 })).stars, 0);
  const s300 = computeReward(p, R()).stars;
  const s100 = computeReward(p, R({ counts: { perfect: 67, great: 23, good: 7, miss: 3, break: 0, empty: 0 }, totalNotes: 100 })).stars;
  assert.ok(s300 > s100 * 1.8, `${s300} vs ${s100}`);
});
test('빈 타격 많으면 감액(P-22)', () => {
  const p = normalizeProfile({ name: 'a' });
  const ok = computeReward(p, R()).stars, mash = computeReward(p, R({ counts: { perfect: 0, great: 0, good: 300, miss: 0, break: 0, empty: 900 } })).stars;
  assert.ok(mash < ok * 0.25, `${mash} vs ${ok}`);
});
test('대결 승리 보너스 + 그만두기 0', () => {
  fresh(); Profiles.create({ name: 'k', character: 'ari' });
  const w = grantRewards(R(), { mode: 'battle', won: true }); assert.ok(w.bonusStars > 10);
  assert.equal(grantRewards(R({ quit: true })).stars, 0);
});
test('레벨업 보너스·업적', () => {
  fresh(); Profiles.create({ name: 'k', character: 'ari' });
  let lv = null, ach = 0;
  for (let i = 0; i < 6; i++) { const r = grantRewards(R({ songKey: 's' + i, rank: 'S', accuracy: 97, maxCombo: 300, counts: { perfect: 300, great: 0, good: 0, miss: 0, break: 0, empty: 0 } })); lv = lv || r.levelUp; ach += r.achievements.length; }
  assert.ok(lv, 'levelUp'); assert.ok(ach >= 6);
});
test('내 노래 하루 900별 상한', () => {
  fresh(); Profiles.create({ name: 'k', character: 'ari' });
  let sum = 0; for (let i = 0; i < 30; i++) sum += grantRewards(R({ songKey: 'file:' + i, songType: 'file', rank: 'S' })).stars - 0;
  const p = Profiles.current(); const base = p.econ.log.filter((l) => l.c).reduce((s, l) => s + l.st, 0);
  assert.ok(base <= 900, String(base));
});
test('경제 시뮬레이션: 전부 사기까지 걸리는 날(하루 6곡 B랭크)', () => {
  fresh(); Profiles.create({ name: 'k', character: 'ari' });
  const songs = ['a', 'b', 'c']; let day = 0; const t0 = Date.now();
  while (Profiles.current().stats.starsEarned + 300 < TOTAL_PRICE && day < 400) {
    for (let i = 0; i < 6; i++) grantRewards(R({ songKey: songs[i % 3], rank: 'B', accuracy: 80, maxCombo: 60, counts: { perfect: 150, great: 90, good: 30, miss: 30, break: 0, empty: 10 } }), { now: t0 + day * 86400e3 + i * 600e3 });
    day++;
  }
  console.log(`   상점 합계 ${TOTAL_PRICE}별, 아이템 ${ITEMS.length}개, 하루 6곡 B랭크로 ${day}일`);
  assert.ok(day >= 21 && day <= 90, String(day));
});
let fail = 0; for (const r of results) { console.log(r[0].padEnd(4), r[1], r[2] || ''); if (r[0] !== 'ok') fail++; }
console.log(fail ? `${fail}개 실패` : `모두 통과 (${results.length})`); process.exit(fail ? 1 : 0);
