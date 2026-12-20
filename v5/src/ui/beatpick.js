// [소유: UI 팀] 빠르기 후보가 두 개일 때 고르는 칸. 노래를 틀고 '똑딱' 소리를 겹쳐 들어 보며 고를 수 있음
import { h } from '../core/dom.js';
import { getAudioContext, unlockAudio } from '../engine/audio.js';
import { icon } from './icons.js';

/**
 * choices: [{bpm, firstBeat}, {bpm, firstBeat}] (첫 번째가 추천), picked: 고른 bpm(없으면 null)
 * media: { time(): 지금 들리는 노래 시각(초) 또는 null, play() } — 없으면 들어 보기 버튼을 숨김
 */
export function beatPicker({ choices, picked = null, onPick, media = null }) {
  let timer = null; let playing = -1; let nodes = [];
  const stop = () => { clearInterval(timer); timer = null; playing = -1; for (const o of nodes) { try { o.stop(); } catch {} } nodes = []; };
  const click = (at, strong) => {
    const ctx = getAudioContext(); const o = ctx.createOscillator(); const g = ctx.createGain();
    o.frequency.value = strong ? 1760 : 1320; g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.5, at + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);
    o.connect(g).connect(ctx.destination); o.start(at); o.stop(at + 0.06); nodes.push(o); if (nodes.length > 8) nodes.shift();
  };
  const listen = async (i) => {
    if (playing === i) { stop(); draw(); return; }
    stop(); playing = i; draw();
    try { await unlockAudio(); media.play(); } catch {}
    if (playing !== i) return;
    const { bpm, firstBeat } = choices[i]; const P = 60 / bpm; let lastK = null;
    timer = setInterval(() => {
      if (!box.isConnected) { stop(); return; }
      const t = media.time(); if (t == null) return;
      const k = Math.ceil((t - firstBeat) / P); const wait = firstBeat + k * P - t;
      if (k === lastK || wait > 0.12) return;
      lastK = k; click(getAudioContext().currentTime + wait, ((k % 4) + 4) % 4 === 0);
    }, 25);
  };
  const box = h('div', { class: 'ui-beatpick', role: 'group', 'aria-label': '빠르기 고르기' });
  const fast = Math.max(...choices.map((c) => c.bpm));
  function draw() {
    box.replaceChildren(
      h('p', { class: 'ui-method-msg' }, picked ? '이 빠르기로 할게요. 다시 골라도 돼요.' : '빠르기가 두 가지로 들려요. 하나를 골라 주세요.'),
      h('div', { class: 'ui-beatpick-row' }, choices.map((c, i) => h('div', { class: 'ui-beatpick-one' + (picked === c.bpm ? ' on' : '') },
        h('button', { type: 'button', class: 'ui-beatpick-btn', 'aria-pressed': String(picked === c.bpm), onclick: () => { picked = c.bpm; onPick(c); draw(); } },
          h('b', null, String(Math.round(c.bpm))), h('span', null, c.bpm === fast ? '빠른 쪽' : '느린 쪽'), i === 0 ? h('small', null, '추천') : h('small', { 'aria-hidden': 'true' }, '\u00a0')),
        media ? h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => listen(i) }, playing === i ? '' : icon('play'), playing === i ? '멈추기' : '똑딱 들어 보기') : ''))),
      h('p', { class: 'ui-hint' }, media ? '노래와 똑딱 소리가 딱 맞게 들리는 쪽을 고르세요. 모르겠으면 추천을 고르면 돼요.' : '노래에 맞춰 손뼉 칠 때의 빠르기와 가까운 쪽을 고르세요. 모르겠으면 추천을 고르면 돼요.'));
  }
  draw();
  return { el: box, stop };
}
