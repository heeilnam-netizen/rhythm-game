// [소유: 엔진 팀] 'calibrate' 화면: 메트로놈 "딱" 소리에 맞춰 두드려서 오디오 지연(audioOffsetMs)을 재고 저장.
// 양수 = 소리가 늦게 들림(블루투스 이어폰 등). 판정 시각 = 시계 − audioOffsetMs.
import { h } from '../core/dom.js';
import { bus } from '../core/bus.js';
import { back, toast } from '../core/router.js';
import { Profiles } from '../data/profiles.js';
import { getAudioContext, unlockAudio, SoundBus } from './audio.js';
import { SynthClock } from './clock.js';

const BPM = 100; const SPB = 60 / BPM; const LEAD = 4; const BEATS = 24; const NEED = 16;

import { summarizeTaps } from './calibrate-core.js';
function currentSettings() { return { ...(Profiles.current?.()?.settings || {}) }; }
function saveOffset(v) {
  const p = Profiles.current?.();
  if (!p) { toast('아이디를 먼저 골라 주세요.', { kind: 'warn' }); return false; }
  let settings = null;
  Profiles.update((q) => { q.settings = { ...(q.settings || {}), audioOffsetMs: v }; settings = q.settings; });
  const cur = Profiles.current?.()?.settings || settings;
  bus.emit('settings:changed', cur);
  return true;
}

export const calibrateScreen = {
  mount(el, params = {}) {
    let offset = Number(currentSettings().audioOffsetMs) || 0;
    let run = null; // 진행 중인 측정
    const valEl = h('b', { class: 'en-cal-val' });
    const msgEl = h('p', { class: 'en-cal-msg', role: 'status' }, '');
    const dots = h('div', { class: 'en-cal-dots', 'aria-hidden': 'true' }, Array.from({ length: NEED }, () => h('i')));
    const pad = h('button', { class: 'en-cal-pad', type: 'button', disabled: true }, h('span', null, '여기를 두드려요'), h('small', null, '또는 스페이스 키'));
    const startBtn = h('button', { class: 'btn btn-primary en-btn', type: 'button' }, '측정 시작');
    const saveBtn = h('button', { class: 'btn btn-primary en-btn', type: 'button' }, '저장');
    const showVal = () => { valEl.textContent = offset === 0 ? '0ms' : (offset > 0 ? `+${offset}ms (소리가 늦게 들려요)` : `${offset}ms (소리가 빨리 들려요)`); };
    const nudge = (d) => { offset = Math.max(-300, Math.min(300, offset + d)); showVal(); };
    showVal();

    const stop = () => { if (!run) return; clearInterval(run.timer); cancelAnimationFrame(run.raf); try { run.bus.destroy(); } catch {} run = null; pad.disabled = true; startBtn.disabled = false; };
    const finish = () => {
      const deltas = run.deltas.slice();
      stop();
      if (deltas.length < 8) { msgEl.textContent = '두드린 횟수가 적어요. 한 번 더 해 볼까요?'; return; }
      const r = summarizeTaps(deltas);
      if (!r.ok) { msgEl.textContent = `박자가 조금 흔들렸어요(±${r.spreadMs}ms). 한 번 더 해 볼까요?`; return; }
      offset = r.offsetMs; showVal();
      msgEl.textContent = `측정했어요: ${r.offsetMs > 0 ? '+' : ''}${r.offsetMs}ms. 저장을 눌러 주세요.`;
    };
    const tap = (ts) => {
      if (!run) return;
      const P = performance.now(); if (!(ts > 0) || ts > P + 5 || P - ts > 1000) ts = P;
      const t = run.clock.now(ts);
      const k = Math.round(t / SPB);
      if (k < LEAD - 1 || k >= LEAD + BEATS) return;
      const d = (t - k * SPB) * 1000;
      if (Math.abs(d) > SPB * 400) return;
      run.deltas.push(d);
      const i = Math.min(NEED, run.deltas.length) - 1; dots.children[i]?.classList.add('on');
      pad.animate?.([{ transform: 'scale(.96)' }, { transform: 'scale(1)' }], { duration: 90 });
      if (run.deltas.length >= NEED) finish();
    };
    const start = async () => {
      stop();
      await unlockAudio();
      const ctx = getAudioContext();
      if (ctx.state !== 'running') { msgEl.textContent = '소리를 켤 수 없어요. 화면을 한 번 누른 뒤 다시 해 주세요.'; return; }
      const sb = new SoundBus(ctx, { volume: currentSettings().volume ?? 0.8 });
      const clock = new SynthClock(ctx); clock.sample();
      const P = performance.now() + 700; const startCtx = clock.outputCtxAt(P); clock.setStart(startCtx);
      for (let k = 0; k < LEAD + BEATS; k++) sb.click(startCtx + k * SPB, k % 4 === 0);
      run = { bus: sb, clock, deltas: [], timer: 0, raf: 0 };
      [...dots.children].forEach((d) => d.classList.remove('on'));
      pad.disabled = false; startBtn.disabled = true; pad.focus({ preventScroll: true });
      msgEl.textContent = '처음 4번은 듣기만 하고, 그다음부터 "딱"에 맞춰 두드려요.';
      const loop = () => { if (!run) return; run.clock.sample(); run.raf = requestAnimationFrame(loop); };
      loop();
      run.timer = setInterval(() => { if (run && run.clock.now() > (LEAD + BEATS) * SPB + 0.5) finish(); }, 200);
    };
    startBtn.addEventListener('click', start);
    pad.addEventListener('pointerdown', (e) => { e.preventDefault(); tap(e.timeStamp); });
    const onKey = (e) => { if (e.code === 'Space' && run) { e.preventDefault(); if (!e.repeat) tap(e.timeStamp); } };
    window.addEventListener('keydown', onKey, true);
    saveBtn.addEventListener('click', () => { if (saveOffset(offset)) { toast('저장했어요.', { kind: 'ok' }); back(params.back || 'settings'); } });

    el.classList.add('en-cal-screen');
    el.append(h('div', { class: 'en-cal' },
      h('h2', { class: 'en-cal-title' }, '소리 맞추기'),
      h('p', { class: 'en-cal-help' }, '이어폰을 쓰면 그대로 끼고 해요. "딱" 소리에 맞춰 16번 두드리면 끝나요.'),
      dots, pad, msgEl,
      h('div', { class: 'en-cal-row' }, startBtn),
      h('div', { class: 'en-cal-adjust' }, h('span', null, '지금 값'), valEl,
        h('div', { class: 'en-cal-nudge' },
          h('button', { class: 'btn en-btn', type: 'button', 'aria-label': '10ms 빠르게', onclick: () => nudge(-10) }, '−10'),
          h('button', { class: 'btn en-btn', type: 'button', onclick: () => { offset = 0; showVal(); } }, '0으로'),
          h('button', { class: 'btn en-btn', type: 'button', 'aria-label': '10ms 늦게', onclick: () => nudge(10) }, '+10'))),
      h('div', { class: 'en-cal-row' }, h('button', { class: 'btn btn-ghost en-btn', type: 'button', onclick: () => back(params.back || 'settings') }, '돌아가기'), saveBtn)));
    return () => { stop(); window.removeEventListener('keydown', onKey, true); };
  },
};
