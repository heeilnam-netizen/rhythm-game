// 통합 흐름: 아이디 만들기 → 곡 선택 → 플레이(아무 키 연타 + 정박 입력) → 결과·보상 → 상점 → 휴대폰 가로 플레이 화면
const { chromium, devices } = require('playwright');
const URL = process.argv[2] || 'http://localhost:9290/';
const S = (n) => `tests/e2e/shots/${n}.png`;
(async () => {
  const b = await chromium.launch(); const log = [];
  const ctx = await b.newContext({ viewport: { width: 1366, height: 768 } }); const p = await ctx.newPage();
  p.on('pageerror', (e) => log.push('ERR ' + e.message)); p.on('console', (m) => m.type() === 'error' && log.push('CON ' + m.text()));
  await p.goto(URL); await p.waitForTimeout(800);
  await p.fill('input', '테스트'); await p.getByText('무대에 오르기').click(); await p.waitForTimeout(800);
  log.push('after create: ' + await p.evaluate(() => document.querySelector('#screenRoot section')?.className));
  await p.screenshot({ path: S('01-home') });
  // 곡 선택으로
  const toSongs = p.getByText('곡 고르기').first(); await toSongs.click(); await p.waitForTimeout(600);
  log.push('songs: ' + await p.evaluate(() => document.querySelector('#screenRoot section')?.className));
  await p.screenshot({ path: S('02-songs') });
  const card = p.locator('.screen-songs button, .screen-songs [role=button]').filter({ hasText: /BPM|Lv|레벨/ }).first();
  log.push('song card: ' + (await card.count()) + ' ' + (await card.innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 60));
  await card.click(); await p.waitForTimeout(500);
  const startBtn = p.locator('button').filter({ hasText: /시작|플레이/ }).last(); if (await startBtn.isVisible().catch(() => false)) await startBtn.click();
  await p.waitForTimeout(4000); log.push('play: ' + await p.evaluate(() => document.querySelector('#screenRoot section')?.className + ' playMode=' + document.body.classList.contains('play-mode')));
  await p.screenshot({ path: S('03-play') });
  const keys = ['KeyS', 'KeyD', 'KeyF', 'Space', 'KeyJ', 'KeyK', 'KeyL']; const t0 = Date.now(); let i = 0;
  while (Date.now() - t0 < 150000) { const sec = await p.evaluate(() => document.querySelector('#screenRoot section')?.className || ''); if (!/play/.test(sec)) break;
    const k = keys[i++ % 7]; await p.keyboard.down(k); await p.waitForTimeout(40); await p.keyboard.up(k); await p.waitForTimeout(80); }
  await p.waitForTimeout(2500);
  log.push('after play: ' + await p.evaluate(() => document.querySelector('#screenRoot section')?.className) + ' in ' + ((Date.now() - t0) / 1000 | 0) + 's');
  log.push('result text: ' + (await p.locator('#screenRoot').innerText()).replace(/\s+/g, ' ').slice(0, 300));
  await p.screenshot({ path: S('04-result') });
  await p.evaluate(() => document.querySelector('.modal-back')?.click()); await p.waitForTimeout(300);
  log.push('header: ' + (await p.locator('#shellHeader').innerText()).replace(/\s+/g, ' ').slice(0, 120));
  // 휴대폰 가로 플레이 화면
  const m = await b.newContext({ ...devices['iPhone 13 landscape'] }); const mp = await m.newPage(); mp.on('pageerror', (e) => log.push('M-ERR ' + e.message));
  await mp.goto(URL); await mp.waitForTimeout(800); await mp.fill('input', '폰'); await mp.getByText('무대에 오르기').click(); await mp.waitForTimeout(800);
  await mp.getByText('곡 고르기').first().click(); await mp.waitForTimeout(600);
  await mp.locator('.screen-songs button, .screen-songs [role=button]').filter({ hasText: /BPM|Lv|레벨/ }).first().click(); await mp.waitForTimeout(400);
  const sb = mp.locator('button').filter({ hasText: /시작|플레이/ }).last(); if (await sb.isVisible().catch(() => false)) await sb.click();
  await mp.waitForTimeout(4500); log.push('mobile canvas: ' + await mp.evaluate(() => [...document.querySelectorAll('canvas')].map((c) => c.clientWidth + 'x' + c.clientHeight).join(',')));
  await mp.screenshot({ path: S('05-phone-landscape-play') });
  console.log(log.join('\n')); await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
