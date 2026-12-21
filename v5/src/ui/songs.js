// [소유: UI 팀] 'songs' — 곡 고르기. 난이도·건반 수·노트 속도를 목록 위에. 곡을 누르면 확인 후 시작(UI-08).
import { h } from '../core/dom.js';
import { go, modal } from '../core/router.js';
import * as Songs from '../engine/songs.js';
import * as YtLib from '../engine/ytlibrary.js';
import * as Scores from '../online/scores.js';
import { rankConfig } from '../engine/chartconfig.js';
import { bonusText, fmtW } from './ranking.js';
import { profile, getSettings, saveSettings, pref, setPref, seg, stepper, DIFFS, fmtClock, fmtNum, findRecord, isTouch, page } from './common.js';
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
  const w = rankConfig().w; const dev = Scores.deviceKind();
  // 순위에 쓰이는 내 점수 배율: 지금 고른 난이도·건반·기기
  const factor = h('p', { class: 'ui-hint ui-opt-factor' });
  const setFactor = () => {
    const k = getSettings().keys; const f = Scores.scoreFactor({ diff: difficulty, keys: k, dev }, w);
    factor.replaceChildren('순위 점수 = 내 점수 ', h('b', null, '× ' + (Math.round(f * 100) / 100)), ` (${DIFFS.find((d) => d.id === difficulty)?.label} ${fmtW(w[difficulty])} · ${k}건반 ${fmtW(w['k' + k])} · ${Scores.DEVICE_LABEL[dev]} ${fmtW(w[dev])})`);
  };
  const fire = () => { setFactor(); onChange?.({ difficulty, keys: getSettings().keys, speed: getSettings().speed }); };
  const row = (ico, label, ctrl, cls = '') => h('div', { class: 'ui-opt ' + cls }, h('span', { class: 'ui-opt-label' }, icon(ico), label), ctrl);
  const wrap = h('div', { class: 'card ui-opts' },
    withDiff ? row('fire', '난이도', seg({ label: '난이도', value: difficulty, options: DIFFS.map((d) => ({ value: d.id, label: d.label, sub: bonusText(w[d.id]) })), onChange: (v) => { difficulty = v; setPref('difficulty', v); fire(); } }), 'ui-opt-diff') : null,
    row('keys', '건반', seg({ label: '건반 수', value: s.keys, options: [{ value: 5, label: '5개', sub: '쉬워요' }, { value: 7, label: '7개', sub: '도전' }], onChange: (v) => { setPref('keysChosen', true); saveSettings({ keys: v }); fire(); } }), 'ui-opt-keys'),
    row('speed', '노트 속도', stepper({ label: '노트 속도', value: s.speed, min: 1, max: 4, step: 0.5, format: (v) => v.toFixed(1) + '배', onChange: (v) => { saveSettings({ speed: v }); fire(); } }), 'ui-opt-speed'), withDiff ? factor : null);
  setFactor();
  wrap.getDifficulty = () => difficulty;
  return wrap;
}

// 시작 확인 창: 여기서 바로 난이도·건반·속도를 바꾸고 시작(요구: 곡 고르기에서 난이도 바꿔 시작)
// 연습 설정 창: 속도·시작 위치·구간 길이. 고르면 onStart({from, to, rate})
export function practiceDialog({ title, lengthSec = 0, onStart }) {
  const len = Math.max(30, Math.round(+lengthSec || 0) || 300);
  let rate = pref('prRate', 0.75); let span = pref('prSpan', 30); let from = 0;
  const posTxt = h('b', null, fmtClock(0));
  const range = h('input', { type: 'range', min: 0, max: Math.max(0, len - 5), step: 1, value: 0, class: 'ui-pr-range', 'aria-label': '시작 위치' });
  const updPos = () => { from = +range.value; posTxt.textContent = fmtClock(from) + (span ? ' ~ ' + fmtClock(Math.min(len, from + span)) : ' ~ 끝'); };
  range.addEventListener('input', updPos);
  const body = h('div', { class: 'ui-confirm ui-practice' },
    h('p', { class: 'ui-hint' }, '고른 구간만 쳐요. 게임 오버가 없고, 점수·별·순위에는 남지 않아요.'),
    h('div', { class: 'ui-opt' }, h('span', { class: 'ui-opt-label' }, icon('speed'), '빠르기'),
      seg({ label: '빠르기', value: rate, options: [{ value: 1, label: '보통' }, { value: 0.75, label: '느리게', sub: '75%' }, { value: 0.5, label: '아주 느리게', sub: '50%' }], onChange: (v) => { rate = v; setPref('prRate', v); } })),
    h('div', { class: 'ui-opt' }, h('span', { class: 'ui-opt-label' }, icon('clock'), '구간 길이'),
      seg({ label: '구간 길이', value: span, options: [{ value: 15, label: '15초' }, { value: 30, label: '30초' }, { value: 60, label: '1분' }, { value: 0, label: '끝까지' }], onChange: (v) => { span = v; setPref('prSpan', v); updPos(); } })),
    h('div', { class: 'ui-pr-pos' }, h('span', { class: 'ui-opt-label' }, icon('play'), '시작 위치 ', posTxt), range,
      h('small', { class: 'ui-dim' }, lengthSec ? `곡 길이 ${fmtClock(len)}` : '곡 길이를 몰라서 5분까지 보여요.')));
  updPos();
  modal({ title: '연습: ' + (title || ''), body, actions: [{ label: '취소', kind: 'ghost', value: false }, { label: '연습 시작', kind: 'primary', value: true }],
    onClose: (v) => { if (v === true) onStart({ from, to: span ? from + span : 0, rate }); } });
}

export function confirmStart({ title, onStart, onClose, lengthSec = 0 }) {
  const touch = isTouch();
  const how = h('p', { class: 'ui-hint ui-confirm-how' });
  const setHow = () => { how.textContent = touch ? '화면 아래 건반을 눌러요.' : `키보드 ${KEY_HINT[getSettings().keys] || KEY_HINT[7]} 로 쳐요. 멈출 땐 Esc.`; };
  const opts = playOptions({ onChange: setHow });
  opts.classList.add('ui-confirm-opts');
  setHow();
  const body = h('div', { class: 'ui-confirm' }, opts, how);
  modal({ title, body, actions: [{ label: '취소', kind: 'ghost', value: false }, { label: '연습', kind: 'ghost', value: 'practice' }, { label: '시작!', kind: 'primary', value: true }], onClose: (v) => {
    onClose?.(); const diff = opts.getDifficulty();
    if (v === true) onStart(diff);
    else if (v === 'practice') practiceDialog({ title, lengthSec, onStart: (pr) => onStart(diff, pr) });
  } });
}

export const songsScreen = {
  mount(el) {
    const p = profile();
    if (!p) { go('profiles', {}, { replace: true }); return; }
    touchDefaultOnce();
    const list = h('div', { class: 'ui-song-list', role: 'list' });
    let opts = playOptions({ onChange: () => renderList() });
    // 확인 창에서 바꾼 값을 목록 위 선택에도 반영
    const syncOpts = () => { const n = playOptions({ onChange: () => renderList() }); opts.replaceWith(n); opts = n; renderList(); };
    let ytSongs = [];
    YtLib.loadYtLibrary().then((rows) => { ytSongs = rows || []; renderList(); }).catch(() => {});
    let bestAny = new Map(); // 곡마다 환산 점수 1위(난이도·건반·기기 배율을 곱해 비교)
    const rankW = rankConfig().w;
    Scores.loadTops().then((t) => { for (const e of t.all) { const k = Scores.parseBoard(e.board)?.song; const ws = Scores.weightedScore(e, rankW); if (k && !(bestAny.get(k)?.wscore >= ws)) bestAny.set(k, { ...e, wscore: ws }); } if (list.isConnected) renderList(); }).catch(() => {});
    const topLine = (songKey) => {
      const o = bestAny.get(songKey); if (!o) return null; const pb = Scores.parseBoard(o.board);
      return h('span', { class: 'ui-song-top' }, '🏆 ', o.name, ' ', fmtNum(o.wscore), ` (${DIFFS.find((d) => d.id === pb.diff)?.label || pb.diff}·${pb.keys}건반)`);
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
      confirmStart({
        title: song.title, onClose: syncOpts, lengthSec: song.lengthSec || 0,
        onStart: (diff, practice) => go('play', { song: { type: 'original', id: song.id, title: song.title }, difficulty: diff, from: 'songs', practice }),
      });
    }

    function askYt(yt) {
      confirmStart({
        title: yt.title, onClose: syncOpts, lengthSec: yt.lengthSec || 0,
        onStart: (diff, practice) => go('play', {
          song: { type: 'youtube', videoId: yt.videoId, title: yt.title, bpm: yt.bpm, firstBeat: +yt.firstBeat || 0, lengthSec: yt.lengthSec || 0, env: YtLib.unpackYtSongEnv(yt) },
          difficulty: diff,
          from: 'songs', practice,
        }),
      });
    }

    renderList();
    el.append(page({ title: '곡 고르기', backTo: () => go('home'), backLabel: '처음', cls: 'ui-songs' }, opts, list));
  },
};
