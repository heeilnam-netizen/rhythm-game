// 의상별 표시 점검: 모든 의상 지급 → 각 의상 착용 후 상점·홈 화면 촬영 + 이미지가 상자 밖으로 잘리는지 측정
const { chromium } = require('playwright'); const URL = process.argv[2] || 'http://localhost:9290/';
const CHAR = process.argv[3] || 'ari';
(async () => { const { devices } = require('playwright'); const VP = process.argv[4]; const b = await chromium.launch(); const p = await b.newPage(VP ? devices[VP] : { viewport: { width: 1366, height: 768 } }); const out = [];
  p.on('pageerror', (e) => out.push('ERR ' + e.message));
  await p.goto(URL); await p.waitForTimeout(500); await p.fill('input', '옷'); 
  await p.locator('.ch-pick, [role=radio], button').filter({ hasText: { ari: '아리', jun: '준', sera: '세라' }[CHAR] || '아리' }).first().click().catch(() => {});
  await p.getByText('무대에 오르기').click(); await p.waitForTimeout(700);
  const outfits = ['outfit-basic', 'outfit-cheer', 'outfit-dress', 'outfit-jacket', 'outfit-holo'];
  for (const o of outfits) {
    await p.evaluate((o) => { const k = 'sb5:profiles'; const d = JSON.parse(localStorage.getItem(k)); const pr = d.list.find((x) => x.id === d.currentId); pr.stars = 99999; pr.owned = [...new Set([...pr.owned, o])]; pr.equip.outfit = o; localStorage.setItem(k, JSON.stringify(d)); }, o);
    for (const scr of ['shop', 'home']) {
      await p.reload(); await p.waitForTimeout(600);
      if (scr === 'shop') { await p.locator('nav button, nav a, [role=tab]').filter({ hasText: '꾸미기' }).first().click(); await p.waitForTimeout(1200); }
      else await p.waitForTimeout(800);
      const m = await p.evaluate(() => [...document.querySelectorAll('.ch-av')].filter((a) => a.dataset.view !== 'mini').map((a) => {
        const box = a.getBoundingClientRect(); const im = [...a.querySelectorAll('.ch-main img.ch-img.on, .ch-figpos.ch-main img.on')][0];
        if (!im) return a.dataset.view + ' noimg';
        // 투명 여백 제외 실제 그림 범위(대략): 이미지 상자 기준 x 74..438 / 512, y 33..897 / 900
        const r = im.getBoundingClientRect(); const sx = r.width / (im.naturalWidth || 540), sy = r.height / (im.naturalHeight || 900);
        const fig = { l: r.left + 74 * sx, r: r.left + 438 * sx, t: r.top + 33 * sy, b: r.top + 897 * sy };
        const cut = { left: Math.max(0, box.left - fig.l) | 0, right: Math.max(0, fig.r - box.right) | 0, top: Math.max(0, box.top - fig.t) | 0, bottom: Math.max(0, fig.b - box.bottom) | 0 };
        return a.dataset.view + ' ' + a.dataset.outfit + ' nat=' + im.naturalWidth + 'x' + im.naturalHeight + ' box=' + (box.width | 0) + 'x' + (box.height | 0) + ' cut=' + JSON.stringify(cut);
      }));
      out.push(o + ' @' + scr + ': ' + m.join(' | '));
      await p.screenshot({ path: `tests/e2e/shots/outfit/${CHAR}-${o}-${scr}${VP ? '-' + VP.replace(/ /g, '_') : ''}.png` });
    }
  }
  console.log(out.join('\n')); await b.close(); })().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
