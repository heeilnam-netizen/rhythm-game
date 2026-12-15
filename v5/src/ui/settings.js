// [소유: UI 팀] 'settings' — 건반·노트 속도·소리·오디오 보정·아이디 관리 링크.
import { h } from '../core/dom.js';
import { go, toast } from '../core/router.js';
import { profile, getSettings, saveSettings, seg, stepper, toggle, page, setPref } from './common.js';
import * as YtLib from '../engine/ytlibrary.js';
import { icon } from './icons.js';

function row(ico, title, desc, ctrl, cls = '') {
  return h('div', { class: 'ui-set-row ' + cls },
    h('span', { class: 'ui-set-ico' }, icon(ico)),
    h('div', { class: 'ui-set-text' }, h('b', null, title), desc ? h('small', null, desc) : null),
    h('div', { class: 'ui-set-ctrl' }, ctrl));
}

export const settingsScreen = {
  mount(el) {
    const p = profile();
    if (!p) { go('profiles', {}, { replace: true }); return; }
    const s = getSettings(p);
    const fmtOffset = (ms) => (ms > 0 ? '+' : '') + Math.round(ms) + 'ms';

    const vol = h('input', { type: 'range', class: 'ui-range', min: '0', max: '100', step: '5', value: String(Math.round((s.volume ?? 0.8) * 100)), 'aria-label': '소리 크기' });
    const volOut = h('output', { class: 'ui-range-val' }, Math.round((s.volume ?? 0.8) * 100) + '%');
    vol.addEventListener('input', () => { volOut.textContent = vol.value + '%'; });
    vol.addEventListener('change', () => saveSettings({ volume: +vol.value / 100 }));

    const ghGroup = h('section', { class: 'card ui-set-group', id: 'ghAuthGroup' });
    function renderGhGroup() {
      const auth = YtLib.getGhAuth();
      const loggedIn = YtLib.isAdmin();
      const days = YtLib.tokenDaysLeft();
      if (loggedIn) {
        const syncBtn = h('button', { type: 'button', class: 'btn btn-sm btn-primary' }, '게임+악보 올리기');
        syncBtn.addEventListener('click', async () => {
          syncBtn.disabled = true; syncBtn.textContent = '올리는 중…';
          try {
            const res = await YtLib.pushGhDeploy((st) => { syncBtn.textContent = st; });
            const htmlMsg = { uploaded: ' + 게임 파일', 'skip-older': ' (게임 파일은 온라인이 더 최신이라 건너뜀)' }[res.html] || '';
            toast(`악보 ${res.count}곡을 올렸어요${htmlMsg}!`, { kind: 'good' });
          } catch (e) {
            toast(e?.message || '깃허브 업로드에 실패했어요.', { kind: 'warn' });
          } finally { syncBtn.disabled = false; syncBtn.textContent = '게임+악보 올리기'; }
        });
        const outBtn = h('button', { type: 'button', class: 'btn btn-sm btn-ghost' }, '로그아웃');
        outBtn.addEventListener('click', () => { YtLib.logoutGh(); toast('GitHub 로그아웃했어요.'); renderGhGroup(); });
        ghGroup.replaceChildren(
          h('h2', { class: 'ui-set-h' }, '관리자 (악보 올리기)'),
          row('online', `@${auth.user} 관리자로 로그인됨`, (days != null ? (days <= 14 ? `⚠ 열쇠(토큰)가 ${Math.max(0, days)}일 뒤 끝나요. 새로 만들어 다시 로그인해 주세요. · ` : `열쇠 남은 기간 ${days}일 · `) : '') + '악보 목록(PC 실행기에서는 게임 파일도)을 올려요.', h('div', { class: 'ui-btn-row', style: 'margin:0' }, syncBtn, outBtn)),
          row('music', '자동 업로드', '유튜브 곡을 분석하거나 지울 때마다 바로 GitHub에 반영해요.', toggle({ label: '자동 업로드', checked: auth.autoUpload !== false, onChange: (v) => YtLib.setGhAuth({ autoUpload: v }) }))
        );
      } else {
        const repoInp = h('input', { class: 'ui-input', id: 'ghRepo', type: 'text', value: auth.repo, placeholder: 'owner/repo', autocomplete: 'off' });
        const brInp = h('input', { class: 'ui-input', id: 'ghBranch', type: 'text', value: auth.branch, placeholder: 'main', autocomplete: 'off', style: 'max-width:110px' });
        const tokInp = h('input', { class: 'ui-input', id: 'ghToken', type: 'password', value: '', placeholder: 'github_pat_... (전용 열쇠)', autocomplete: 'off' });
        const err = h('p', { class: 'ui-err', role: 'alert', style: 'margin:4px 0 0' });
        const loginBtn = h('button', { type: 'button', class: 'btn btn-sm btn-primary', id: 'ghLoginBtn' }, '로그인');
        loginBtn.addEventListener('click', async () => {
          err.textContent = '';
          loginBtn.disabled = true; loginBtn.textContent = '확인 중…';
          try {
            const res = await YtLib.loginGh({ token: tokInp.value, repo: repoInp.value, branch: brInp.value });
            loginBtn.textContent = '파일 올리는 중…';
            try {
              const dep = await YtLib.pushGhDeploy();
              toast(`@${res.user} 관리자 로그인 + 악보 ${dep.count}곡 올리기 완료!`, { kind: 'good' });
            } catch (de) {
              toast(`@${res.user} 로그인 완료! (자동 배포: ${de?.message || '실패'})`, { kind: 'warn' });
            }
            renderGhGroup();
          } catch (e) {
            err.textContent = e?.message || 'GitHub 로그인에 실패했어요.';
          } finally { loginBtn.disabled = false; loginBtn.textContent = '로그인'; }
        });
        const steps = h('ol', { class: 'ui-hint', style: 'margin:6px 0 10px;padding-left:18px;line-height:1.6' },
          h('li', null, 'GitHub 로그인 후 ', h('a', { href: 'https://github.com/settings/personal-access-tokens/new', target: '_blank', rel: 'noopener' }, '전용 열쇠 만들기 페이지'), '를 열어요.'),
          h('li', null, '이름: 리듬게임 · 만료: 가장 긴 기간(1년) 선택'),
          h('li', null, 'Repository access → "Only select repositories" → rhythm-game 하나만'),
          h('li', null, 'Permissions → Contents 만 "Read and write" → 만들기'),
          h('li', null, '나온 열쇠(github_pat_…)를 아래에 붙여 넣고 로그인'));
        const body = h('div', null,
          h('p', { class: 'ui-hint', style: 'margin:0 0 4px' }, '관리자만 필요해요. 게임·점수·아이디는 로그인 없이 모두 그대로 쓸 수 있어요.'),
          h('p', { class: 'ui-hint', style: 'margin:0' }, '이 열쇠는 rhythm-game 저장소 파일만 고칠 수 있어서, 잃어버려도 다른 저장소·계정은 안전해요. 열쇠는 이 기기에만 저장돼요(다른 가족 기기엔 넣지 마세요).'),
          steps,
          h('div', { class: 'ui-field', style: 'margin-bottom:8px' },
            h('label', { class: 'ui-label-sm', for: 'ghRepo' }, '저장소 / 브랜치'),
            h('div', { class: 'ui-input-row' }, repoInp, brInp)),
          h('div', { class: 'ui-field', style: 'margin-bottom:4px' },
            h('label', { class: 'ui-label-sm', for: 'ghToken' }, '전용 열쇠 (토큰)'),
            h('div', { class: 'ui-input-row' }, tokInp, loginBtn)),
          err);
        ghGroup.replaceChildren(
          h('details', null,
            h('summary', { class: 'ui-set-h', style: 'cursor:pointer' }, '관리자 로그인 (악보 올리기)'),
            body)
        );
      }
    }
    renderGhGroup();

    el.append(page({ title: '설정', cls: 'ui-settings' },
      h('section', { class: 'card ui-set-group' },
        h('h2', { class: 'ui-set-h' }, '플레이'),
        row('keys', '건반 수', '휴대폰은 5개가 쉬워요.', seg({ label: '건반 수', value: s.keys, options: [{ value: 5, label: '5개' }, { value: 7, label: '7개' }], onChange: (v) => { setPref('keysChosen', true); saveSettings({ keys: v }); } })),
        row('speed', '노트 속도', '빠를수록 노트 사이가 넓어져요.', stepper({ label: '노트 속도', value: s.speed, min: 1, max: 4, step: 0.5, format: (v) => v.toFixed(1) + '배', onChange: (v) => saveSettings({ speed: v }) })),
        row('music', '멜로디 분석 방식', 'A(브라우저)는 모든 기기, B(Python 정밀)는 PC 실행기 전용이에요.', seg({ label: '멜로디 분석 방식', value: s.analysisMode || 'browser', options: [{ value: 'browser', label: 'A (브라우저)' }, { value: 'python', label: 'B (Python 정밀)' }], onChange: (v) => saveSettings({ analysisMode: v }) })),
        row('sparkle', '화려한 효과', '느린 기기에서는 꺼 주세요.', toggle({ label: '화려한 효과', checked: s.effects !== false, onChange: (v) => saveSettings({ effects: v }) }))),
      h('section', { class: 'card ui-set-group' },
        h('h2', { class: 'ui-set-h' }, '소리'),
        row('volume', '소리 크기', null, h('div', { class: 'ui-range-wrap' }, vol, volOut), 'ui-set-wide'),
        row('music', '효과음', '건반을 칠 때 나는 소리예요.', toggle({ label: '효과음', checked: s.sfx !== false, onChange: (v) => saveSettings({ sfx: v }) })),
        row('headphones', '소리 맞추기', `지금: ${fmtOffset(s.audioOffsetMs || 0)} · 블루투스 이어폰이면 꼭 해 주세요.`,
          h('button', { type: 'button', class: 'btn btn-sm', onclick: () => go('calibrate') }, '맞추기', icon('next')))),
      ghGroup,
      h('section', { class: 'card ui-set-group' },
        h('h2', { class: 'ui-set-h' }, '아이디'),
        row('edit', p.name, '이름·캐릭터 바꾸기, 백업하기, 지우기', h('button', { type: 'button', class: 'btn btn-sm', onclick: () => go('profile-edit', { id: p.id }) }, '관리', icon('next'))),
        row('swap', '다른 아이디로', '가족 중 다른 사람이 할 때', h('button', { type: 'button', class: 'btn btn-sm', onclick: () => go('profiles') }, '바꾸기', icon('next'))))));
  },
};
