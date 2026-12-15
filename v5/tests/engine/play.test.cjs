// 브라우저 자동 플레이 회귀 시험: NODE_PATH=/opt/node-tools/node_modules node tests/engine/play.test.cjs
// (먼저 node tests/engine/build-harness.mjs, node tools/serve.mjs 9202 out/engine)
const fs = require('fs');
const { open, autoplay, chromium } = require('./pw.cjs');
const res = []; const ok = (name, cond, info) => { res.push({ name, ok: !!cond, info }); console.log(cond ? 'OK  ' : 'FAIL', name, typeof info === 'string' ? info : JSON.stringify(info)); };
const W = { p: 45, g: 90, d: 145 };
const expect = (ms) => { const a = Math.abs(ms); return a <= W.p ? 'perfect' : a <= W.g ? 'great' : a <= W.d ? 'good' : ms > 0 ? 'miss' : 'empty'; };

async function perfectRun(browser, q, name, extra) {
  const s = await open(q, 'desktop', { browser });
  await s.page.waitForFunction(() => window.__H.game && window.__H.game.judge && ['countdown', 'playing'].includes(window.__H.game.phase));
  if (extra) await extra(s.page);
  const r = await autoplay(s.page, `() => ({ off: 0 })`);
  await s.page.waitForTimeout(2500);
  const n = await s.page.evaluate(() => window.__H.results.length);
  const errs = r.log.map((x) => Math.abs(x.err)); errs.sort((a, b) => a - b);
  const R = r.results[0] || {};
  ok(name, R.score === 1000000 && R.rank === 'S' && n === 1, { score: R.score, counts: R.counts, totalNotes: R.totalNotes, onFinish: n, inputErrP95ms: errs[Math.floor(errs.length * 0.95)]?.toFixed(2), errs: s.errs });
  await s.close(); return R;
}
async function boundaryRun(browser) {
  const s = await open('song=mid&diff=normal&keys=5', 'desktop', { browser });
  await s.page.waitForFunction(() => window.__H.game && window.__H.game.judge);
  const OFFS = [0, 20, -20, 40, -40, 50, -50, 85, -85, 95, -95, 140, -140, 155];
  const r = await autoplay(s.page, `(n, i) => ({ off: [${OFFS}][i % ${OFFS.length}], release: n.end ? (i % 3 === 0 ? -300 : i % 3 === 1 ? -100 : 30) : undefined })`);
  await s.page.waitForTimeout(1500);
  const evs = await s.page.evaluate(() => window.__H.events);
  const notes = await s.page.evaluate(() => window.__H.game.judge.notes.map((n) => ({ i: n.i, end: n.end, head: n.head, tail: n.tail })));
  let mismatch = 0; const detail = {};
  notes.forEach((n, k) => {
    const off = OFFS[k % OFFS.length]; const want = expect(off);
    const got = n.head; const w = want === 'empty' ? 'miss' : want; // 너무 이르면 빈 타격 후 그 노트는 MISS
    if (got !== w) { mismatch++; detail[`${off}:${got}`] = (detail[`${off}:${got}`] || 0) + 1; }
  });
  const longs = notes.filter((n) => n.end && n.head !== 'miss');
  const brk = longs.filter((n) => n.tail === 'break').length;
  const R = r.results[0];
  ok('판정 경계(±45/90/145, 경계 근처 ±5ms)', mismatch === 0, { notes: notes.length, mismatch, detail });
  ok('롱노트 일찍 떼기 → BREAK 집계, 결과 반영', R && R.counts.break === brk && brk > 0 && R.totalNotes === notes.length + notes.filter((n) => n.end).length, { break: brk, counts: R && R.counts, acc: R && R.accuracy, rank: R && R.rank });
  ok('빈 타격 이벤트', evs.some((e) => e.judge === 'empty') && R.counts.empty > 0, { empty: R.counts.empty });
  await s.close();
}
async function pauseRun(browser) {
  return perfectRun(browser, 'song=neon&diff=easy&avatar=0', '일시정지(Esc 2초)·재개 후에도 전부 PERFECT', async (page) => {
    page.waitForFunction(() => window.__H.game.songTime() > 15, null, { timeout: 60000 }).then(async () => {
      await page.keyboard.press('Escape'); await page.waitForTimeout(2000);
      const ph = await page.evaluate(() => window.__H.game.phase); await page.screenshot({ path: 'tests/engine/shots/pause_desktop.png' });
      await page.keyboard.press('Escape'); console.log('  paused phase =', ph);
    });
  });
}
(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  await Promise.all([
    perfectRun(browser, 'song=hyper&diff=hard&keys=7&avatar=0', '하이퍼 어려움 7K 자동 PERFECT = 1,000,000 · onFinish 1번'),
    boundaryRun(browser),
    pauseRun(browser),
  ]);
  await browser.close();
  fs.mkdirSync('tests/engine/results', { recursive: true }); fs.writeFileSync('tests/engine/results/play.json', JSON.stringify(res, null, 1));
  console.log(`play: ${res.filter((r) => r.ok).length} 통과, ${res.filter((r) => !r.ok).length} 실패`);
})();
