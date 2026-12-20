// [소유: UI 팀] 'result' — 랭크·판정 개수·보상을 한 화면에(UI-11/12). 버튼은 아래에 고정.
import { h } from '../core/dom.js';
import { go, toast } from '../core/router.js';
import * as CharComp from '../char/components.js';
import { profile, avatar, fmtNum, diffLabel } from './common.js';
import { icon } from './icons.js';
import * as Scores from '../online/scores.js';
import { getYtAdjust, setYtAdjust, suggestAdjust } from '../engine/ytadjust.js';
import * as YtLib from '../engine/ytlibrary.js';
import { rankConfig } from '../engine/chartconfig.js';
import { optionChips, bonusText } from './ranking.js';

// 점수판: 이 곡의 통합 순위(난이도·건반·기기 배율을 곱한 환산 점수로 겨룸)
function scoreBoard(box, r, p) {
  const board = Scores.boardKey(r); const songId = Scores.parseBoard(board)?.song; const rank = rankConfig();
  if (!songId) { box.remove(); return; }
  box.replaceChildren(h('h2', { class: 'ui-set-h' }, icon('trophy'), ' 점수판'), h('p', { class: 'ui-dim' }, r.cleared ? '내 점수를 올리고 순위를 불러오는 중…' : '순위를 불러오는 중…'));
  const me = Scores.myEntryId(p);
  const draw = (rows) => {
    const myIdx = rows.findIndex((e) => e.id === me);
    const top = rows.slice(0, 10);
    const line = (e, i) => h('li', { class: 'ui-lb-row' + (e.id === me ? ' is-me' : '') },
      h('span', { class: 'ui-lb-pos' }, String(i + 1)),
      h('span', { class: 'ui-lb-who' }, h('span', { class: 'ui-lb-name' }, e.name + (e.id === me ? ' (나)' : '')), optionChips(e, rank.w), h('small', { class: 'ui-rk-raw' }, `원점수 ${fmtNum(e.score)}`)),
      h('span', { class: 'ui-rank ui-rank-' + e.rank }, e.rank),
      h('b', { class: 'ui-lb-score' }, fmtNum(e.wscore)),
      YtLib.isAdmin() ? h('button', { type: 'button', class: 'btn btn-sm btn-ghost', title: '이 기록 숨기기(관리자)', onclick: async (ev) => {
        ev.currentTarget.disabled = true;
        try { await YtLib.pushScoresBackup({ hide: [e.board + '|' + e.id], message: '점수 기록 숨김' }); toast('이 기록을 숨겼어요.'); rows.splice(rows.indexOf(e), 1); draw(rows); }
        catch (err) { toast(err?.message || '숨기지 못했어요.', { kind: 'warn' }); }
      } }, '✕') : null);
    const summary = myIdx >= 0 ? `이 곡 순위: ${myIdx + 1}위 / ${rows.length}${rank.mode === 'all' ? '개 기록' : '명'}` : rows.length ? `기록이 ${rows.length}개 있어요.` : '아직 기록이 없어요. 클리어하면 첫 기록이 돼요!';
    box.replaceChildren(
      h('h2', { class: 'ui-set-h' }, icon('trophy'), ' 점수판'),
      h('p', { class: 'ui-lb-sum' }, summary),
      h('ol', { class: 'ui-lb' }, top.map(line), myIdx >= 10 ? [h('li', { class: 'ui-lb-gap' }, '…'), line(rows[myIdx], myIdx)] : null),
      h('p', { class: 'ui-hint' }, '오른쪽 큰 숫자는 난이도·건반·기기 배율을 곱한 순위 점수예요. 사람마다 가장 좋은 기록으로 겨뤄요. ',
        h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => go('records', { tab: 'rank' }) }, '다른 곡 순위 보기')));
  };
  (async () => {
    try { if (r.cleared) await Scores.submitScore(r, p); } catch (e) { console.warn('[score] submit', e); }
    try { draw(await Scores.loadSongRows(songId, rank)); } catch (e) { box.replaceChildren(h('p', { class: 'ui-dim' }, '점수판을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.')); }
    YtLib.maybeAutoBackupScores();
  })();
}

const JUDGES = [
  ['perfect', 'PERFECT'], ['great', 'GREAT'], ['good', 'GOOD'], ['miss', 'MISS'],
];
function headline(r) {
  if (r.gameOver) return ['게임 오버', '놓친 노트가 너무 많아 무대가 멈췄어요. 다시 도전해 봐요!'];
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

// 유튜브 곡: 계속 늦게/일찍 쳤으면 이 곡만 박자를 맞춰 줌(휴대폰에는 [ ] 키가 없어서 여기서)
function timingBox(r, song) {
  const id = song?.type === 'youtube' ? song.videoId : null; if (!id || !r.timing) return null;
  const box = h('div', { class: 'ui-res-timing' });
  const start = getYtAdjust(id); const m = r.timing.median;
  const label = (v) => (v ? `${Math.abs(v)}ms ${v > 0 ? '일찍' : '늦게'}` : '그대로');
  const draw = (applied) => {
    const cur = getYtAdjust(id); const next = suggestAdjust(start, r.timing);
    const btns = [];
    if (!applied && Math.abs(m) >= 15 && next !== cur) btns.push(h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => { setYtAdjust(id, next); draw(true); } }, '이 곡 박자 맞추기'));
    if (cur) btns.push(h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => { setYtAdjust(id, 0); draw(true); } }, '처음 박자로'));
    box.replaceChildren(...[
      h('p', null, applied ? `저장했어요. 다음 판부터 노트가 원래보다 ${cur ? label(cur) + ' 와요.' : '처음 박자대로 와요.'}`
        : Math.abs(m) >= 15 ? `평균 ${Math.abs(m)}ms ${m > 0 ? '늦게' : '일찍'} 쳤어요. 박자가 안 맞게 느껴졌다면 맞춰 보세요.` : `박자를 잘 맞춰 쳤어요. (평균 ${Math.abs(m)}ms 차이)`),
      !applied && cur ? h('small', { class: 'ui-dim' }, `지금 이 곡은 노트가 원래보다 ${label(cur)} 오게 맞춰져 있어요.`) : null,
      btns.length ? h('div', { class: 'ui-btn-row' }, btns) : null].filter(Boolean));
  };
  draw(false);
  return box;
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
    const factor = Scores.parseBoard(Scores.boardKey(r)) ? Math.round(Scores.scoreFactor({ diff: r.difficulty || difficulty, keys: r.keys, dev: Scores.deviceKind() }, rankConfig().w) * 1000) / 1000 : null;
    const avBox = h('div', { class: 'ui-res-av' });
    const rewardBox = h('div', { class: 'ui-res-reward' });
    const lbBox = h('section', { class: 'card ui-res-lb' });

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
            h('div', null, h('small', null, r.cleared ? '점수' : '점수 (클리어해야 인정)'), h('b', null, r.cleared ? fmtNum(r.score) : '—'), r.cleared && factor ? h('small', { class: 'ui-res-w' }, `순위 점수 ${fmtNum(Math.round(r.score * factor))} (${bonusText(factor)})`) : null),
            h('div', null, h('small', null, '정확도'), h('b', null, (Math.round((r.accuracy ?? 0) * 10) / 10) + '%')),
            h('div', null, h('small', null, '최대 콤보'), h('b', null, fmtNum(r.maxCombo)))),
          h('div', { class: 'ui-res-judges' }, JUDGES.map(([k, label]) =>
            h('div', { class: 'ui-judge ui-judge-' + k }, h('span', null, label), h('b', null, fmtNum(counts[k] || 0))))),
          extra.length ? h('p', { class: 'ui-res-extra' }, extra.map(([l, n]) => h('span', null, l + ' ', h('b', null, fmtNum(n)), '개'))) : null,
          timingBox(r, song)),
        h('section', { class: 'card ui-res-side' }, avBox, rewardBox),
        lbBox),
      h('div', { class: 'ui-sticky-cta ui-res-actions' },
        h('button', { type: 'button', class: 'btn btn-ghost btn-lg', id: 'resList', onclick: () => go(from === 'mysong' ? 'mysong' : 'songs', {}, { replace: true }) }, icon('list'), from === 'mysong' ? '내 노래' : '곡 고르기'),
        h('button', { type: 'button', class: 'btn btn-primary btn-lg', id: 'resRetry', onclick: () => go('play', { song, difficulty, from }, { replace: true }) }, icon('retry'), '다시 하기'))));

    scoreBoard(lbBox, r, p);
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
