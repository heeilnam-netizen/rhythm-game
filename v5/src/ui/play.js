// [소유: UI 팀] 'play' — params {song, difficulty, from} → 엔진 startGame. 끝나면 grantRewards 후 'result'.
// 플레이 중에는 셸이 숨고(playMode), 다른 화면으로 가려 하면 일시정지 + "그만둘까요?" 확인(UI-03).
// 결과·보상은 곡을 시작할 때의 아이디에 기록(UI-04).
import { h } from '../core/dom.js';
import { go, confirmDialog, toast } from '../core/router.js';
import * as Game from '../engine/game.js';
import * as Rewards from '../data/rewards.js';
import { Profiles, profile, getSettings, newPlayId } from './common.js';
import { icon } from './icons.js';
import * as Scores from '../online/scores.js';
import { rankConfig } from '../engine/chartconfig.js';

let active = null; // 진행 중인 플레이 {ctrl, profileId}
export const isPlaying = () => !!active;

export const playScreen = {
  playMode: true,
  tab: 'play',
  async canLeave() {
    if (!active || active.done) return true;
    const a = active;
    try { a.ctrl?.pause?.(); } catch {}
    const ok = await confirmDialog('지금 나가면 이번 기록은 남지 않아요.', { title: '곡을 그만둘까요?', ok: '그만두기', cancel: '계속하기', danger: true });
    if (ok) { a.done = true; a.leaving = true; try { a.ctrl?.quit?.(); } catch (e) { console.error(e); } }
    else { try { a.ctrl?.resume?.(); } catch {} }
    return ok;
  },
  mount(el, params = {}) {
    const p = profile();
    const { song, difficulty = 'normal', practice = null } = params;
    if (!p || !song) { go(p ? 'songs' : 'profiles', {}, { replace: true }); return; }
    const playId = newPlayId();
    const me = { ctrl: null, profileId: p.id, done: false, playId };
    active = me;
    const backTo = params.from === 'mysong' ? 'mysong' : 'songs';
    const root = h('div', { class: 'ui-play-root' });
    el.append(root);

    const finish = (result) => {
      if (me.finished || me.leaving) return;
      me.done = true; me.finished = true;
      const r = { ...result, playId: result?.playId || playId };
      // 순위 점수(난이도·건반·기기 배율): 내 기록도 같은 기준으로
      try { r.dev = Scores.deviceKind(); r.wscore = Math.round((+r.score || 0) * Scores.scoreFactor({ diff: r.difficulty, keys: r.keys, dev: r.dev }, rankConfig().w)); } catch {}
      let reward = null;
      try {
        // 시작할 때의 아이디로 되돌려 놓고 지급(만약을 위한 안전장치)
        const now = Profiles.current();
        if (now && now.id !== me.profileId && Profiles.list().some((x) => x.id === me.profileId)) Profiles.select(me.profileId);
        if (!r.practice) reward = Rewards.grantRewards?.(r, { mode: 'solo' }) || null; // 연습은 기록·보상 없음
      } catch (e) { console.error('[ui] grantRewards', e); }
      if (active === me) active = null;
      go('result', { result: r, reward, song, difficulty, from: params.from, practice }, { replace: true });
    };
    const quit = () => {
      if (me.leaving || me.finished) return; // 사용자가 이미 다른 곳으로 가는 중
      me.done = true; me.leaving = true;
      if (active === me) active = null;
      go(backTo, {}, { replace: true });
    };

    try {
      me.ctrl = Game.startGame(root, {
        song, difficulty, practice,
        settings: { ...getSettings(p) },
        avatar: { character: p.character, equip: p.equip || {}, adjust: p.adjust || {} },
        playId,
        onJudge() {},
        onState() {},
        onFinish: finish,
        onQuit: quit,
        autoPause: true,
      });
    } catch (e) {
      console.error('[ui] startGame', e);
      me.done = true; active = null;
      root.replaceChildren(h('div', { class: 'ui-page ui-center' }, h('div', { class: 'card ui-msg-card' },
        h('h2', null, '곡을 시작하지 못했어요'),
        h('p', { class: 'ui-dim' }, '다른 곡으로 해 보거나 잠시 뒤 다시 해 주세요.'),
        h('button', { type: 'button', class: 'btn btn-primary', onclick: () => go(backTo, {}, { replace: true }) }, icon('back'), '돌아가기'))));
      document.body.classList.remove('play-mode');
      toast('곡을 시작하지 못했어요.', { kind: 'err' });
    }

    return () => {
      if (!me.done) { me.done = true; me.leaving = true; try { me.ctrl?.quit?.(); } catch (e) { console.error(e); } }
      if (active === me) active = null;
    };
  },
};
