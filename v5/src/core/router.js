// [소유: UI 팀] 화면 전환·토스트·모달. 시그니처는 CONTRACT.md 대로 유지할 것.
// - go(name, params, {replace}) : canLeave → cleanup → mount. 동시에 여러 번 불려도 마지막 요청만 반영.
// - registerScreen 정의의 선택 필드(확장): shell:false (머리글·탭 없이 전체 화면), tab:'play'|'shop'|... (강조할 탭)
// - toast: 레이아웃을 밀지 않는 떠 있는 알림 1종. 같은 문구는 겹쳐 뜨지 않음.
// - modal: Esc·배경 클릭(dismissible)·포커스 가두기·본문 스크롤·쌓기 지원.
import { h } from './dom.js';
import { bus } from './bus.js';

const screens = new Map();
let cur = null;
let cleanup = null;
const stack = [];
let navToken = 0;
let navBusy = false;

export function registerScreen(name, def) { screens.set(name, def); }
export function hasScreen(name) { return screens.has(name); }
export function current() { return cur; }

export async function go(name, params = {}, { replace = false } = {}) {
  const def = screens.get(name);
  if (!def) { console.warn('[router] 등록되지 않은 화면:', name); toast('아직 준비 중이에요.', { kind: 'warn' }); return false; }
  const token = ++navToken;
  if (cur && cur.def.canLeave && !cur.leaving) {
    if (navBusy) return false; // 확인 창이 이미 떠 있음
    navBusy = true;
    let ok = true;
    try { ok = await cur.def.canLeave(); } catch (e) { console.error(e); ok = true; } finally { navBusy = false; }
    if (!ok || token !== navToken) return false;
  }
  if (cur) cur.leaving = true;
  closeAllModals();
  try { cleanup?.(); } catch (e) { console.error(e); }
  cleanup = null;
  if (cur && !replace) {
    stack.push({ name: cur.name, params: cur.params });
    if (stack.length > 30) stack.shift();
    pushBrowserState();
  }
  const root = document.getElementById('screenRoot');
  root.replaceChildren();
  const el = h('section', { class: 'screen screen-' + name, 'data-screen': name });
  root.append(el);
  cur = { name, params, def, el, leaving: false };
  setPlayMode(!!def.playMode);
  document.body.classList.toggle('shell-off', def.shell === false);
  document.body.dataset.screen = name;
  bus.emit('screen:changed', { name, params });
  try {
    const c = await def.mount(el, params || {});
    if (token === navToken && cur && cur.el === el) cleanup = typeof c === 'function' ? c : null;
    else if (typeof c === 'function') { try { c(); } catch (e) { console.error(e); } }
  } catch (e) {
    console.error('[router] 화면을 여는 중 오류', name, e);
    if (cur && cur.el === el) {
      el.replaceChildren(h('div', { class: 'ui-page ui-center' },
        h('div', { class: 'card ui-msg-card' },
          h('h2', null, '화면을 열지 못했어요'),
          h('p', { class: 'ui-dim' }, '잠시 뒤 다시 해 주세요.'),
          h('button', { class: 'btn btn-primary', onclick: () => go('home', {}, { replace: true }) }, '처음으로'))));
    }
  }
  if (token === navToken) { el.scrollTop = 0; }
  return true;
}

export async function back(fallback = 'home') {
  const prev = stack[stack.length - 1];
  const ok = await go(prev ? prev.name : fallback, prev ? prev.params : {}, { replace: true });
  if (ok && prev && stack[stack.length - 1] === prev) stack.pop();
  return ok;
}

// 휴대폰 '뒤로' 버튼: 열린 창이 있으면 닫고, 아니면 앱 안에서 이전 화면으로.
// 브라우저 기록에는 표시용 항목 1개만 둔다(앱 안에 돌아갈 곳이 있을 때만).
let sentinel = false;
function pushBrowserState() {
  if (sentinel) return;
  try { history.pushState({ sb5: 1 }, ''); sentinel = true; } catch {}
}
if (typeof window !== 'undefined') {
  window.addEventListener('popstate', async () => {
    sentinel = false;
    const top = modals[modals.length - 1];
    if (top) { if (top.dismissible) top.close(null); pushBrowserState(); return; }
    if (stack.length) { await back(); if (stack.length) pushBrowserState(); }
  });
}

// ── 플레이 모드: 머리글·탭을 숨기고 화면 전체 사용. 터치 기기에서는 가능하면 전체 화면.
let fsByUs = false;
export function setPlayMode(on) {
  on = !!on;
  document.body.classList.toggle('play-mode', on);
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const de = document.documentElement;
  if (on && coarse && !document.fullscreenElement && de.requestFullscreen) {
    try { const p = de.requestFullscreen({ navigationUI: 'hide' }); fsByUs = true; p?.catch?.(() => { fsByUs = false; }); } catch { fsByUs = false; }
  } else if (!on && fsByUs && document.fullscreenElement && document.exitFullscreen) {
    fsByUs = false;
    try { document.exitFullscreen()?.catch?.(() => {}); } catch {}
  }
}

// ── 토스트
const toastTimers = new Map();
export function toast(text, { kind = 'info', ms } = {}) {
  const root = document.getElementById('toastRoot');
  if (!root) return;
  const msg = String(text ?? '');
  const dur = ms ?? (kind === 'err' ? 4200 : 2600);
  const same = [...root.children].find((t) => t.dataset.msg === msg);
  if (same) { // 같은 알림은 하나만: 시간만 늘림
    clearTimeout(toastTimers.get(same));
    toastTimers.set(same, setTimeout(() => hideToast(same), dur));
    same.classList.remove('toast-bump'); void same.offsetWidth; same.classList.add('toast-bump');
    return;
  }
  const icon = { ok: '✓', warn: '!', err: '✕', info: '♪' }[kind] || '♪';
  const t = h('div', { class: 'toast toast-' + kind, role: kind === 'err' ? 'alert' : 'status', 'data-msg': msg, onclick: () => hideToast(t) },
    h('span', { class: 'toast-icon', 'aria-hidden': 'true' }, icon), h('span', { class: 'toast-text' }, msg));
  root.append(t);
  while (root.children.length > 3) hideToast(root.firstElementChild, true);
  toastTimers.set(t, setTimeout(() => hideToast(t), dur));
}
function hideToast(t, now) {
  if (!t || !t.isConnected) return;
  clearTimeout(toastTimers.get(t)); toastTimers.delete(t);
  if (now) { t.remove(); return; }
  t.classList.add('toast-out');
  setTimeout(() => t.remove(), 220);
}

// ── 모달
const modals = [];
let modalSeq = 0;
const FOCUSABLE = 'button:not([disabled]),[href],input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

function syncInert() {
  const app = document.getElementById('app');
  const on = modals.length > 0;
  if (app) { if (on) app.setAttribute('inert', ''); else app.removeAttribute('inert'); }
  document.body.classList.toggle('modal-open', on);
  modals.forEach((m, i) => { if (i < modals.length - 1) m.el.setAttribute('inert', ''); else m.el.removeAttribute('inert'); });
}

function onModalKey(e) {
  const top = modals[modals.length - 1];
  if (!top) return;
  if (e.key === 'Escape') {
    e.preventDefault(); e.stopPropagation();
    if (top.dismissible) top.close(null);
    return;
  }
  if (e.key === 'Tab') {
    const items = [...top.box.querySelectorAll(FOCUSABLE)].filter((x) => x.offsetParent !== null || x === document.activeElement);
    if (!items.length) { e.preventDefault(); top.box.focus(); return; }
    const first = items[0]; const last = items[items.length - 1];
    if (!top.box.contains(document.activeElement)) { e.preventDefault(); first.focus(); return; }
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  // 모달이 떠 있는 동안 뒤쪽(게임 등)으로 키가 새지 않게
  if (!top.box.contains(e.target)) e.stopPropagation();
}

export function modal({ title, body, actions = [{ label: '확인', kind: 'primary' }], dismissible = true, onClose, className, wide } = {}) {
  const root = document.getElementById('overlayRoot');
  const id = 'modal' + (++modalSeq);
  const prevFocus = document.activeElement;
  let closed = false;
  const rec = {};
  const close = (v) => {
    if (closed) return; closed = true;
    const i = modals.indexOf(rec); if (i >= 0) modals.splice(i, 1);
    backEl.classList.add('modal-out');
    setTimeout(() => backEl.remove(), 160);
    if (!modals.length) document.removeEventListener('keydown', onModalKey, true);
    syncInert();
    try { if (prevFocus && prevFocus.isConnected && typeof prevFocus.focus === 'function') prevFocus.focus({ preventScroll: true }); } catch {}
    try { onClose?.(v); } catch (e) { console.error(e); }
  };
  const bodyEl = body instanceof Node ? body : h('p', null, String(body ?? ''));
  const btns = (actions || []).map((a) => {
    const b = h('button', { type: 'button', class: 'btn btn-' + (a.kind || 'ghost') }, a.label);
    b.addEventListener('click', async () => {
      if (b.disabled) return;
      let r = a.value;
      if (a.onClick) {
        b.disabled = true;
        try { const x = await a.onClick(); if (x === false) return; if (x !== undefined) r = x; }
        catch (e) { console.error(e); return; }
        finally { b.disabled = false; }
      }
      close(r === undefined ? a.value : r);
    });
    return b;
  });
  const box = h('div', { class: 'modal' + (wide ? ' modal-wide' : '') + (className ? ' ' + className : ''), role: 'dialog', 'aria-modal': 'true', tabindex: '-1', 'aria-labelledby': title ? id + 't' : null },
    dismissible ? h('button', { type: 'button', class: 'modal-x', 'aria-label': '닫기', onclick: () => close(null) }, '✕') : null,
    title ? h('h2', { class: 'modal-title', id: id + 't' }, title) : null,
    h('div', { class: 'modal-body' }, bodyEl),
    btns.length ? h('div', { class: 'modal-actions' + (btns.length === 1 ? ' one' : '') }, btns) : null);
  const backEl = h('div', { class: 'modal-back' }, box);
  let downOnBack = false;
  backEl.addEventListener('pointerdown', (e) => { downOnBack = e.target === backEl; });
  backEl.addEventListener('click', (e) => { if (e.target === backEl && downOnBack && rec.dismissible) close(null); });
  Object.assign(rec, { el: backEl, box, close, dismissible });
  modals.push(rec);
  root.append(backEl);
  if (modals.length === 1) document.addEventListener('keydown', onModalKey, true);
  syncInert();
  const auto = box.querySelector('[autofocus]') || box.querySelector('.modal-actions .btn-primary') || box.querySelector('.modal-actions .btn') || box;
  requestAnimationFrame(() => { try { auto.focus({ preventScroll: true }); } catch {} });
  return { close, el: backEl };
}

export function closeAllModals() { [...modals].reverse().forEach((m) => m.close(null)); }

export function confirmDialog(text, { ok = '확인', cancel = '취소', title, danger = false } = {}) {
  return new Promise((res) => modal({
    title, body: text,
    actions: [{ label: cancel, kind: 'ghost', value: false }, { label: ok, kind: danger ? 'danger' : 'primary', value: true }],
    onClose: (v) => res(v === true),
  }));
}
