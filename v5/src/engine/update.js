// [소유: 엔진 팀] 새 버전 알림. 온라인 주소의 version.json 이 지금 화면보다 새것이면 위에 띄움.
// 브라우저가 예전 화면을 기억하고 있거나, PC 실행기 폴더의 index.html 이 예전 것일 때 알려 줌.
import { h } from '../core/dom.js';
import { PUBLIC_URL } from '../online/code.js';

const myBuild = () => document.querySelector('meta[name="kbrg-build"]')?.content || '';
let shown = false;

export async function checkUpdate() {
  if (shown || !PUBLIC_URL || !/^https?:$/.test(location.protocol)) return;
  const mine = myBuild(); if (!mine) return;
  let latest = '';
  try {
    const r = await fetch(PUBLIC_URL + 'version.json?t=' + Date.now(), { cache: 'no-store' });
    if (r.ok) latest = (await r.json())?.build || '';
  } catch { return; }
  if (!latest || !(latest > mine)) return;
  shown = true;
  const online = location.href.startsWith(PUBLIC_URL);
  const bar = h('div', { class: 'upd-bar', role: 'status' },
    h('span', null, online ? '새 버전이 나왔어요!' : '이 PC 파일은 예전 버전이에요.'),
    h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => { location.href = PUBLIC_URL + '?r=' + Date.now() + location.hash; } }, online ? '새로고침' : '최신 버전 열기'),
    h('button', { type: 'button', class: 'btn btn-sm btn-ghost', 'aria-label': '닫기', onclick: () => bar.remove() }, '✕'));
  document.body.append(bar);
}

export function installUpdateCheck() {
  setTimeout(() => checkUpdate(), 3000);
  setInterval(() => checkUpdate(), 20 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkUpdate(); });
}
