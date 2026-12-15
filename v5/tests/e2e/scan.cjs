// 2배속 스캔 시험: 가짜 유튜브 플레이어 + 가짜 화면 공유(음높이가 오르내리는 멜로디, 박자 BPM)
const { chromium } = require('playwright'); const esbuild = require('esbuild'); const fs = require('fs');
const BPM = +process.argv[2] || 128, FB = +process.argv[3] || 0.6, DUR = 40;
(async () => {
  const js = esbuild.buildSync({ entryPoints: ['tests/e2e/scan-entry.js'], bundle: true, write: false, format: 'iife', plugins: [] }).outputFiles[0].text;
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }); const p = await b.newPage();
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto('http://localhost:9290/nonexistent'); await p.setContent('<html><body></body></html>'); await p.addScriptTag({ content: js });
  const r = await p.evaluate(async ({ BPM, FB, DUR }) => {
    const RATE = 2; const ctx = new AudioContext(); const dest = ctx.createMediaStreamDestination();
    let t0 = 0; let playing = false; let rate = 1;
    const notesHz = [262, 294, 330, 392, 440, 523, 587, 659];
    const melody = []; // 멜로디 음 순서(박마다)
    const player = {
      getDuration: () => DUR, getAvailablePlaybackRates: () => [0.25, 0.5, 1, 1.5, 2],
      seekTo() {}, setPlaybackRate(r) { rate = r; }, pauseVideo() { playing = false; },
      playVideo() {
        playing = true; t0 = ctx.currentTime + 0.05; const spb = 60 / BPM;
        for (let k = 0; FB + k * spb < DUR; k++) {
          const mt = FB + k * spb; const when = t0 + mt / rate;
          const o = ctx.createOscillator(); const g = ctx.createGain();
          const idx = Math.round(3.5 + 3.5 * Math.sin(k / 3)); melody.push(idx);
          o.frequency.value = notesHz[idx]; o.type = 'triangle';
          g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(0.6, when + 0.004); g.gain.exponentialRampToValueAtTime(0.001, when + 0.12);
          o.connect(g); g.connect(dest); o.start(when); o.stop(when + 0.14);
        }
      },
      // 실제 API처럼 값이 250ms마다만 갱신됨
      getCurrentTime() { if (!playing) return 0; const now = ctx.currentTime; const q = Math.floor((now - t0) / 0.25) * 0.25; return Math.max(0, Math.min(DUR, q * rate)); },
      getPlayerState() { if (!playing) return 2; return (ctx.currentTime - t0) * rate >= DUR ? 0 : 1; },
    };
    navigator.mediaDevices.getDisplayMedia = async () => { const cv = document.createElement('canvas'); const vs = cv.captureStream(1); return new MediaStream([...vs.getVideoTracks(), ...dest.stream.getAudioTracks()]); };
    const w0 = performance.now();
    const r = await window.A.scanYouTubeAudio({ player, lengthSec: DUR, rate: RATE });
    const ch = window.A.buildCustomChart({ bpm: r.bpm, firstBeat: r.firstBeat, lengthSec: DUR, difficulty: 'normal', keys: 7, env: r.env, seed: 1 });
    // 노트 시각이 실제 박에 얼마나 가까운지, 레인이 멜로디 높낮이를 따르는지
    const spb = 60 / BPM; const errs = []; const pairs = [];
    for (const n of ch.notes) { const k = Math.round((n.time - FB) / spb); const e = n.time - (FB + k * spb); if (Math.abs(e) < spb / 2) { errs.push(e * 1000); if (melody[k] != null && Math.abs(e) < 0.03) pairs.push([melody[k], n.lane]); } }
    // 순위 상관
    const rank = (a) => { const s = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]); const r = new Array(a.length); s.forEach(([, i], j) => r[i] = j); return r; };
    const ra = rank(pairs.map((x) => x[0])), rb = rank(pairs.map((x) => x[1])); const n = pairs.length; let d2 = 0; for (let i = 0; i < n; i++) d2 += (ra[i] - rb[i]) ** 2;
    const rho = 1 - 6 * d2 / (n * (n * n - 1));
    errs.sort((a, b) => a - b);
    return { wallSec: ((performance.now() - w0) / 1000).toFixed(1), bpm: r.bpm, firstBeat: r.firstBeat, conf: r.confidence, notes: ch.notes.length, medianErrMs: errs[errs.length >> 1]?.toFixed(1), p90AbsErrMs: errs.map(Math.abs).sort((a, b) => a - b)[Math.floor(errs.length * 0.9)]?.toFixed(1), melodyRankCorr: rho.toFixed(2) };
  }, { BPM, FB, DUR });
  console.log(JSON.stringify(r)); await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
