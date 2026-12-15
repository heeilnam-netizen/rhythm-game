// [소유: UI 팀] 'settings' — 건반·노트 속도·소리·오디오 보정·아이디 관리 링크.
import { h } from '../core/dom.js';
import { go } from '../core/router.js';
import { profile, getSettings, saveSettings, seg, stepper, toggle, page, setPref } from './common.js';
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
      h('section', { class: 'card ui-set-group' },
        h('h2', { class: 'ui-set-h' }, '아이디'),
        row('edit', p.name, '이름·캐릭터 바꾸기, 백업하기, 지우기', h('button', { type: 'button', class: 'btn btn-sm', onclick: () => go('profile-edit', { id: p.id }) }, '관리', icon('next'))),
        row('swap', '다른 아이디로', '가족 중 다른 사람이 할 때', h('button', { type: 'button', class: 'btn btn-sm', onclick: () => go('profiles') }, '바꾸기', icon('next'))))));
  },
};
