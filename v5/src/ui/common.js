// [소유: UI 팀] 화면들이 같이 쓰는 도우미: 설정 읽기/쓰기, 조사, 시간 표시, 공통 컨트롤.
import { h } from '../core/dom.js';
import { bus } from '../core/bus.js';
import { storage } from '../core/storage.js';
import * as ProfilesMod from '../data/profiles.js';
import * as AvatarMod from '../char/avatar.js';
import { icon } from './icons.js';

export const Profiles = ProfilesMod.Profiles;
const FALLBACK_SETTINGS = { keys: 7, speed: 2.0, audioOffsetMs: 0, visualOffsetMs: 0, volume: 0.8, sfx: true, effects: true, laneCover: 0 };
export const defaultSettings = () => ({ ...FALLBACK_SETTINGS, ...(ProfilesMod.DEFAULT_SETTINGS || {}) });

export const profile = () => { try { return Profiles.current(); } catch (e) { console.error(e); return null; } };
export function getSettings(p = profile()) { return { ...defaultSettings(), ...(p?.settings || {}) }; }
export function saveSettings(patch) {
  let next = null;
  Profiles.update((p) => { p.settings = { ...defaultSettings(), ...(p.settings || {}), ...patch }; next = p.settings; });
  if (!next) next = { ...getSettings(), ...patch };
  bus.emit('settings:changed', next);
  return next;
}

// 개인 UI 기억(마지막 난이도 등). 아이디별로 따로.
export function pref(key, fallback) { const p = profile(); return storage.get('ui:' + (p?.id || '_') + ':' + key, fallback); }
export function setPref(key, v) { const p = profile(); storage.set('ui:' + (p?.id || '_') + ':' + key, v); }

export const DIFFS = [
  { id: 'easy', label: '쉬움' },
  { id: 'normal', label: '보통' },
  { id: 'hard', label: '어려움' },
];
export const diffLabel = (d) => (DIFFS.find((x) => x.id === d) || DIFFS[1]).label;

// ── 환경
export const isFileProtocol = () => location.protocol === 'file:';
export const isTouch = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
export function canShareScreenAudio() {
  const md = navigator.mediaDevices;
  if (!md || typeof md.getDisplayMedia !== 'function') return false;
  if (isTouch()) return false; // iOS·안드로이드 브라우저는 소리 공유를 못 함
  return true;
}

// ── 한국어
export function josa(word, pair) {
  const [a, b] = pair.split('/'); // 받침 있을 때 / 없을 때 : '을/를', '이/가', '은/는', '과/와', '으로/로', '아/야'
  const s = String(word ?? '');
  const ch = s.charCodeAt(s.length - 1);
  if (!(ch >= 0xac00 && ch <= 0xd7a3)) { // 한글이 아니면 숫자 끝소리 대충 판단
    const last = s.slice(-1);
    const bat = /[013678]$/.test(last) || /[LMNRlmnr]$/.test(last);
    return s + (bat ? a : b);
  }
  const jong = (ch - 0xac00) % 28;
  if (pair === '으로/로' && jong === 8) return s + b; // ㄹ 받침 + 로
  return s + (jong ? a : b);
}
export function fmtTime(sec) {
  sec = Math.max(0, Math.round(+sec || 0));
  const m = Math.floor(sec / 60); const s = sec % 60;
  return m ? `${m}분${s ? ' ' + s + '초' : ''}` : `${s}초`;
}
export const fmtClock = (sec) => { sec = Math.max(0, Math.round(+sec || 0)); return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); };
export const fmtNum = (n) => Math.round(+n || 0).toLocaleString('ko-KR');

// ── 기록 찾기 (songKey 형식이 정해지기 전이라 몇 가지 후보를 본다)
export function findRecord(p, song, diff) {
  const recs = p?.records || {};
  const keys = [];
  if (song?.id) keys.push(`original:${song.id}:${diff}`, `original:${song.id}/${diff}`, `${song.id}:${diff}`, `original:${song.id}`);
  for (const k of keys) if (recs[k]) return recs[k];
  return null;
}

export function newPlayId() {
  try { if (crypto.randomUUID) return crypto.randomUUID(); } catch {}
  return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

// ── 공통 컨트롤
// 단일 선택 버튼 묶음. options: [{value, label, sub?, disabled?}]
export function seg({ label, options, value, onChange, cls = '' }) {
  const wrap = h('div', { class: 'ui-seg ' + cls, role: 'radiogroup', 'aria-label': label || null });
  const btns = options.map((o) => {
    const b = h('button', { type: 'button', class: 'ui-seg-btn', role: 'radio', 'aria-checked': String(o.value === value), disabled: o.disabled || null, 'data-value': String(o.value) },
      h('span', { class: 'ui-seg-label' }, o.label), o.sub ? h('span', { class: 'ui-seg-sub' }, o.sub) : null);
    b.addEventListener('click', () => { set(o.value); onChange?.(o.value); });
    return b;
  });
  wrap.append(...btns);
  wrap.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    const en = options.filter((o) => !o.disabled); const i = en.findIndex((o) => o.value === value);
    const n = en[(i + (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1) + en.length) % en.length];
    if (n) { e.preventDefault(); set(n.value); onChange?.(n.value); btns[options.indexOf(n)].focus(); }
  });
  function set(v) { value = v; btns.forEach((b, i) => { const on = options[i].value === v; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; }); }
  set(value);
  wrap.set = set;
  return wrap;
}

// − 값 + 조절기
export function stepper({ label, value, min, max, step = 1, format = (v) => String(v), onChange }) {
  const out = h('output', { class: 'ui-step-val', 'aria-live': 'polite' });
  const dec = h('button', { type: 'button', class: 'btn btn-ghost btn-icon ui-step-btn', 'aria-label': (label || '') + ' 줄이기' }, icon('minus'));
  const inc = h('button', { type: 'button', class: 'btn btn-ghost btn-icon ui-step-btn', 'aria-label': (label || '') + ' 늘리기' }, icon('plus'));
  const wrap = h('div', { class: 'ui-stepper', role: 'group', 'aria-label': label || null }, dec, out, inc);
  const round = (v) => Math.round(v / step) * step;
  function set(v, fire) {
    v = Math.min(max, Math.max(min, +(+round(v)).toFixed(4)));
    value = v; out.textContent = format(v);
    dec.disabled = v <= min; inc.disabled = v >= max;
    if (fire) onChange?.(v);
  }
  dec.addEventListener('click', () => set(value - step, true));
  inc.addEventListener('click', () => set(value + step, true));
  set(value, false);
  wrap.set = (v) => set(v, false);
  return wrap;
}

// 켜기/끄기 스위치
export function toggle({ label, checked, onChange }) {
  const b = h('button', { type: 'button', class: 'ui-switch', role: 'switch', 'aria-checked': String(!!checked), 'aria-label': label },
    h('span', { class: 'ui-switch-knob' }));
  b.addEventListener('click', () => { checked = !checked; b.setAttribute('aria-checked', String(checked)); onChange?.(checked); });
  return b;
}

// 화면 공통 틀: 제목줄(뒤로 버튼 선택) + 본문
export function page({ title, sub, backTo, backLabel = '뒤로', cls = '' }, ...children) {
  return h('div', { class: 'ui-page ' + cls },
    (title || backTo) ? h('div', { class: 'ui-page-head' },
      backTo ? h('button', { type: 'button', class: 'btn btn-quiet ui-back', onclick: backTo }, icon('back'), h('span', null, backLabel)) : null,
      h('div', { class: 'ui-page-titles' },
        title ? h('h1', { class: 'ui-page-title' }, title) : null,
        sub ? h('p', { class: 'ui-page-sub' }, sub) : null)) : null,
    ...children);
}

// 아바타(캐릭터 팀 createAvatar). 실패해도 화면은 계속.
export function avatar(el, opts) {
  try {
    const p = opts.profile || profile();
    const a = AvatarMod.createAvatar?.(el, { character: p?.character, equip: p?.equip || {}, adjust: p?.adjust || {}, ...opts, profile: undefined });
    return a || { setMood() {}, pulse() {}, update() {}, destroy() {} };
  } catch (e) {
    console.error('[ui] avatar', e);
    return { setMood() {}, pulse() {}, update() {}, destroy() {} };
  }
}

export function starPill(n, cls = '') {
  return h('span', { class: 'ui-stars ' + cls, title: '별' }, icon('star', 'ui-star-ico'), h('b', null, fmtNum(n)));
}
