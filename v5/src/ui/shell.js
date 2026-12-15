// [소유: UI 팀] 셸 머리글(아이디·레벨·별)과 탭(플레이/꾸미기/기록/온라인/설정).
// 플레이 모드(body.play-mode)와 shell:false 화면에서는 CSS로 숨김.
import { h } from '../core/dom.js';
import { bus } from '../core/bus.js';
import { go, current } from '../core/router.js';
import { icon } from './icons.js';
import { profile, avatar, starPill } from './common.js';

export const TABS = [
  { id: 'play', label: '플레이', icon: 'play', screen: 'home' },
  { id: 'shop', label: '꾸미기', icon: 'shirt', screen: 'shop' },
  { id: 'records', label: '기록', icon: 'trophy', screen: 'records' },
  { id: 'online', label: '온라인', icon: 'globe', screen: 'online' },
  { id: 'settings', label: '설정', icon: 'gear', screen: 'settings' },
];
// 화면 → 강조할 탭. 등록 정의의 tab 필드가 있으면 그것을 우선.
const SCREEN_TAB = {
  home: 'play', songs: 'play', mysong: 'play', result: 'play', play: 'play',
  shop: 'shop', records: 'records',
  online: 'online', lobby: 'online', battle: 'online', 'battle-result': 'online',
  settings: 'settings', calibrate: 'settings', 'profile-edit': 'settings', profiles: 'settings',
};

let headerEl; let tabsEl; let av = null; let avKey = '';

export function installShell() {
  headerEl = document.getElementById('shellHeader');
  tabsEl = document.getElementById('shellTabs');
  renderTabs();
  renderHeader();
  bus.on('profile:changed', renderHeader);
  bus.on('reward:granted', renderHeader);
  bus.on('screen:changed', ({ name }) => { markTab(name); });
}

function renderHeader() {
  if (!headerEl) return;
  const p = profile();
  if (!p) { headerEl.replaceChildren(); destroyAv(); return; }
  const key = JSON.stringify([p.id, p.character, p.equip, p.adjust]);
  let avBox = headerEl.querySelector('.ui-hd-av');
  if (!avBox || key !== avKey) {
    destroyAv();
    avBox = h('span', { class: 'ui-hd-av', 'aria-hidden': 'true' });
    avKey = key;
    const who = h('button', { type: 'button', class: 'ui-hd-who', 'aria-label': `${p.name} · 아이디 바꾸기`, onclick: () => go('profiles') },
      avBox,
      h('span', { class: 'ui-hd-meta' },
        h('span', { class: 'ui-hd-name' }, p.name),
        h('span', { class: 'ui-hd-lv' }, h('b', { class: 'ui-lv-badge' }, 'Lv.' + (p.level || 1)), h('span', { class: 'ui-hd-swap' }, icon('swap'), '바꾸기'))));
    const brand = h('div', { class: 'ui-hd-brand', 'aria-hidden': 'true' }, h('span', { class: 'ui-logo-dot' }), '건반 리듬게임');
    const stars = h('div', { class: 'ui-hd-stars', 'aria-label': `별 ${p.stars || 0}개` });
    headerEl.replaceChildren(h('div', { class: 'ui-hd-row' }, brand, who, stars));
    av = avatar(avBox, { profile: p, view: 'mini' });
  }
  headerEl.querySelector('.ui-hd-name').textContent = p.name;
  headerEl.querySelector('.ui-lv-badge').textContent = 'Lv.' + (p.level || 1);
  const st = headerEl.querySelector('.ui-hd-stars');
  st.replaceChildren(starPill(p.stars || 0));
  st.setAttribute('aria-label', `별 ${p.stars || 0}개`);
}
function destroyAv() { try { av?.destroy?.(); } catch {} av = null; avKey = ''; }

function renderTabs() {
  if (!tabsEl) return;
  tabsEl.replaceChildren(h('div', { class: 'ui-tabs', role: 'list' }, TABS.map((t) =>
    h('button', { type: 'button', role: 'listitem', class: 'ui-tab', 'data-tab': t.id, onclick: () => { if (current()?.name !== t.screen) go(t.screen); } },
      icon(t.icon, 'ui-tab-ico'), h('span', { class: 'ui-tab-label' }, t.label)))));
}

function markTab(name) {
  if (!tabsEl) return;
  const def = current()?.def;
  const tab = def?.tab || SCREEN_TAB[name] || null;
  tabsEl.querySelectorAll('.ui-tab').forEach((b) => {
    const on = b.dataset.tab === tab;
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
}
