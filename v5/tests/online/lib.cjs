// 온라인 팀 시험 도구 (Playwright). 서버: node tools/serve.mjs 9203 out/online + node tests/online/nostr-relay.mjs 9213
const { chromium, devices } = require('/opt/node22/lib/node_modules/playwright');
const BASE = process.env.BASE || 'http://localhost:9203/';
const RELAY = process.env.RELAY || 'ws://localhost:9213';
const SHOT = __dirname + '/shots/';
const W = (ms) => new Promise((r) => setTimeout(r, ms));
let browser;
async function getBrowser() { if (!browser) browser = await chromium.launch(); return browser; }
async function client(label, { phone = false, landscape = false, skewMs = 0, name, character = 'ari' } = {}) {
  const b = await getBrowser();
  let opts = phone ? { ...devices['iPhone 13'] } : { viewport: { width: 1366, height: 768 } };
  if (phone && landscape) opts = { ...devices['iPhone 13 landscape'] };
  const ctx = await b.newContext(opts);
  await ctx.addInitScript((skew) => {
    window.__real = () => performance.timeOrigin + performance.now();
    if (skew) { const RN = Date.now.bind(Date); Date.now = () => RN() + skew; }
    // 계약 시그니처대로 움직이는 가짜 엔진 (엔진 startGame이 아직 스텁이라서)
    window.__engineMarks = [];
    window.__onlineEngine = function (root, opts) {
      const dur = window.__fakeDur || 6000, skill = window.__fakeSkill || 0.8;
      root.innerHTML = '<div class="fake-engine" style="flex:1;display:flex;gap:8px;padding:8px;background:#111;color:#fff"><div class="fe-lanes" style="flex:1;border:1px solid #444;display:flex;align-items:center;justify-content:center;font-size:28px">가짜 노트판 <span class="fe-cd"></span></div><div class="fe-side" style="width:240px"></div></div>';
      opts.sideSlot && opts.sideSlot(root.querySelector('.fe-side'));
      const startLocal = opts.startAtEpochMs ? opts.startAtEpochMs + (opts.clockOffsetMs || 0) : Date.now() + 1500;
      let score = 0, combo = 0, maxCombo = 0, hits = 0, n = 0, phase = 'countdown', stopped = false;
      const moods = ['basic', 'happy', 'hype', 'worry', 'cry'];
      const tick = setInterval(() => {
        const now = Date.now();
        if (phase === 'countdown') { root.querySelector('.fe-cd').textContent = Math.ceil((startLocal - now) / 1000); if (now >= startLocal) { phase = 'playing'; window.__engineMarks.push({ kind: 'start', real: window.__real(), playId: opts.playId }); } }
        if (phase === 'playing') {
          n++; if (Math.random() < skill) { hits++; combo++; score += 2000; } else combo = 0; maxCombo = Math.max(maxCombo, combo);
          const st = { t: (now - startLocal) / 1000, lengthSec: dur / 1000, score, combo, maxCombo, accuracy: hits / n * 100, gauge: Math.min(100, hits), mood: moods[Math.floor(n / 8) % 5], phase };
          opts.onState && opts.onState(st);
          if (now - startLocal >= dur) { phase = 'ended'; clearInterval(tick);
            opts.onFinish({ playId: opts.playId, songKey: 'original:' + (opts.song.id || opts.song.videoId), title: 'fake', songType: opts.song.type, difficulty: opts.difficulty, score: Math.min(1000000, score), maxCombo, accuracy: hits / n * 100, counts: { perfect: hits, great: 0, good: 0, miss: n - hits, break: 0, empty: 0 }, totalNotes: n, rank: 'A', cleared: true, durationSec: dur / 1000, quit: false }); }
        }
      }, 50);
      window.__fakeCtrl = { quit() { if (stopped) return; stopped = true; clearInterval(tick); opts.onQuit && opts.onQuit(); } };
      return { pause() {}, resume() {}, quit() { stopped = true; clearInterval(tick); }, getState() { return { score, combo }; } };
    };
  }, skewMs);
  const page = await ctx.newPage();
  const c = { label, ctx, page, logs: [], name: name || label, character };
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') c.logs.push(m.type() + ': ' + m.text().slice(0, 300)); });
  page.on('pageerror', (e) => c.logs.push('pageerror: ' + e.message));
  return c;
}
async function open(c, hash = '') {
  await c.page.goto(BASE + '?test=1&relay=' + encodeURIComponent(RELAY) + hash, { waitUntil: 'load' });
  await c.page.waitForFunction(() => window.__online, null, { timeout: 10000 });
}
async function ensureProfile(c) {
  await c.page.evaluate(({ name, character }) => { const P = window.__online.Profiles; if (!P.current()) { if (P.list().length) P.select(P.list()[0].id); else P.create({ name, character }); } }, { name: c.name, character: c.character });
}
async function toOnline(c, room) {
  await c.page.evaluate((room) => { const O = window.__online; if (O.current()?.name !== 'online') return O.go('online', room ? { room } : {}); }, room || null);
  await c.page.waitForSelector('.on-join-btn, .on-code', { timeout: 10000 });
}
async function shot(c, name) { await c.page.screenshot({ path: SHOT + name + '.png' }); return SHOT + name + '.png'; }
const st = (c) => c.page.evaluate(() => { const S = window.__online.S; return { status: S.status, role: S.role, code: S.code, phase: S.st?.phase, round: S.st?.round, guest: S.st?.guest && { name: S.st.guest.name, ready: S.st.guest.ready, conn: S.st.guest.conn, where: S.st.guest.where }, screen: window.__online.current()?.name, offset: S.offset, rtt: S.rtt, peerConn: S.peerConn, chat: S.chat.length, lastResult: S.lastResult && S.lastResult.round }; });
module.exports = { toOnline, client, open, ensureProfile, shot, st, W, BASE, RELAY, SHOT, getBrowser, close: async () => browser && browser.close() };
