// 내 노래(파일) 흐름: 파일 넣기 → 자동 분석 → 시작 → 플레이 화면
const { chromium } = require('playwright'); const URL = process.argv[2] || 'http://localhost:9290/'; const WAV = process.argv[3];
(async () => { const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1366, height: 768 } }); const log = [];
  p.on('pageerror', (e) => log.push('ERR ' + e.message));
  const txt = async () => (await p.locator('#screenRoot').innerText()).replace(/\s+/g, ' ').slice(0, 260);
  await p.goto(URL); await p.waitForTimeout(600); await p.fill('input', '파일'); await p.getByText('무대에 오르기').click(); await p.waitForTimeout(800);
  await p.getByText('내 노래로').first().click(); await p.waitForTimeout(600);
  await p.getByText('내 파일').first().click(); await p.waitForTimeout(300);
  await p.locator('input[type=file]').first().setInputFiles(WAV); await p.waitForTimeout(1500);
  log.push('step1: ' + await txt());
  for (let i = 0; i < 4; i++) { const nx = p.locator('button:not([disabled])').filter({ hasText: /^다음|분석|시작|무대/ }).last(); if (!(await nx.count())) break;
    log.push('click: ' + (await nx.innerText()).trim()); await nx.click(); await p.waitForTimeout(6000); log.push('now: ' + await p.evaluate(() => document.querySelector('#screenRoot section')?.className) + ' | ' + await txt());
    if (await p.evaluate(() => !!document.querySelector('.screen-play'))) break; }
  await p.screenshot({ path: 'tests/e2e/shots/m-final.png' });
  console.log(log.join('\n')); await b.close(); })().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
