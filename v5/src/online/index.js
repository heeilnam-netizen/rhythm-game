// [소유: 온라인 팀] 온라인 대결 설치: 화면 등록 + #room=CODE 링크 + 새로고침 복귀
import { bus } from '../core/bus.js';
import { go, current } from '../core/router.js';
import { Profiles } from '../data/profiles.js';
import { registerOnlineScreens, nav } from './screens.js';
import { codeFromHash } from './code.js';
import * as N from './session.js';
export { renderOnlineAdvanced } from './screens.js';

const SETUP_SCREENS = new Set(['welcome', 'profiles', 'profile-edit']);
let pendingCode = null;
let resumeTried = false;

function clearHash() {
  try { history.replaceState(null, '', location.pathname + location.search); } catch {}
}
function tryRoute() {
  const cur = current()?.name;
  if (!cur) return;
  // 새로고침 복귀는 어느 첫 화면이든 먼저 (sessionStorage는 이 탭에만 남는다)
  if (!resumeTried) {
    resumeTried = true;
    if (N.savedSession() && N.resumeSaved()) { pendingCode = null; clearHash(); if (cur !== 'lobby') nav('lobby'); return; }
  }
  if (SETUP_SCREENS.has(cur)) return;
  if (pendingCode && Profiles.current?.()) {
    const code = pendingCode; pendingCode = null; clearHash();
    if (N.S.active) { if (N.S.code !== code) go('lobby'); return; }
    if (cur !== 'online') go('online', { code });
  }
}

export function installOnline() {
  registerOnlineScreens();
  pendingCode = codeFromHash();
  // 첫 화면이 그려진 뒤(그리고 아이디를 만든 뒤) 이동한다
  bus.on('screen:changed', () => setTimeout(tryRoute, 60));
  bus.on('profile:changed', () => setTimeout(tryRoute, 60));
  window.addEventListener('hashchange', () => { const c = codeFromHash(); if (c) { pendingCode = c; tryRoute(); } });
  if (new URLSearchParams(location.search).has('test')) window.__online = { N, S: N.S, Profiles, go, current };
}
