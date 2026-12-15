// [소유: UI 팀] 'home' — 메인. 한 화면 한 메시지: "곡 고르기"가 가장 크게.
import { h } from '../core/dom.js';
import { go } from '../core/router.js';
import { bus } from '../core/bus.js';
import { profile, avatar, fmtNum } from './common.js';
import { icon } from './icons.js';

const GREET = ['오늘도 무대에 올라 볼까요?', '준비됐나요? 음악 시작!', '오늘의 무대를 열어요!'];

export const homeScreen = {
  mount(el) {
    const p = profile();
    if (!p) { go('profiles', {}, { replace: true }); return; }
    const stage = h('div', { class: 'ui-home-stage' }, h('div', { class: 'ui-home-lights', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')));
    const avBox = h('div', { class: 'ui-home-av' });
    stage.append(avBox);
    const av = avatar(avBox, { profile: p, view: 'stage' });
    try { av.setMood?.('happy'); } catch {}

    const st = p.stats || {};
    const greet = GREET[new Date().getDate() % GREET.length];
    el.append(h('div', { class: 'ui-page ui-home' },
      h('div', { class: 'ui-home-grid' },
        stage,
        h('div', { class: 'ui-home-main' },
          h('p', { class: 'ui-home-hello' }, `${p.name}, 안녕!`),
          h('h1', { class: 'ui-home-title' }, greet),
          h('button', { type: 'button', class: 'btn btn-primary btn-lg ui-home-cta', id: 'homePlay', onclick: () => go('songs') }, icon('play'), '곡 고르기'),
          h('div', { class: 'ui-home-row' },
            h('button', { type: 'button', class: 'ui-tile', onclick: () => go('mysong') },
              h('span', { class: 'ui-tile-ico ui-tile-pink' }, icon('music')), h('span', { class: 'ui-tile-text' }, h('b', null, '내 노래로'), h('small', null, '파일·유튜브'))),
            h('button', { type: 'button', class: 'ui-tile', onclick: () => go('online') },
              h('span', { class: 'ui-tile-ico ui-tile-cyan' }, icon('users')), h('span', { class: 'ui-tile-text' }, h('b', null, '온라인 대결'), h('small', null, '친구와 1:1'))),
            h('button', { type: 'button', class: 'ui-tile', onclick: () => go('shop') },
              h('span', { class: 'ui-tile-ico ui-tile-gold' }, icon('sparkle')), h('span', { class: 'ui-tile-text' }, h('b', null, '꾸미기'), h('small', null, '옷·조명·무대')))),
          h('p', { class: 'ui-home-stats' },
            h('span', null, '플레이 ', h('b', null, fmtNum(st.plays || 0)), '번'),
            h('span', null, '클리어 ', h('b', null, fmtNum(st.clears || 0)), '번'),
            h('span', null, '친 노트 ', h('b', null, fmtNum(st.notes || 0)), '개'))))));

    const off = bus.on('profile:changed', () => { const q = profile(); if (q && q.id !== p.id) go('home', {}, { replace: true }); });
    return () => { off(); try { av.destroy(); } catch {} };
  },
};
