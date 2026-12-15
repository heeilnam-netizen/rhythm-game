// [소유: UI 팀] 'profiles' — 아이디 고르기·바꾸기. 플레이 중에는 바꿀 수 없음.
import { h } from '../core/dom.js';
import { go, toast } from '../core/router.js';
import { Profiles, avatar, starPill, josa } from './common.js';
import { icon } from './icons.js';
import { isPlaying } from './play.js';

export const profilesScreen = {
  shell: false,
  mount(el) {
    const avs = [];
    const cur = Profiles.current();
    const list = Profiles.list();
    if (!list.length) { go('welcome', {}, { replace: true }); return; }

    const grid = h('div', { class: 'ui-prof-grid' });
    for (const p of list) {
      const avBox = h('div', { class: 'ui-prof-av' });
      const isCur = cur && cur.id === p.id;
      const card = h('div', { class: 'ui-prof-card' + (isCur ? ' is-cur' : '') },
        h('button', { type: 'button', class: 'ui-prof-pick', 'aria-label': `${josa(p.name, '으로/로')} 플레이`, onclick: () => pick(p) },
          avBox,
          h('span', { class: 'ui-prof-name' }, p.name),
          h('span', { class: 'ui-prof-meta' }, h('b', { class: 'ui-lv-badge' }, 'Lv.' + (p.level || 1)), starPill(p.stars || 0)),
          isCur ? h('span', { class: 'ui-prof-now' }, '지금') : null),
        h('button', { type: 'button', class: 'btn btn-quiet btn-sm ui-prof-manage', onclick: () => manage(p) }, icon('edit'), '관리'));
      grid.append(card);
      avs.push(avatar(avBox, { profile: p, view: 'card' }));
    }
    grid.append(h('button', { type: 'button', class: 'ui-prof-card ui-prof-add', onclick: () => go('welcome', { mode: 'add' }) },
      h('span', { class: 'ui-prof-plus' }, icon('plus')), h('span', { class: 'ui-prof-name' }, '새 아이디')));

    function guard() {
      if (isPlaying()) { toast('곡이 끝나면 바꿀 수 있어요.', { kind: 'warn' }); return false; }
      return true;
    }
    function pick(p) {
      if (!guard()) return;
      if (!cur || cur.id !== p.id) { Profiles.select(p.id); toast(`${p.name}, 반가워요!`, { kind: 'ok' }); }
      go('home', {}, { replace: true });
    }
    function manage(p) {
      if (!guard()) return;
      if (!cur || cur.id !== p.id) Profiles.select(p.id);
      go('profile-edit', { id: p.id });
    }

    el.append(h('div', { class: 'ui-page ui-profiles' },
      h('div', { class: 'ui-page-head' },
        cur ? h('button', { type: 'button', class: 'btn btn-quiet ui-back', onclick: () => go('home', {}, { replace: true }) }, icon('back'), h('span', null, '돌아가기')) : null,
        h('div', { class: 'ui-page-titles' }, h('h1', { class: 'ui-page-title' }, '누가 플레이할까요?'))),
      grid));
    return () => avs.forEach((a) => { try { a.destroy(); } catch {} });
  },
};
