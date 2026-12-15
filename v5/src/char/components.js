// [소유: 캐릭터 팀] 다른 화면에서 쓰는 작은 부품: 캐릭터 고르기, 결과 보상 요약.
import { h } from '../core/dom.js';
import { CHARACTERS } from './catalog.js';
import { createAvatar } from './avatar.js';

// 캐릭터 고르기(라디오 그룹). 얼굴 클로즈업 6개. 화살표 키로 이동.
export function renderCharacterPicker(el, { value, onChange } = {}) {
  const avs = [];
  let cur = CHARACTERS.some((c) => c.id === value) ? value : CHARACTERS[0].id;
  const wrap = h('div', { class: 'ch-picker', role: 'radiogroup', 'aria-label': '캐릭터 고르기' });
  const btns = CHARACTERS.map((c) => {
    const face = h('span', { class: 'ch-pick-face' });
    const b = h('button', { type: 'button', class: 'ch-pick', role: 'radio', 'data-char': c.id, 'aria-label': `${c.name}, ${c.desc}` },
      face, h('b', null, c.name), h('small', null, c.desc));
    b.addEventListener('click', () => set(c.id, true));
    wrap.append(b);
    avs.push(createAvatar(face, { character: c.id, view: 'mini', mood: 'happy', label: c.name }));
    return b;
  });
  wrap.addEventListener('keydown', (e) => {
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return;
    e.preventDefault();
    const i = CHARACTERS.findIndex((c) => c.id === cur);
    const n = CHARACTERS[(i + d + CHARACTERS.length) % CHARACTERS.length];
    set(n.id, true); btns[CHARACTERS.indexOf(n)].focus();
  });
  function set(id, fire) {
    cur = id;
    btns.forEach((b, i) => { const on = CHARACTERS[i].id === id; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
    if (fire) onChange?.(id);
  }
  set(cur, false);
  el.replaceChildren(wrap);
  return { set: (id) => set(id, false), destroy() { avs.forEach((a) => a.destroy()); wrap.remove(); } };
}

// 결과 화면 보상 요약
export function renderRewardSummary(el, reward) {
  if (!reward) { el.replaceChildren(h('p', { class: 'ch-reward-note' }, '이번에는 보상이 없어요.')); return; }
  const lines = (reward.breakdown || []).map((b) => h('li', null, h('span', null, b.label), b.stars ? h('b', null, '+' + b.stars) : null));
  el.replaceChildren(h('div', { class: 'ch-reward' },
    reward.duplicate ? h('p', { class: 'ch-reward-note' }, '이 판의 보상은 이미 받았어요.') : null,
    h('div', { class: 'ch-reward-total', 'aria-label': `별 ${reward.stars}개 받음` }, h('span', { class: 'ch-star', 'aria-hidden': 'true' }, '★'), '+' + (reward.stars || 0), h('span', { class: 'ch-reward-xp' }, `경험치 +${reward.xp || 0}`)),
    reward.levelUp ? h('div', { class: 'ch-levelup' }, `레벨 업! Lv.${reward.levelUp.from} → Lv.${reward.levelUp.to}`) : null,
    lines.length ? h('ul', { class: 'ch-reward-lines' }, lines) : null,
    reward.achievements?.length ? h('div', { class: 'ch-reward-ach' }, reward.achievements.map((a) => h('span', { class: 'ch-badge' }, '🏆 ', a.title, ` +${a.stars}`))) : null,
    reward.note ? h('p', { class: 'ch-reward-note' }, reward.note) : null));
}
