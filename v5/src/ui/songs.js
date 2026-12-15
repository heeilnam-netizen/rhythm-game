// [소유: UI 팀] 'songs' — 곡 고르기. 난이도·건반 수·노트 속도를 목록 위에. 곡을 누르면 확인 후 시작(UI-08).
import { h } from '../core/dom.js';
import { go, modal } from '../core/router.js';
import * as Songs from '../engine/songs.js';
import * as YtLib from '../engine/ytlibrary.js';
import * as Scores from '../online/scores.js';
import { chartStyle } from '../engine/chartconfig.js';
import { profile, getSettings, saveSettings, pref, setPref, seg, stepper, DIFFS, diffLabel, fmtClock, fmtNum, findRecord, isTouch, page } from './common.js';
import { icon } from './icons.js';

export const SONG_ART = [
  ['#ff4fa3', '#8f5bff'], ['#35e0ff', '#6a5cff'], ['#ffd166', '#ff4f7b'], ['#3ee8a1', '#2f8bff'], ['#ff8a4f', '#c84bff'],
];
export const KEY_HINT = { 5: 'D F ␣ J K', 7: 'S D F ␣ J K L' };

// 처음 들어온 터치 기기라면 5건반을 한 번만 기본으로(요구: 휴대폰 5건반 추천)
function touchDefaultOnce() {
  if (!isTouch() || pref('keysChosen', false)) return;
  setPref('keysChosen', true);
  if (getSettings().keys !== 5) saveSettings({ keys: 5 });
}

// 난이도·건반·속도 묶음. 바뀌면 바로 저장. onChange({difficulty, keys, speed})
export function playOptions({ withDiff = true, onChange } = {}) {
  const s = getSettings();
  let difficulty = pref('difficulty', 'normal');
  const fire = () => onChange?.({ difficulty, keys: getSettings().keys, speed: getSettings().speed });
  const row = (ico, label, ctrl, cls = '') => h('div', { class: 'ui-opt ' + cls }, h('span', { class: 'ui-opt-label' }, icon(ico), label), ctrl);
  const wrap = h('div', { class: 'card ui-opts' },
    withDiff ? row('fire', '난이도', seg({ label: '난이도', value: difficulty, options: DIFFS.map((d) => ({ value: d.id, label: d.label })), onChange: (v) => { difficulty = v; setPref('difficulty', v); fire(); } }), 'ui-opt-diff') : null,
    row('keys', '건반', seg({ label: '건반 수', value: s.keys, options: [{ value: 5, label: '5개', sub: '쉬워요' }, { value: 7, label: '7개', sub: '도전' }], onChange: (v) => { setPref('keysChosen', true); saveSettings({ keys: v }); fire(); } }), 'ui-opt-keys'),
    row('speed', '노트 속도', stepper({ label: '노트 속도', value: s.speed, min: 1, max: 4, step: 0.5, format: (v) => v.toFixed(1) + '배', onChange: (v) => { saveSettings({ speed: v }); fire(); } }), 'ui-opt-speed'));
  wrap.getDifficulty = () => difficulty;
  return wrap;
}

export function confirmStart({ title, lines = [], onStart }) {
  const s = getSettings();
  const touch = isTouch();
  const body = h('div', { class: 'ui-confirm' },
    h('ul', { class: 'ui-confirm-list' }, lines.map((l) => h('li', null, h('span', null, l[0]), h('b', null, l[1])))),
    h('p', { class: 'ui-hint ui-confirm-how' }, touch ? '화면 아래 건반을 눌러요.' : `키보드 ${KEY_HINT[s.keys] || KEY_HINT[7]} 로 쳐요. 멈출 땐 Esc.`));
  modal({ title, body, actions: [{ label: '바꾸기', kind: 'ghost', value: false }, { label: '시작!', kind: 'primary', value: true }], onClose: (v) => { if (v === true) onStart(); } });
}

export const songsScreen = {
  mount(el) {
    const p = profile();
    if (!p) { go('profiles', {}, { replace: true }); return; }
    touchDefaultOnce();
    const list = h('div', { class: 'ui-song-list', role: 'list' });
    const opts = playOptions({ onChange: () => renderList() });
    let ytSongs = [];
    YtLib.loadYtLibrary().then((rows) => { ytSongs = rows || []; renderList(); }).catch(() => {});
    let tops = new Map();
    Scores.loadTops().then((t) => { tops = t.tops; if (list.isConnected) renderList(); }).catch(() => {});
    // 이 곡의 지금 난이도·건반 수 점수판 1위
    const topLine = (songKey) => {
      const diff = opts.getDifficulty(); const k = getSettings().keys;
      const b = Scores.boardKey({ songKey: `${songKey}:${diff}:${k}k`, hardStyle: chartStyle() });
      const e = b && tops.get(b);
      return e ? h('span', { class: 'ui-song-top' }, '🏆 ', e.name, ' ', fmtNum(e.score)) : null;
    };

    function renderList() {
      const diff = opts.getDifficulty();
      const prof = profile();
      list.replaceChildren();
      (Songs.ORIGINAL_SONGS || []).forEach((song, i) => {
        const [c1, c2] = SONG_ART[i % SONG_ART.length];
        const rec = findRecord(prof, song, diff);
        const lv = typeof song.levels === 'object' && song.levels ? (song.levels[diff] ?? song.level) : song.level;
        list.append(h('button', { type: 'button', role: 'listitem', class: 'ui-song', 'data-song': song.id, style: `--c1:${c1};--c2:${c2}`, onclick: () => ask(song) },
          h('span', { class: 'ui-song-art', 'aria-hidden': 'true' }, icon('music'), h('span', { class: 'ui-song-lv' }, 'Lv.' + (lv ?? '?'))),
          h('span', { class: 'ui-song-info' },
            h('span', { class: 'ui-song-title' }, song.title),
            h('span', { class: 'ui-song-artist' }, song.artist || ''),
            topLine(`original:${song.id}`),
            h('span', { class: 'ui-song-chips' },
              h('span', { class: 'ui-chip' }, '빠르기 ' + song.bpm),
              song.lengthSec ? h('span', { class: 'ui-chip' }, icon('clock'), fmtClock(song.lengthSec)) : null)),
          h('span', { class: 'ui-song-best' }, rec?.rank ? h('span', { class: 'ui-rank ui-rank-' + rec.rank }, rec.rank) : h('span', { class: 'ui-song-new' }, '처음'),
            h('span', { class: 'ui-song-go' }, icon('play')))));
      });
      ytSongs.forEach((yt, idx) => {
        const [c1, c2] = SONG_ART[(idx + 2) % SONG_ART.length];
        list.append(h('button', { type: 'button', role: 'listitem', class: 'ui-song', 'data-yt': yt.videoId, style: `--c1:${c1};--c2:${c2}`, onclick: () => askYt(yt) },
          h('span', { class: 'ui-song-art', 'aria-hidden': 'true' }, icon('youtube'), h('span', { class: 'ui-song-lv' }, 'YT')),
          h('span', { class: 'ui-song-info' },
            h('span', { class: 'ui-song-title' }, yt.title),
            h('span', { class: 'ui-song-artist' }, yt.packedEnv ? '유튜브 · 악보 저장됨' : '유튜브'),
            topLine(`youtube:${yt.videoId}`),
            h('span', { class: 'ui-song-chips' },
              h('span', { class: 'ui-chip' }, '빠르기 ' + Math.round(yt.bpm)),
              yt.lengthSec ? h('span', { class: 'ui-chip' }, icon('clock'), fmtClock(yt.lengthSec)) : null)),
          h('span', { class: 'ui-song-best' }, h('span', { class: 'ui-song-go' }, icon('play')))));
      });
      list.append(h('button', { type: 'button', role: 'listitem', class: 'ui-song ui-song-mine', onclick: () => go('mysong') },
        h('span', { class: 'ui-song-art', 'aria-hidden': 'true' }, icon('plus')),
        h('span', { class: 'ui-song-info' }, h('span', { class: 'ui-song-title' }, '내 노래로 하기'), h('span', { class: 'ui-song-artist' }, '새 파일이나 유튜브 링크로 만들어요')),
        h('span', { class: 'ui-song-best' }, h('span', { class: 'ui-song-go' }, icon('next')))));
    }

    function ask(song) {
      const diff = opts.getDifficulty(); const s = getSettings();
      confirmStart({
        title: song.title,
        lines: [['난이도', diffLabel(diff)], ['건반', s.keys + '개'], ['노트 속도', (+s.speed).toFixed(1) + '배']],
        onStart: () => go('play', { song: { type: 'original', id: song.id, title: song.title }, difficulty: diff, from: 'songs' }),
      });
    }

    function askYt(yt) {
      const diff = opts.getDifficulty(); const s = getSettings();
      confirmStart({
        title: yt.title,
        lines: [['난이도', diffLabel(diff)], ['건반', s.keys + '개'], ['노트 속도', (+s.speed).toFixed(1) + '배']],
        onStart: () => go('play', {
          song: { type: 'youtube', videoId: yt.videoId, title: yt.title, bpm: yt.bpm, firstBeat: +yt.firstBeat || 0, lengthSec: yt.lengthSec || 0, env: YtLib.unpackYtSongEnv(yt) },
          difficulty: diff,
          from: 'songs',
        }),
      });
    }

    renderList();
    el.append(page({ title: '곡 고르기', backTo: () => go('home'), backLabel: '처음', cls: 'ui-songs' }, opts, list));
  },
};
