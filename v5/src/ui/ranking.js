// [소유: UI 팀] 곡별 통합 순위 — 난이도·건반 수·기기가 달라도 한 줄로. 환산 점수(가중치)로 순서를 정하고,
// 각 기록이 어떤 설정(난이도·건반·기기·노트 속도)으로 나온 점수인지 함께 보여 줌. 가중치·목록 방식은 관리자가 정함.
import { h } from '../core/dom.js';
import { toast } from '../core/router.js';
import { fmtNum, seg } from './common.js';
import * as Scores from '../online/scores.js';
import * as YtLib from '../engine/ytlibrary.js';
import { rankConfig, RANK_WEIGHTS, RANK_MODES } from '../engine/chartconfig.js';

const DIFF = { easy: '쉬움', normal: '보통', hard: '어려움' };
export const fmtW = (v) => '×' + (+v).toFixed(2).replace(/0$/, '').replace(/\.0$/, '');
const fmtDate = (t) => { try { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()}`; } catch { return ''; } };

/** 배율을 감점·보너스로: 0.8 → '점수 −20%', 1 → '점수 그대로', 1.25 → '점수 +25%' */
export const bonusText = (v) => { const p = Math.round((v - 1) * 100); return p ? `점수 ${p > 0 ? '+' : '−'}${Math.abs(p)}%` : '점수 그대로'; };

/** 기록 한 줄의 설정 표시: 보통 · 7건반 · PC · 2.0배 */
export function optionChips(e, w) {
  const dev = e.dev || 'unknown';
  const chip = (text, k, cls = '') => h('span', { class: 'ui-rk-chip ' + cls, title: w ? `가중치 ${fmtW(w[k] ?? 1)}` : null }, text);
  return h('span', { class: 'ui-rk-opts' },
    chip(DIFF[e.diff] || e.diff, e.diff, 'is-' + e.diff),
    chip(e.keys + '건반', 'k' + e.keys),
    chip(Scores.DEVICE_LABEL[dev], dev, dev === 'unknown' ? 'is-dim' : ''),
    e.speed ? h('span', { class: 'ui-rk-chip is-dim' }, e.speed.toFixed(1) + '배') : null);
}

/** 순위 화면을 box 안에 그림. me = 지금 아이디의 점수판 id */
export function renderSongRankings(box, { me = '' } = {}) {
  const cfg = rankConfig();
  const open = new Set();
  let songs = null; let filter = 'all';
  const wLine = () => {
    const g = {};
    for (const f of RANK_WEIGHTS) (g[f.group] = g[f.group] || []).push(`${f.label} ${fmtW(cfg.w[f.k])}`);
    return Object.entries(g).map(([k, v]) => `${k}: ${v.join(', ')}`).join(' · ');
  };

  const row = (e, i, sub = false) => {
    const isMe = e.id === me;
    const othersBox = h('div', { class: 'ui-rk-others', hidden: false });
    const li = h('li', { class: 'ui-rk-row' + (isMe ? ' is-me' : '') + (sub ? ' is-sub' : '') },
      h('span', { class: 'ui-lb-pos' }, sub ? '' : String(i + 1)),
      h('div', { class: 'ui-rk-who' },
        h('b', { class: 'ui-lb-name' }, e.name + (isMe ? ' (나)' : '')),
        optionChips(e, cfg.w),
        h('small', { class: 'ui-rk-raw' }, `원점수 ${fmtNum(e.score)} · ${e.rank} · 정확도 ${(+e.acc || 0).toFixed(1)}% · ${fmtDate(e.at)}`)),
      h('b', { class: 'ui-rk-w', title: '환산 점수' }, fmtNum(e.wscore)),
      YtLib.isAdmin() ? h('button', { type: 'button', class: 'btn btn-sm btn-ghost', title: '이 기록 숨기기(관리자)', 'aria-label': '이 기록 숨기기', onclick: async (ev) => {
        ev.stopPropagation(); ev.currentTarget.disabled = true;
        try { await YtLib.pushScoresBackup({ hide: [e.board + '|' + e.id], message: '점수 기록 숨김' }); toast('이 기록을 숨겼어요.'); load(); }
        catch (err) { toast(err?.message || '숨기지 못했어요.', { kind: 'warn' }); }
      } }, '✕') : null);
    if (!sub && e.others?.length) {
      // 곡 고르기에 나온 점수가 여기서 안 보인다는 혼란이 있어서, 다른 설정 기록도 접지 않고 바로 보여 줌
      othersBox.append(h('small', { class: 'ui-rk-raw' }, `${e.name}의 다른 설정 기록`), h('ol', { class: 'ui-rk-list' }, e.others.map((o) => row(o, 0, true))));
      li.append(othersBox);
    }
    return li;
  };

  const songCard = (s) => {
    const myIdx = s.rows.findIndex((e) => e.id === me);
    const top = s.rows[0];
    const body = h('ol', { class: 'ui-rk-list' }, s.rows.map((e, i) => row(e, i)));
    const det = h('details', { class: 'ui-rk-song', open: open.has(s.song) || null },
      h('summary', null,
        h('span', { class: 'ui-rk-title' }, s.title),
        h('span', { class: 'ui-rk-sum' },
          h('span', null, '🏆 ', h('b', null, top.name), ' ', fmtNum(top.wscore)),
          h('span', { class: 'ui-rk-mine' }, myIdx >= 0 ? `내 순위 ${myIdx + 1}위 / ${s.rows.length}` : `${s.rows.length}${cfg.mode === 'all' ? '개 기록' : '명'}`))),
      body);
    det.addEventListener('toggle', () => { if (det.open) open.add(s.song); else open.delete(s.song); });
    return det;
  };

  const list = h('div', { class: 'ui-rk-songs' });
  const state = h('p', { class: 'ui-hint', role: 'status', style: 'margin:4px 0 0;min-height:1.4em' });
  const draw = () => {
    if (!songs) return;
    const shown = filter === 'mine' ? songs.filter((s) => s.rows.some((e) => e.id === me || e.others?.some((o) => o.id === me))) : songs;
    list.replaceChildren(...(shown.length ? shown.map(songCard) : [h('p', { class: 'ch-empty' }, filter === 'mine' ? '아직 내가 기록한 곡이 없어요.' : '아직 아무도 기록하지 않았어요. 곡을 클리어하면 여기에 나와요.')]));
  };
  const load = async () => {
    // 이 기기에 남아 있는 점수를 먼저 보여 주고, 새 점수를 받으면 바꿔 그림
    const before = Scores.cachedSongRankings(cfg);
    if (before.length) { songs = before; draw(); } else list.replaceChildren(h('p', { class: 'ui-dim' }, '순위를 불러오는 중…'));
    state.textContent = '새 점수를 받는 중…';
    try {
      songs = await Scores.loadSongRankings(cfg, { force: true }); draw();
      state.textContent = '';
      YtLib.maybeAutoBackupScores();
    }
    catch { state.textContent = ''; if (before.length) return; list.replaceChildren(h('p', { class: 'ui-dim' }, '순위를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.')); }
  };

  box.replaceChildren(
    h('div', { class: 'ui-rk-head' },
      seg({ label: '보기', value: filter, options: [{ value: 'all', label: '모든 곡' }, { value: 'mine', label: '내가 한 곡' }], onChange: (v) => { filter = v; draw(); } }),
      h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => load() }, '새로고침')),
    h('p', { class: 'ui-hint', style: 'margin:6px 0 0' },
      `난이도·건반 수·기기가 달라도 한 곡에서 함께 겨뤄요. 큰 숫자는 환산 점수(점수 × 가중치)예요. 목록: ${RANK_MODES[cfg.mode]}.`),
    h('details', { class: 'ui-hint ui-rk-wl' }, h('summary', null, '가중치 보기 (관리자가 정해요)'), h('p', { style: 'margin:4px 0 0' }, wLine())),
    state, list);
  load();
}
