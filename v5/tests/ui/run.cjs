// UI 팀 Playwright 점검. 실행: NODE_PATH=/opt/node-tools/node_modules node tests/ui/run.cjs [기기...]
// 서버: node tools/serve.mjs 9201 out/ui
const { chromium, devices } = require('playwright');
const path = require('path'); const fs = require('fs');
const URL = process.env.UI_URL || 'http://localhost:9201/';
const SHOTS = path.join(__dirname, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const DEV = {
  desk: { viewport: { width: 1366, height: 768 } },
  mport: { ...devices['iPhone 13'] },
  mland: { ...devices['iPhone 13 landscape'] },
  tport: { ...devices['iPad Mini'] },
  tland: { ...devices['iPad Mini landscape'] },
};
function wav(sec = 4, bpm = 120) { // 클릭 소리 wav 만들기
  const sr = 22050, n = sr * sec, buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  const per = Math.round(sr * 60 / bpm);
  for (let i = 0; i < n; i++) { const k = i % per; const v = k < 800 ? Math.sin(i * 0.3) * (1 - k / 800) * 20000 : 0; buf.writeInt16LE(v | 0, 44 + i * 2); }
  return buf;
}
const results = [];
function check(dev, name, ok, info = '') { results.push({ dev, name, ok: !!ok, info }); if (!ok) console.log(`  ✗ [${dev}] ${name} ${info}`); }

async function audit(page) {
  return page.evaluate(() => {
    const small = []; const over = [];
    document.querySelectorAll('button,a,input:not([type=range]):not([type=file]),select,label.ui-drop,[role=button],summary').forEach((el) => {
      const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
      if (!r.width || !r.height || cs.visibility === 'hidden' || el.closest('[hidden]')) return;
      if (r.bottom < 0 || r.top > innerHeight) return;
      if (r.width < 43.5 || r.height < 43.5) small.push(`${el.className || el.tagName}[${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 12)}] ${Math.round(r.width)}x${Math.round(r.height)}`);
    });
    const sw = document.documentElement.scrollWidth;
    document.querySelectorAll('#app *').forEach((el) => { const r = el.getBoundingClientRect(); if (r.width && r.right > innerWidth + 1 && !el.closest('.ui-seg,.ui-yt-box')) over.push((el.className || el.tagName).toString().slice(0, 30) + ' ' + Math.round(r.right)); });
    return { small, over: over.slice(0, 8), sw, vw: innerWidth };
  });
}

async function run(devName) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...DEV[devName], deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'error') logs.push('console.error: ' + m.text()); });
  page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, `${devName}_${n}.png`) });
  const tap = (sel) => page.locator(sel).first().click({ timeout: 5000 });
  const auditHere = async (where) => { const a = await audit(page); check(devName, `44px ${where}`, a.small.length === 0, a.small.join(', ')); check(devName, `가로넘침 ${where}`, a.over.length === 0 && a.sw <= a.vw, a.over.join(', ')); };

  await page.goto(URL); await page.waitForTimeout(500);
  check(devName, 'welcome 첫 화면', await page.locator('.screen-welcome').count());
  await shot('01_welcome'); await auditHere('welcome');
  // 빈 이름 → 입력칸 바로 아래 오류
  await tap('#wcSubmit'); await page.waitForTimeout(400);
  const errBox = await page.evaluate(() => { const i = document.querySelector('#wcName').getBoundingClientRect(); const e = document.querySelector('#wcNameErr').getBoundingClientRect(); return { gap: e.top - i.bottom, top: e.top, vh: innerHeight, text: document.querySelector('#wcNameErr').textContent }; });
  check(devName, '빈 이름 오류가 입력칸 바로 아래·화면 안', errBox.text && errBox.gap >= 0 && errBox.gap < 20 && errBox.top > 0 && errBox.top < errBox.vh, JSON.stringify(errBox));
  await shot('02_welcome_err');
  await page.fill('#wcName', '민지'); await tap('#wcSubmit'); await page.waitForTimeout(500);
  check(devName, '아이디 만들고 home', await page.locator('.screen-home').count());
  await shot('03_home'); await auditHere('home');

  // 곡 고르기
  await tap('#homePlay'); await page.waitForTimeout(300);
  await shot('04_songs'); await auditHere('songs');
  await tap('.ui-song[data-song]'); await page.waitForTimeout(300);
  check(devName, '곡 누르면 확인 창', await page.locator('.modal').count());
  await shot('05_song_confirm');
  await page.keyboard.press('Escape'); await page.waitForTimeout(250);
  check(devName, 'Esc로 창 닫힘', (await page.locator('.modal').count()) === 0);
  await tap('.ui-song[data-song]'); await page.waitForTimeout(300);
  // 배경 클릭으로 닫기
  await page.mouse.click(5, 5); await page.waitForTimeout(250);
  check(devName, '배경 클릭으로 창 닫힘', (await page.locator('.modal').count()) === 0);
  await tap('.ui-song[data-song]'); await page.waitForTimeout(300);
  // 포커스 가두기: Tab 여러 번 해도 모달 안
  for (let i = 0; i < 6; i++) await page.keyboard.press('Tab');
  check(devName, '포커스가 창 안에 갇힘', await page.evaluate(() => !!document.activeElement.closest('.modal')));
  await page.locator('.modal .btn-primary').click(); await page.waitForTimeout(400);
  check(devName, '플레이 모드에서 셸 숨김', await page.evaluate(() => document.body.classList.contains('play-mode') && getComputedStyle(document.getElementById('shellHeader')).display === 'none' && getComputedStyle(document.getElementById('shellTabs')).display === 'none'));
  await shot('06_play');
  // 플레이 중 뒤로 가기 → 확인 창
  await page.goBack(); await page.waitForTimeout(400);
  const askLeave = await page.locator('.modal').count();
  check(devName, '플레이 중 뒤로 → 그만둘까요 확인', askLeave);
  if (askLeave) { await shot('06b_play_leave'); await page.locator('.modal .btn-ghost').click(); await page.waitForTimeout(200); }
  await page.waitForSelector('.screen-result', { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(600);
  check(devName, '결과 화면', await page.locator('.screen-result').count());
  await shot('07_result'); await auditHere('result');
  const btnVisible = await page.evaluate(() => { const r = document.querySelector('#resRetry').getBoundingClientRect(); return r.bottom <= innerHeight && r.top >= 0; });
  check(devName, '결과 버튼이 스크롤 없이 보임', btnVisible);

  // 내 노래 마법사
  await tap('#resList'); await page.waitForTimeout(300);
  await tap('.ui-song-mine'); await page.waitForTimeout(300);
  await shot('08_mysong1'); await auditHere('mysong1');
  await tap('.ui-src-tile[data-src=youtube]'); await page.waitForTimeout(200);
  await tap('#wizYtLoad'); await page.waitForTimeout(200);
  check(devName, '빈 유튜브 링크 오류', (await page.textContent('#wizYtErr')).length > 0);
  await page.fill('#wizYt', 'https://youtu.be/dQw4w9WgXcQ'); await tap('#wizYtLoad'); await page.waitForTimeout(800);
  check(devName, '유튜브 길이 직접 입력칸', await page.locator('#wizLenM').count());
  await page.fill('#wizLenM', '3'); await page.fill('#wizLenS', '20'); await page.waitForTimeout(100);
  check(devName, '길이 입력 후 다음 가능', await page.locator('#wizNext1:not([disabled])').count());
  await shot('09_mysong_yt'); await auditHere('mysong-yt');
  // 파일로 바꾸기
  await tap('.ui-src-tile[data-src=file]'); await page.waitForTimeout(200);
  await page.setInputFiles('#wizFile', { name: 'my-beat.wav', mimeType: 'audio/wav', buffer: wav() });
  await page.waitForTimeout(800);
  await shot('10_mysong_file');
  await tap('#wizNext1'); await page.waitForTimeout(900);
  await shot('11_mysong_bpm_auto'); await auditHere('mysong-bpm');
  await tap('.ui-seg-btn[data-value=tap]'); await page.waitForTimeout(200);
  for (let i = 0; i < 5; i++) { await tap('#wizTap'); await page.waitForTimeout(500); }
  await shot('12_mysong_tap');
  await tap('.ui-seg-btn[data-value=share]'); await page.waitForTimeout(200);
  await shot('13_mysong_share');
  await tap('.ui-seg-btn[data-value=num]'); await page.waitForTimeout(200);
  await page.fill('#wizBpm', '500'); await page.waitForTimeout(100);
  check(devName, 'BPM 범위 오류', (await page.textContent('#wizBpmErr')).length > 0);
  await page.fill('#wizBpm', '128'); await page.waitForTimeout(100);
  await tap('#wizNext2'); await page.waitForTimeout(300);
  await shot('14_mysong_confirm'); await auditHere('mysong3');
  await tap('#wizStart'); await page.waitForTimeout(300);
  check(devName, '내 노래로 플레이 시작', await page.locator('.screen-play').count());
  await page.waitForSelector('.screen-result', { timeout: 8000 }).catch(() => {});
  await tap('#resList'); await page.waitForTimeout(300);
  check(devName, '결과 → 내 노래로 돌아옴(3단계 유지)', await page.locator('#wizStart').count());

  // 설정
  await tap('.ui-tab[data-tab=settings]'); await page.waitForTimeout(300);
  await shot('15_settings'); await auditHere('settings');
  // 아이디 화면 + 두 번째 아이디
  await tap('.ui-hd-who'); await page.waitForTimeout(300);
  await tap('.ui-prof-add'); await page.waitForTimeout(300);
  await page.fill('#wcName', '민지'); await page.waitForTimeout(100);
  check(devName, '중복 이름 실시간 오류', (await page.textContent('#wcNameErr')).includes('이미'));
  await page.fill('#wcName', '아빠'); await tap('#wcSubmit'); await page.waitForTimeout(400);
  await tap('.ui-hd-who'); await page.waitForTimeout(300);
  await shot('16_profiles'); await auditHere('profiles');
  await page.goto(URL); await page.waitForTimeout(400);
  await tap('.ui-tab[data-tab=shop]'); await page.waitForTimeout(300); await shot('17_shop');
  check(devName, '콘솔 오류 0', logs.length === 0, logs.join(' | '));
  await browser.close();
}

(async () => {
  const which = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(DEV);
  for (const d of which) { console.log('▶', d); try { await run(d); } catch (e) { check(d, '스크립트 진행', false, e.message.split('\n')[0]); } }
  const fail = results.filter((r) => !r.ok);
  console.log(`\n${results.length - fail.length}/${results.length} 통과`);
  fs.writeFileSync(path.join(__dirname, 'results.json'), JSON.stringify(results, null, 1));
})();
