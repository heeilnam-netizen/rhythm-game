// [소유: 캐릭터 팀] 'records'(기록·업적), 'profile-edit'(이름·캐릭터·백업·삭제) 화면.
import { h } from '../core/dom.js';
import { go, toast, confirmDialog } from '../core/router.js';
import { Profiles, levelFromXp, NAME_ERRORS, NAME_MAX } from '../data/profiles.js';
import { achievementProgress } from '../data/rewards.js';
import { charById } from './catalog.js';
import { createAvatar } from './avatar.js';
import { renderCharacterPicker } from './components.js';
import { seg } from '../ui/common.js';
import { renderSongRankings } from '../ui/ranking.js';
import { myEntryId, scoreFactor } from '../online/scores.js';
import { rankConfig } from '../engine/chartconfig.js';

// 내 기록의 순위 점수: 저장된 값, 없으면(예전 기록) 난이도·건반 배율만 곱함
function recW(r, w) {
  if (r.bestW != null) return r.bestW;
  const keys = /:(5|7)k(?::|$)/.exec(r.k || '')?.[1];
  return Math.round((+r.best || 0) * scoreFactor({ diff: r.difficulty, keys, dev: r.dev }, w));
}

const fmt = (n) => Math.round(+n || 0).toLocaleString('ko-KR');
const DIFF = { easy: '쉬움', normal: '보통', hard: '어려움' };
const TYPE = { original: '', file: '내 노래(파일)', youtube: '유튜브' };

export const recordsScreen = {
  tab: 'records',
  mount(el, params = {}) {
    const p = Profiles.current();
    if (!p) { go('profiles', {}, { replace: true }); return; }
    // 위쪽 탭: 내 기록 / 곡별 순위(모든 사람)
    const mineBox = h('div', { class: 'ch-rec-tab' });
    const rankBody = h('div');
    const rankBox = h('div', { class: 'ch-rec-tab' }, h('div', { class: 'ch-page' }, h('section', { class: 'card' }, h('h2', null, '곡별 순위 (모든 사람)'), rankBody)));
    let rankDrawn = false;
    const showTab = (v) => {
      mineBox.hidden = v !== 'mine'; rankBox.hidden = v !== 'rank';
      if (v === 'rank' && !rankDrawn) { rankDrawn = true; renderSongRankings(rankBody, { me: myEntryId(p) }); }
    };
    const first = params.tab === 'rank' ? 'rank' : 'mine';
    el.append(
      h('div', { class: 'ch-page ch-rec-tabbar' },
        seg({ label: '기록 보기', value: first, options: [{ value: 'mine', label: '내 기록' }, { value: 'rank', label: '곡별 순위' }], onChange: showTab })),
      mineBox, rankBox);
    el = mineBox; // 아래 '내 기록' 내용은 이 탭 안에 그림
    const lv = levelFromXp(p.xp);
    const recs = Object.entries(p.records).map(([k, r]) => ({ k, ...r })).sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0));
    const rw = rankConfig().w;
    const ach = achievementProgress(p);
    const done = ach.filter((a) => a.done).length;
    el.append(h('div', { class: 'ch-page ch-records' },
      h('h1', null, `${p.name}의 기록`),
      h('section', { class: 'card ch-lv' },
        h('div', { class: 'ch-row' }, h('b', null, `Lv.${lv.level}`), h('span', { class: 'ch-rec-sub' }, `다음 레벨까지 경험치 ${fmt(lv.need - lv.inLevel)}`)),
        h('div', { class: 'ch-bar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': lv.need, 'aria-valuenow': lv.inLevel }, h('i', { style: { width: (lv.inLevel / lv.need * 100).toFixed(1) + '%' } }))),
      h('div', { class: 'ch-stats' },
        stat('연주한 곡', fmt(p.stats.plays) + '번'), stat('클리어', fmt(p.stats.clears) + '번'), stat('최고 콤보', fmt(p.stats.bestCombo)),
        stat('맞힌 노트', fmt(p.stats.notes)), stat('모은 별', fmt(p.stats.starsEarned)), stat('대결 승리', `${fmt(p.stats.wins)} / ${fmt(p.stats.battles)}`)),
      h('section', { class: 'card' },
        h('h2', null, '곡별 최고 기록'),
        recs.length ? h('p', { class: 'ch-rec-sub' }, '큰 숫자는 난이도·건반·기기 배율을 곱한 순위 점수예요(곡별 순위와 같은 기준).') : null,
        recs.length ? h('div', { class: 'ch-rec-list' }, recs.slice(0, 60).map((r) => h('div', { class: 'ch-rec' },
          h('span', { class: 'ch-rec-rank ch-rank-' + r.rank }, r.rank),
          h('div', { style: { minWidth: 0 } },
            h('div', { class: 'ch-rec-title' }, r.title || '곡'),
            h('div', { class: 'ch-rec-sub' }, [DIFF[r.difficulty], TYPE[r.songType], `${fmt(r.plays)}번`, r.clears ? `클리어 ${fmt(r.clears)}` : null, `정확도 ${(+r.accuracy || 0).toFixed(1)}%`].filter(Boolean).join(' · '))),
          h('div', { class: 'ch-rec-score' }, fmt(recW(r, rw)), h('div', { class: 'ch-rec-sub' }, `원점수 ${fmt(r.best)} · 콤보 ${fmt(r.maxCombo)}`)))))
          : h('p', { class: 'ch-empty' }, '아직 기록이 없어요. 한 곡 연주해 볼까요?', h('br'), h('button', { type: 'button', class: 'btn btn-primary', style: { marginTop: '10px' }, onclick: () => go('songs') }, '곡 고르기'))),
      h('section', { class: 'card' },
        h('h2', null, `업적 ${done} / ${ach.length}`),
        h('div', { class: 'ch-ach-grid' }, ach.map((a) => h('div', { class: 'ch-ach' + (a.done ? ' is-done' : ''), 'aria-label': `${a.title} ${a.done ? '달성' : '아직'}` },
          h('span', { class: 'ch-ach-ico', 'aria-hidden': 'true' }, a.done ? '🏆' : '🔒'),
          h('div', { style: { minWidth: 0, flex: 1 } },
            h('b', null, a.title, ' ', h('span', { class: 'ch-price' }, `★${a.stars}`)),
            h('small', null, a.desc),
            !a.done && a.prog ? h('div', { class: 'ch-bar' }, h('i', { style: { width: Math.min(100, a.prog[0] / a.prog[1] * 100).toFixed(0) + '%' } })) : null)))))));
    showTab(first);
  },
};
function stat(label, v) { return h('div', { class: 'ch-stat' }, h('small', null, label), h('b', null, v)); }

export const profileEditScreen = {
  tab: 'settings',
  mount(el) {
    const p = Profiles.current();
    if (!p) { go('profiles', {}, { replace: true }); return; }
    const avBox = h('div', { class: 'ch-pe-av' });
    const av = createAvatar(avBox, { character: p.character, equip: p.equip, adjust: p.adjust, view: 'card', mood: 'happy' });
    const nameIn = h('input', { class: 'ch-input', id: 'chPeName', type: 'text', value: p.name, maxlength: String(NAME_MAX + 8), autocomplete: 'off', 'aria-describedby': 'chPeNameMsg' });
    const nameMsg = h('p', { class: 'ch-msg', id: 'chPeNameMsg', role: 'alert' });
    const saveName = h('button', { type: 'button', class: 'btn btn-primary', id: 'chPeNameSave' }, '이름 바꾸기');
    const pick = h('div');
    const charMsg = h('p', { class: 'ch-msg', role: 'status' });
    const fileIn = h('input', { type: 'file', accept: 'application/json,.json', class: 'ch-file', id: 'chPeFile', 'aria-label': '백업 파일 고르기' });
    const bkMsg = h('p', { class: 'ch-msg', role: 'status', id: 'chPeBkMsg' });
    const delMsg = h('p', { class: 'ch-msg', role: 'status' });

    function doRename() {
      const v = nameIn.value;
      const code = Profiles.validateName(v, p.id);
      if (code) { nameMsg.textContent = NAME_ERRORS[code]; nameMsg.className = 'ch-msg is-err'; nameIn.classList.add('is-err'); nameIn.focus(); return; }
      try { Profiles.rename(p.id, v); nameMsg.textContent = '이름을 바꿨어요.'; nameMsg.className = 'ch-msg is-ok'; nameIn.classList.remove('is-err'); nameIn.value = Profiles.current().name; }
      catch (e) { nameMsg.textContent = NAME_ERRORS[e.code] || '이름을 바꾸지 못했어요.'; nameMsg.className = 'ch-msg is-err'; }
    }
    saveName.addEventListener('click', doRename);
    nameIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doRename(); } });
    nameIn.addEventListener('input', () => { nameMsg.textContent = ''; nameIn.classList.remove('is-err'); });

    const picker = renderCharacterPicker(pick, { value: p.character, onChange: (id) => {
      Profiles.update((q) => { q.character = id; });
      av.update({ character: id });
      charMsg.textContent = `${charById(id).name}(으)로 바꿨어요. 산 아이템은 그대로예요.`; charMsg.className = 'ch-msg is-ok';
    } });

    function exportFile() {
      const text = Profiles.exportJSON();
      const d = new Date(); const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
      const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: `건반리듬게임-백업-${ymd}.json` });
      document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      bkMsg.textContent = `아이디 ${Profiles.list().length}개를 파일로 저장했어요.`; bkMsg.className = 'ch-msg is-ok';
    }
    fileIn.addEventListener('change', async () => {
      const f = fileIn.files?.[0]; fileIn.value = '';
      if (!f) return;
      if (f.size > 5 * 1024 * 1024) { bkMsg.textContent = '파일이 너무 커요.'; bkMsg.className = 'ch-msg is-err'; return; }
      try {
        const r = Profiles.importJSON(await f.text());
        bkMsg.textContent = `가져왔어요: 새 아이디 ${r.added}개, 바뀐 아이디 ${r.replaced}개.`; bkMsg.className = 'ch-msg is-ok';
        toast('백업을 가져왔어요.', { kind: 'ok' });
      } catch (e) { bkMsg.textContent = e.code === 'format' ? e.message : '백업 파일을 읽지 못했어요.'; bkMsg.className = 'ch-msg is-err'; }
    });
    async function del() {
      const ok = await confirmDialog(`'${p.name}' 아이디를 지울까요?\n별·아이템·기록이 모두 사라져요. 먼저 백업 파일을 저장해 두면 되살릴 수 있어요.`, { ok: '지우기', cancel: '그만두기', title: '아이디 지우기' });
      if (!ok) return;
      Profiles.remove(p.id);
      toast('아이디를 지웠어요.', { kind: 'info' });
      go(Profiles.list().length ? 'profiles' : 'welcome', {}, { replace: true });
    }

    const issue = Profiles.loadIssue;
    el.append(h('div', { class: 'ch-page ch-profile-edit' },
      h('div', { class: 'ch-row' }, h('button', { type: 'button', class: 'btn btn-quiet', onclick: () => go('settings') }, '← 설정'), h('h1', { style: { flex: 1 } }, '아이디 관리')),
      issue?.kind === 'corrupt' ? h('p', { class: 'card ch-msg is-err' }, `저장된 정보가 손상돼서 원래 내용을 '${issue.backupKey}'에 따로 보관했어요.`) : null,
      h('div', { class: 'ch-pe-grid' },
        avBox,
        h('div', { class: 'ch-section' },
          h('section', { class: 'card ch-section' },
            h('div', { class: 'ch-field' }, h('label', { for: 'chPeName' }, '이름'), h('div', { class: 'ch-row' }, nameIn, saveName), nameMsg)),
          h('section', { class: 'card ch-section' }, h('h2', null, '캐릭터'), pick, charMsg),
          h('section', { class: 'card ch-section' },
            h('h2', null, '백업'),
            h('p', { class: 'ch-rec-sub' }, '다른 기기나 주소로 옮길 때 파일로 저장했다가 가져오세요.'),
            h('div', { class: 'ch-row' },
              h('button', { type: 'button', class: 'btn btn-ghost', id: 'chPeExport', onclick: exportFile }, '파일로 저장'),
              h('label', { class: 'btn btn-ghost', for: 'chPeFile', id: 'chPeImport' }, '파일에서 가져오기'), fileIn),
            bkMsg),
          h('section', { class: 'card ch-section ch-danger' },
            h('h2', null, '아이디 지우기'),
            h('button', { type: 'button', class: 'btn btn-danger', id: 'chPeDelete', onclick: del }, `'${p.name}' 지우기`), delMsg)))));
    return () => { av.destroy(); picker.destroy(); };
  },
};
