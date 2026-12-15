// [소유: UI 팀] 'welcome' — 첫 실행·새 아이디 만들기. params: {mode:'add'|undefined, next:[name, params]?}
import { h } from '../core/dom.js';
import { go, toast } from '../core/router.js';
import * as CharComp from '../char/components.js';
import * as Catalog from '../char/catalog.js';
import { Profiles, avatar } from './common.js';
import { icon } from './icons.js';

const ERR = {
  empty: '이름을 적어 주세요.',
  dup: '이미 있는 이름이에요. 다른 이름을 적어 주세요.',
  long: '이름이 너무 길어요. 조금 줄여 주세요.',
};

export const welcomeScreen = {
  shell: false,
  mount(el, params = {}) {
    const adding = params.mode === 'add' || Profiles.list().length > 0;
    const chars = Catalog.CHARACTERS || [];
    let character = chars[0]?.id || 'ari'; // 새로 만들 때마다 처음 상태로(UI-27)
    let av = null;

    const input = h('input', { class: 'ui-input ui-input-lg', id: 'wcName', type: 'text', maxlength: '20', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'done', placeholder: '예: 민지, 아빠, 첫째', 'aria-describedby': 'wcNameErr', 'aria-invalid': 'false' });
    const err = h('p', { class: 'ui-err', id: 'wcNameErr', role: 'alert' });
    const pickerBox = h('div', { class: 'ui-wc-picker' });
    const preview = h('div', { class: 'ui-wc-preview' });
    const charName = h('p', { class: 'ui-wc-charname' });
    const submit = h('button', { type: 'button', class: 'btn btn-primary btn-lg btn-block', id: 'wcSubmit' }, '무대에 오르기', icon('next'));

    function showErr(code) {
      const msg = code ? (ERR[code] || '다시 해 주세요.') : '';
      err.textContent = msg;
      input.setAttribute('aria-invalid', msg ? 'true' : 'false');
      input.classList.toggle('is-err', !!msg);
    }
    function liveCheck() {
      const v = input.value.trim();
      if (!v) { showErr(null); return; }
      const dup = Profiles.list().some((p) => String(p.name).trim().toLowerCase() === v.toLowerCase());
      showErr(dup ? 'dup' : null);
    }
    input.addEventListener('input', liveCheck);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); create(); } });

    function setChar(id) {
      character = id;
      const c = chars.find((x) => x.id === id);
      charName.replaceChildren(c ? h('b', null, c.name) : '', c?.desc ? h('span', null, ' · ' + c.desc) : '');
      if (av?.update) { try { av.update({ character: id, equip: {}, adjust: {} }); return; } catch {} }
      try { av?.destroy(); } catch {}
      preview.replaceChildren();
      av = avatar(preview, { profile: { character: id, equip: {}, adjust: {} }, view: 'card' });
    }

    function create() {
      const name = input.value.trim();
      const fail = (code) => { showErr(code); input.focus(); input.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
      if (!name) return fail('empty');
      if (Profiles.list().some((p) => String(p.name).trim().toLowerCase() === name.toLowerCase())) return fail('dup');
      try {
        const p = Profiles.create({ name, character });
        toast(`환영해요, ${p.name}!`, { kind: 'ok' });
        const next = Array.isArray(params.next) ? params.next : ['home', {}];
        go(next[0], next[1] || {}, { replace: true });
      } catch (e) {
        if (e?.code) showErr(e.code);
        else if (!name) showErr('empty');
        else { console.error(e); showErr(null); err.textContent = '아이디를 만들지 못했어요. 다시 해 주세요.'; input.classList.add('is-err'); }
        input.focus();
        input.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }
    submit.addEventListener('click', create);

    try {
      if (typeof CharComp.renderCharacterPicker === 'function') CharComp.renderCharacterPicker(pickerBox, { value: character, onChange: (id) => setChar(id) });
    } catch (e) { console.error('[ui] character picker', e); }

    el.append(h('div', { class: 'ui-page ui-welcome' },
      adding ? h('div', { class: 'ui-page-head' }, h('button', { type: 'button', class: 'btn btn-quiet ui-back', onclick: () => go('profiles', {}, { replace: true }) }, icon('back'), h('span', null, '아이디 목록'))) : null,
      h('header', { class: 'ui-wc-hero' },
        h('div', { class: 'ui-wc-eq', 'aria-hidden': 'true' }, [1, 2, 3, 4, 5, 6, 7].map((i) => h('i', { style: { animationDelay: (i * 0.11) + 's' } }))),
        h('h1', { class: 'ui-wc-title' }, adding ? '새 아이디 만들기' : '건반 리듬게임'),
        h('p', { class: 'ui-wc-lead' }, adding ? '이름과 캐릭터를 골라요.' : '나만의 아이돌과 무대에 올라요!')),
      h('div', { class: 'ui-wc-grid' },
        h('section', { class: 'card ui-wc-form' },
          h('label', { class: 'ui-label', for: 'wcName' }, h('span', { class: 'ui-num' }, '1'), '내 이름'),
          input, err,
          h('p', { class: 'ui-hint' }, '가족이 각자 만들면 기록이 따로 쌓여요.'),
          h('p', { class: 'ui-label' }, h('span', { class: 'ui-num' }, '2'), '내 캐릭터'),
          pickerBox),
        h('aside', { class: 'card ui-wc-side' }, preview, charName)),
      h('div', { class: 'ui-sticky-cta' }, submit)));

    setChar(character);
    if (!adding) setTimeout(() => { if (!matchMedia('(pointer: coarse)').matches) input.focus(); }, 50);
    return () => { try { av?.destroy(); } catch {} };
  },
};
