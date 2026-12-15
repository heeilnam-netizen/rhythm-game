// 화면 공유 즉시 거부(클릭 효력 없음) 때 자동 재시도하지 않고 'blocked' + 새 클릭용 단순 옵션 사용하는지
const { chromium } = require('playwright'); const esbuild = require('esbuild');
(async () => {
  const js = esbuild.buildSync({ entryPoints: ['tests/e2e/scan-entry.js'], bundle: true, write: false, format: 'iife' }).outputFiles[0].text;
  const b = await chromium.launch(); const p = await b.newPage();
  await p.goto('http://localhost:9290/nonexistent'); await p.setContent('<html><body></body></html>'); await p.addScriptTag({ content: js });
  const r = await p.evaluate(async () => {
    const calls = []; let mode = 'deny';
    navigator.mediaDevices.getDisplayMedia = async (o) => { calls.push(JSON.stringify(o)); if (mode === 'type' && o.preferCurrentTab) throw new TypeError('bad'); const e = new Error('x'); e.name = 'NotAllowedError'; throw e; };
    const player = { getDuration: () => 60, getAvailablePlaybackRates: () => [1, 2] };
    const out = {};
    for (const [k, m, simple] of [['rich-deny', 'deny', false], ['simple-deny', 'deny', true], ['type-err', 'type', false]]) {
      calls.length = 0; mode = m;
      try { await A.scanYouTubeAudio({ player, simpleShare: simple }); } catch (e) { out[k] = { code: e.code, calls: calls.length, last: calls.at(-1), msg: e.message.slice(0, 30) }; }
    }
    return out;
  });
  console.log(JSON.stringify(r, null, 1));
  const ok = r['rich-deny'].code === 'blocked' && r['rich-deny'].calls === 1 && r['simple-deny'].calls === 1 && r['simple-deny'].last === '{"video":true,"audio":true}' && r['type-err'].calls === 2;
  console.log(ok ? 'PASS' : 'FAIL'); await b.close(); process.exit(ok ? 0 : 1);
})();
