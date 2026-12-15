// [소유: UI 팀] 'result' — 랭크·판정 개수·보상을 한 화면에(UI-11/12). 버튼은 아래에 고정.
import { h } from '../core/dom.js';
import { go, toast } from '../core/router.js';
import * as CharComp from '../char/components.js';
import { profile, avatar, fmtNum, diffLabel } from './common.js';
import { icon } from './icons.js';

const JUDGES = [
  ['perfect', 'PERFECT'], ['great', 'GREAT'], ['good', 'GOOD'], ['miss', 'MISS'],
];
function headline(r) {
  if (!r.cleared) return ['아쉬워요!', '한 번 더 하면 더 잘할 수 있어요.'];
  if (r.rank === 'S') return ['최고의 무대!', '완벽에 가까워요!'];
  if (r.rank === 'A') return ['멋진 무대!', '아주 잘했어요!'];
  if (r.rank === 'B') return ['클리어!', '잘했어요!'];
  return ['클리어!', '끝까지 해냈어요!'];
}
function moodOf(r) {
  if (!r.cleared) return r.rank === 'F' || (r.accuracy ?? 0) < 40 ? 'cry' : 'worry';
  if (r.rank === 'S') return 'hype';
  if (r.rank === 'A' || r.rank === 'B') return 'happy';
  return 'basic';
}

export const resultScreen = {
  tab: 'play',
  mount(el, params = {}) {
    const { result: r, reward, song, difficulty, from } = params;
    const p = profile();
    if (!r || !p) { go('home', {}, { replace: true }); return; }
    const [title, sub] = headline(r);
    const rank = r.rank || 'F';
    const counts = r.counts || {};
    const avBox = h('div', { class: 'ui-res-av' });
    const rewardBox = h('div', { class: 'ui-res-reward' });

    const extra = [];
    if (counts.break) extra.push(['놓친 롱노트', counts.break]);
    if (counts.empty) extra.push(['헛친 건반', counts.empty]);

    el.append(h('div', { class: 'ui-page ui-result' + (r.cleared ? ' is-clear' : ' is-fail') },
      h('div', { class: 'ui-res-grid' },
        h('section', { class: 'card ui-res-main' },
          h('div', { class: 'ui-res-top' },
            h('div', { class: 'ui-res-rank ui-rank-' + rank, 'aria-label': `랭크 ${rank}` }, rank),
            h('div', { class: 'ui-res-head' },
              h('p', { class: 'ui-res-song' }, r.title || song?.title || '', h('span', { class: 'ui-chip' }, diffLabel(difficulty || r.difficulty))),
              h('h1', { class: 'ui-res-title' }, title),
              h('p', { class: 'ui-dim' }, sub))),
          h('div', { class: 'ui-res-nums' },
            h('div', null, h('small', null, '점수'), h('b', null, fmtNum(r.score))),
            h('div', null, h('small', null, '정확도'), h('b', null, (Math.round((r.accuracy ?? 0) * 10) / 10) + '%')),
            h('div', null, h('small', null, '최대 콤보'), h('b', null, fmtNum(r.maxCombo)))),
          h('div', { class: 'ui-res-judges' }, JUDGES.map(([k, label]) =>
            h('div', { class: 'ui-judge ui-judge-' + k }, h('span', null, label), h('b', null, fmtNum(counts[k] || 0))))),
          extra.length ? h('p', { class: 'ui-res-extra' }, extra.map(([l, n]) => h('span', null, l + ' ', h('b', null, fmtNum(n)), '개'))) : null),
        h('section', { class: 'card ui-res-side' }, avBox, rewardBox)),
      h('div', { class: 'ui-sticky-cta ui-res-actions' },
        h('button', { type: 'button', class: 'btn btn-ghost btn-lg', id: 'resList', onclick: () => go(from === 'mysong' ? 'mysong' : 'songs', {}, { replace: true }) }, icon('list'), from === 'mysong' ? '내 노래' : '곡 고르기'),
        h('button', { type: 'button', class: 'btn btn-primary btn-lg', id: 'resRetry', onclick: () => go('play', { song, difficulty, from }, { replace: true }) }, icon('retry'), '다시 하기'))));

    const av = avatar(avBox, { profile: p, view: 'result' });
    try { av.setMood?.(moodOf(r)); } catch {}
    try {
      if (reward && typeof CharComp.renderRewardSummary === 'function') CharComp.renderRewardSummary(rewardBox, reward);
      else rewardBox.append(h('p', { class: 'ui-dim' }, '이번에는 보상이 없어요.'));
    } catch (e) { console.error('[ui] renderRewardSummary', e); }
    if (reward?.levelUp) toast(`레벨 업! Lv.${reward.levelUp.to}`, { kind: 'ok', ms: 3600 });
    setTimeout(() => el.querySelector('#resRetry')?.focus({ preventScroll: true }), 50);
    return () => { try { av.destroy(); } catch {} };
  },
};
