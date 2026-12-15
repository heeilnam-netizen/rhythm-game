// Playwright 공통 도구. 실행: NODE_PATH=/opt/node-tools/node_modules node tests/engine/<시험>.cjs
const { chromium } = require('playwright');
const BASE = process.env.EN_BASE || 'http://localhost:9202';
const DEVICES = {
  desktop: { viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 },
  iphoneP: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
  iphoneL: { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
  ipad: { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  ipadL: { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};
async function open(query = '', dev = 'desktop', { browser } = {}) {
  const own = !browser;
  browser = browser || await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext(DEVICES[dev]);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto(`${BASE}/harness.html?${query}`);
  return { browser, ctx, page, errs, close: async () => { await ctx.close(); if (own) await browser.close(); } };
}
/** 페이지 안 자동 플레이: plan(note, i) → {off(ms), hold?: 'full'|ms(일찍 떼기), skip} 을 키보드 이벤트로 */
async function autoplay(page, planSrc, { timeoutMs = 200000 } = {}) {
  return page.evaluate(([src, timeoutMs]) => new Promise((resolve) => {
    const plan = eval('(' + src + ')');
    const g = window.__H.game; const map = g.map; const notes = g.judge.notes;
    const acts = [];
    notes.forEach((n, i) => {
      const p = plan(n, i) || {}; if (p.skip) return;
      const off = (p.off || 0) / 1000;
      acts.push({ t: n.time + off, type: 'down', lane: n.lane, i });
      let up;
      if (n.end) up = p.release != null ? n.end + p.release / 1000 : n.end + 0.03;
      else up = n.time + off + 0.035;
      acts.push({ t: up, type: 'up', lane: n.lane, i });
    });
    acts.sort((a, b) => a.t - b.t || (a.type === 'up' ? -1 : 1));
    const log = []; let k = 0; const t0 = performance.now();
    const ch = new MessageChannel();
    ch.port1.onmessage = () => {
      if (window.__H.results.length || performance.now() - t0 > timeoutMs) return resolve({ log, results: window.__H.results, phase: g.phase });
      if (g.phase === 'playing' || g.phase === 'countdown') {
        const now = g.songTime();
        while (k < acts.length && acts[k].t <= now) {
          const a = acts[k++];
          const ev = new KeyboardEvent(a.type === 'down' ? 'keydown' : 'keyup', { code: map[a.lane][0], bubbles: true, cancelable: true });
          if (a.type === 'down') log.push({ i: a.i, err: (g.songTime(ev.timeStamp) - a.t) * 1000 });
          window.dispatchEvent(ev);
        }
      }
      ch.port2.postMessage(0);
    };
    ch.port2.postMessage(0);
  }), [planSrc, timeoutMs]);
}
module.exports = { open, autoplay, DEVICES, BASE, chromium };
