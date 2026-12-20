// [소유: UI 팀] 분석 방식 A·B·C 비교: 같은 노래로 세 악보를 나란히 내려보내며, 고른 악보의 건반 소리를 들어 보고 하나를 고름(PC 실행기 + 관리자 전용)
import { h } from '../core/dom.js';
import { modal, confirmDialog } from '../core/router.js';
import { getAudioContext, unlockAudio, SoundBus } from '../engine/audio.js';
import { analyzeYouTubeServer, analyzeYouTubePython, unpackEnv, packEnv } from '../engine/analyze.js';
import { buildCustomChart, hashStr } from '../engine/chart.js';
import { dueNotes, keySound } from '../engine/keysound.js';
import { getGhAuth, isAdmin } from '../engine/ytlibrary.js';
import { chartStyle, diffConfig } from '../engine/chartconfig.js';
import { getSettings, seg, fmtClock } from './common.js';
import { icon } from './icons.js';

const WAYS = [
  { id: 'A', name: '브라우저', run: (id, signal) => analyzeYouTubeServer(id, { signal, keepAudio: true }) },
  { id: 'B', name: 'Python', run: (id, signal) => analyzeYouTubePython(id, { signal }) },
  { id: 'C', name: 'AI', run: (id, signal) => analyzeYouTubePython(id, { signal, ai: true }) },
];
const AHEAD = 1.6; // 화면 위에서 판정선까지 걸리는 시간(초)
const COLORS = ['#ffffff', '#62d8ff', '#ff8ac4', '#62d8ff', '#ffffff', '#62d8ff', '#ffffff'];

/** 이 PC 에 실행기가 켜져 있나(다른 주소로 연 사이트에서도 쓸 수 있음) */
export async function hasLauncher() {
  if (!/^https?:$/.test(location.protocol)) return false;
  const base = /^(localhost|127\.0\.0\.1)$/i.test(location.hostname) ? '' : 'http://localhost:8765';
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 1500);
  try { return (await (await fetch(base + '/__kbrg_alive', { signal: ac.signal })).text()) === 'kbrg5'; } catch { return false; } finally { clearTimeout(t); }
}

/** 게임이 실제로 내는 것과 똑같은 노트(저장본과 같은 40Hz 소리 정보로 만듦) */
export function compareNotes(r, { videoId, difficulty, keys }) {
  return buildCustomChart({
    bpm: r.bpm, firstBeat: r.firstBeat || 0, lengthSec: r.lengthSec || 180, difficulty, keys, hardStyle: chartStyle(),
    diffCfg: difficulty === 'easy' ? null : diffConfig()[difficulty], env: unpackEnv(packEnv(r.env)), seed: hashStr(videoId),
  }).notes.slice().sort((a, b) => a.time - b.time);
}

/** onPick(분석 결과, 'A'|'B'|'C') */
export function openCompare({ videoId, title, onPick }) {
  const ctl = new AbortController(); const keys = getSettings()?.keys === 7 ? 7 : 5;
  let closed = false; let raf = 0; let timer = 0; let bus = null; let songGain = null; let node = null; let buffer = null;
  let playing = false; let pos = 0; let startAt = 0; let sel = null; let diff = 'normal'; let songVol = 0.35; let sounded = 0;
  const cols = [];

  const status = h('p', { class: 'ui-method-msg', 'aria-live': 'polite' }, '노래를 받아 세 가지로 분석하고 있어요…');
  const list = h('p', { class: 'ui-hint' });
  const body = h('div', { class: 'ui-cmp' }, status, list);
  const dlg = modal({ title: `A·B·C 비교 — ${title}`, body, actions: [], wide: true, className: 'ui-cmp-modal', onClose: () => { closed = true; ctl.abort(); cancelAnimationFrame(raf); stopSound(); bus?.destroy(); songGain?.disconnect(); } });

  const ctx = () => getAudioContext();
  const now = () => (playing ? Math.min(buffer.duration, pos + Math.max(0, ctx().currentTime - startAt)) : pos);
  function stopSound() { clearInterval(timer); timer = 0; if (node) { node.onended = null; try { node.stop(); } catch {} node = null; } }
  function pause() { if (!playing) return; pos = now(); playing = false; stopSound(); bus?.destroy(); bus = null; }
  async function play() {
    if (playing || closed) return;
    await unlockAudio(); if (closed || playing) return;
    if (pos >= buffer.duration - 0.2) pos = 0;
    const c = ctx(); bus = new SoundBus(c, { volume: 0.9 });
    if (!songGain) { songGain = c.createGain(); songGain.connect(c.destination); } songGain.gain.value = songVol;
    startAt = c.currentTime + 0.08; node = c.createBufferSource(); node.buffer = buffer; node.connect(songGain); node.start(startAt, pos);
    node.onended = () => { pause(); pos = 0; drawBtn(); };
    playing = true; sounded = pos - 0.001; timer = setInterval(pump, 25);
  }
  function seek(t) { const was = playing; pause(); pos = Math.max(0, Math.min(buffer.duration - 0.3, t)); if (was) play().then(drawBtn); }
  // 고른 악보의 노트를 하나도 빠짐없이(동시 노트도 각각) 미리 예약해 소리 냄
  function pump() {
    if (!playing) return;
    const until = now() + 0.12;
    for (const n of dueNotes(sel?.notes || [], sounded, until)) keySound(bus, startAt + n.time - pos, n.src);
    sounded = until;
  }

  const playBtn = h('button', { type: 'button', class: 'btn btn-primary', id: 'cmpPlay' });
  const drawBtn = () => playBtn.replaceChildren(...(playing ? ['멈추기'] : [icon('play'), '세 악보 같이 재생']));
  playBtn.addEventListener('click', async () => { if (playing) pause(); else await play(); drawBtn(); });
  const bar = h('input', { type: 'range', class: 'ui-cmp-bar', min: '0', max: '100', step: '0.1', value: '0', 'aria-label': '노래 위치' });
  bar.addEventListener('input', () => seek(+bar.value));
  const clock = h('span', { class: 'ui-cmp-time' });

  async function choose(c) { // 바꾸면 모두에게 퍼질 수 있어서 한 번 더 물음
    pause(); drawBtn();
    const all = isAdmin() && getGhAuth().autoUpload !== false;
    const ok = await confirmDialog(all ? `'${title}'의 악보를 ${c.id}로 바꿀까요? 가족 모두의 악보가 바뀌어요.` : `'${title}'의 악보를 ${c.id}로 바꿀까요? 자동 업로드가 꺼져 있어서 이 PC에서만 바뀌어요.`, { title: `${c.id} 악보로 바꾸기`, ok: all ? '모두 바꾸기' : '바꾸기' });
    if (ok && !closed) { dlg.close(); onPick(c.r, c.id); }
  }
  function select(c) { sel = c; for (const x of cols) { x.el.classList.toggle('on', x === c); x.head.setAttribute('aria-pressed', String(x === c)); } }
  function build() {
    for (const c of cols) { c.notes = compareNotes(c.r, { videoId, difficulty: diff, keys }); c.info.textContent = `빠르기 ${Math.round(c.r.bpm)} · 노트 ${c.notes.length}개`; }
  }
  function draw() {
    if (closed) return; raf = requestAnimationFrame(draw);
    const t = now(); if (document.activeElement !== bar || playing) bar.value = String(t);
    clock.textContent = `${fmtClock(t)} / ${fmtClock(buffer.duration)}`;
    for (const c of cols) {
      const cv = c.canvas; const dpr = Math.min(2, window.devicePixelRatio || 1); const W = cv.clientWidth; const H = cv.clientHeight; if (!W) continue;
      if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
      const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
      const lw = W / keys; const line = H - 34; const y = (x) => line - ((x - t) / AHEAD) * line;
      g.fillStyle = 'rgba(255,255,255,.07)'; for (let i = 1; i < keys; i++) g.fillRect(i * lw, 0, 1, H);
      const flash = new Set();
      for (const n of c.notes) {
        const end = Math.max(n.time, n.end || 0);
        if (end < t - 0.12) continue; if (n.time > t + AHEAD) break;
        if (n.time <= t) flash.add(n.lane);
        g.fillStyle = COLORS[n.lane % COLORS.length];
        if (end > n.time && end > t) { g.globalAlpha = 0.4; g.fillRect(n.lane * lw + lw * 0.25, y(end), lw * 0.5, y(Math.max(t, n.time)) - y(end)); g.globalAlpha = 1; }
        if (n.time > t) g.fillRect(n.lane * lw + 2, y(n.time) - 8, lw - 4, 8);
      }
      for (let i = 0; i < keys; i++) { g.fillStyle = flash.has(i) ? COLORS[i] : 'rgba(255,255,255,.1)'; g.fillRect(i * lw + 2, line + 4, lw - 4, 26); }
      g.fillStyle = '#35e0ff'; g.fillRect(0, line, W, 2);
    }
  }

  (async () => {
    const fails = [];
    for (const w of WAYS) { // 차례로: 첫 번째(A)가 노래를 받아 두면 나머지는 그 파일을 씀
      list.textContent = `${w.id} (${w.name}) 분석 중… ${w.id === 'C' ? '15~30초 걸려요.' : '잠깐이면 돼요.'}`;
      try {
        const r = await w.run(videoId, ctl.signal); if (closed) return;
        if (r.audioBuf) { const b = r.audioBuf; delete r.audioBuf; buffer = await ctx().decodeAudioData(b); if (closed) return; }
        cols.push({ ...w, r });
      } catch (e) {
        if (closed) return; console.warn('[compare]', w.id, e);
        if (w.id === 'A') { status.textContent = e?.message || '노래를 받지 못했어요.'; list.textContent = '잠시 뒤에 다시 해 주세요.'; return; }
        fails.push(w.id);
      }
    }
    if (cols.length < 2) { status.textContent = '비교할 악보를 두 개 이상 만들지 못했어요.'; list.textContent = '이 PC 에서는 A 만 쓸 수 있어요.'; return; }
    bar.max = String(buffer.duration);
    for (const c of cols) {
      c.canvas = h('canvas', { class: 'ui-cmp-cv', 'aria-hidden': 'true' }); c.info = h('small');
      c.head = h('button', { type: 'button', class: 'ui-cmp-head', onclick: () => select(c) }, h('b', null, c.id), h('span', null, c.name));
      c.canvas.addEventListener('click', () => select(c));
      c.el = h('div', { class: 'ui-cmp-col' }, c.head, c.canvas, c.info,
        h('button', { type: 'button', class: 'btn btn-sm', onclick: () => choose(c) }, '이걸로 쓰기'));
    }
    build(); select(cols[cols.length - 1]); drawBtn();
    body.replaceChildren(
      h('p', { class: 'ui-hint' }, '세 악보가 같이 내려와요. 악보를 누르면 그 악보의 건반 소리가 나요. \'띵\'은 노래, \'톡\'·\'치익\'은 드럼이에요.' + (fails.length ? ` (${fails.join('·')}는 이 PC에서 분석하지 못했어요)` : '')),
      h('div', { class: 'ui-cmp-cols', style: `--n:${cols.length}` }, cols.map((c) => c.el)),
      h('div', { class: 'ui-cmp-ctl' }, playBtn, bar, clock),
      h('div', { class: 'ui-cmp-opts' },
        seg({ label: '난이도', value: diff, options: [{ value: 'easy', label: '쉬움' }, { value: 'normal', label: '보통' }, { value: 'hard', label: '어려움' }], onChange: (v) => { diff = v; build(); } }),
        seg({ label: '노래 소리', value: songVol, options: [{ value: 0, label: '건반 소리만' }, { value: 0.35, label: '노래 작게' }, { value: 0.8, label: '노래 크게' }], onChange: (v) => { songVol = v; if (songGain) songGain.gain.value = v; } })));
    draw();
  })().catch((e) => { if (!closed) { console.error(e); status.textContent = '비교 화면을 만들지 못했어요.'; list.textContent = ''; body.replaceChildren(status, list); } });
  return dlg;
}
