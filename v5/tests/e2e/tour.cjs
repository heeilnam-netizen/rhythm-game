// 화면 순회: 꾸미기·기록·설정·보정·내 노래·아이디 관리. 콘솔 오류와 화면 이름 기록
const { chromium } = require('playwright'); const URL = process.argv[2] || 'http://localhost:9290/';
(async () => { const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1366, height: 768 } }); const log = [];
  p.on('pageerror', (e) => log.push('ERR ' + e.message)); p.on('console', (m) => m.type() === 'error' && !/ERR_TUNNEL/.test(m.text()) && log.push('CON ' + m.text()));
  await p.goto(URL); await p.waitForTimeout(600); await p.fill('input', '투어'); await p.getByText('무대에 오르기').click(); await p.waitForTimeout(800);
  const scr = () => p.evaluate(() => document.querySelector('#screenRoot section')?.className);
  for (const [tab, shot] of [['꾸미기', 'shop'], ['기록', 'records'], ['설정', 'settings']]) {
    await p.locator('nav button, nav a, [role=tab]').filter({ hasText: tab }).first().click(); await p.waitForTimeout(900); log.push(tab + ' -> ' + await scr()); await p.screenshot({ path: `tests/e2e/shots/t-${shot}.png` }); }
  // 상점에서 첫 번째 살 수 있는 아이템 사기 시도
  await p.locator('nav button, nav a, [role=tab]').filter({ hasText: '꾸미기' }).first().click(); await p.waitForTimeout(700);
  const buy = p.locator('button:not([disabled])').filter({ hasText: /사기|구매/ }).first(); log.push('buy buttons: ' + await p.locator('button').filter({ hasText: /사기|구매/ }).count());
  if (await buy.count()) { await buy.click(); await p.waitForTimeout(500); const ok = p.locator('.modal button.btn-primary'); if (await ok.count()) await ok.click(); await p.waitForTimeout(500); log.push('stars after buy: ' + (await p.locator('#shellHeader').innerText()).replace(/\s+/g, ' ')); }
  await p.screenshot({ path: 'tests/e2e/shots/t-shop-after.png' });
  // 내 노래
  await p.locator('nav button, nav a, [role=tab]').filter({ hasText: '플레이' }).first().click(); await p.waitForTimeout(600);
  await p.getByText('내 노래로').first().click(); await p.waitForTimeout(800); log.push('mysong -> ' + await scr());
  await p.screenshot({ path: 'tests/e2e/shots/t-mysong.png' });
  const yt = p.locator('input[type=url], input[placeholder*=youtu], input[placeholder*=유튜브]').first();
  if (await yt.count()) { await yt.fill('https://youtu.be/dQw4w9WgXcQ'); await p.waitForTimeout(800); log.push('mysong after url: ' + (await p.locator('#screenRoot').innerText()).replace(/\s+/g, ' ').slice(0, 250)); }
  else { const t = p.getByText(/유튜브/).first(); if (await t.count()) { await t.click(); await p.waitForTimeout(600); } log.push('mysong text: ' + (await p.locator('#screenRoot').innerText()).replace(/\s+/g, ' ').slice(0, 250)); }
  await p.screenshot({ path: 'tests/e2e/shots/t-mysong2.png' });
  console.log(log.join('\n')); await b.close(); })().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
