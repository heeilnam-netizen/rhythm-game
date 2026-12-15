// 유튜브 경로 시험: 라이브 흉내 음원을 가짜 플레이어가 2배속으로 재생 → 화면 소리 공유(가짜)로 스캔 → 채보
const { chromium } = require('playwright'); const esbuild = require('esbuild');
const BPM = +process.argv[2] || 146;
(async () => {
  const js = esbuild.buildSync({ entryPoints: ['tests/beat/scan-entry.js'], bundle: true, write: false, format: 'iife' }).outputFiles[0].text;
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }); const p = await b.newPage();
  p.on('pageerror', (e) => console.log('ERR', e.message)); p.on('console', (m) => m.type() === 'error' && console.log('CON', m.text()));
  await p.goto('http://localhost:9290/nonexistent'); await p.setContent('<html><body></body></html>'); await p.addScriptTag({ content: js });
  const r = await p.evaluate(async ({ BPM }) => {
    const { x, sr, truth, total } = window.T.synthLive({ bpm: BPM, seed: 7, sr: 44100 });
    const ctx = new AudioContext(); const dest = ctx.createMediaStreamDestination();
    const buf = ctx.createBuffer(1, x.length, sr); buf.copyToChannel(x, 0);
    let t0 = 0, playing = false, rate = 1, src = null;
    const player = {
      getDuration: () => total, getAvailablePlaybackRates: () => [0.5, 1, 1.5, 2],
      seekTo() {}, setPlaybackRate(r) { rate = r; }, pauseVideo() { playing = false; try { src?.stop(); } catch {} },
      playVideo() { if (playing) return; playing = true; src = ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = rate; src.connect(dest); t0 = ctx.currentTime + 0.05; src.start(t0); },
      getCurrentTime() { if (!playing) return 0; const q = Math.floor((ctx.currentTime - t0) / 0.25) * 0.25; return Math.max(0, Math.min(total, q * rate)); },
      getPlayerState() { if (!playing) return 2; return (ctx.currentTime - t0) * rate >= total ? 0 : 1; },
      getVideoData: () => ({ video_id: 'fake' }),
    };
    navigator.mediaDevices.getDisplayMedia = async () => { const cv = document.createElement('canvas'); const vs = cv.captureStream(1); return new MediaStream([...vs.getVideoTracks(), ...dest.stream.getAudioTracks()]); };
    const res = await window.T.scanYouTubeAudio({ player, lengthSec: total, rate: 2 });
    const spb = 60 / truth.bpm;
    const phaseErr = ((((res.firstBeat - truth.firstBeat) / (60 / res.bpm)) % 1 + 1.5) % 1 - 0.5) * (60 / res.bpm) * 1000;
    const spans = window.T.detectMusicSpans(res.env, res.bpm, res.firstBeat, 1.5, total - 1.5);
    const ch = window.T.buildCustomChart({ bpm: res.bpm, firstBeat: res.firstBeat, lengthSec: total, difficulty: 'normal', keys: 7, env: res.env, seed: 1 });
    const ts = ch.notes.map((n) => n.time);
    const ev = [...truth.kicks, ...truth.snares, ...truth.melody.map((m) => m.t)].sort((a, b) => a - b);
    const d = ts.filter((t) => t >= truth.musicStart && t <= truth.musicEnd).map((t) => Math.min(...ev.map((e) => Math.abs(e - t))) * 1000).sort((a, b) => a - b);
    const signed = ts.filter((t) => t >= truth.musicStart && t <= truth.musicEnd).map((t) => { let best = 9; for (const e of ev) if (Math.abs(e - t) < Math.abs(best)) best = t - e; return best * 1000; }).sort((a, b) => a - b);
    return { estBpm: res.bpm, conf: res.confidence, phaseErrMs: +phaseErr.toFixed(1), spans: (spans || []).map((s) => s.start.toFixed(2) + '~' + s.end.toFixed(2)).join(','), truth: truth.musicStart.toFixed(2) + '~' + truth.musicEnd.toFixed(2), notes: ts.length, outside: ts.filter((t) => t < truth.musicStart - 0.2 || t > truth.musicEnd + 0.3).length, medSignedMs: signed[signed.length >> 1]?.toFixed(1), p90AbsMs: d[Math.floor(d.length * 0.9)]?.toFixed(1) };
  }, { BPM });
  console.log(JSON.stringify(r)); await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
