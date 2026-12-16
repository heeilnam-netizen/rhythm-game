// [소유: 엔진 팀] 모든 사람이 같이 쓰는 채보 설정 (관리자가 고르면 yt-library.json 의 config 로 공유)
// hardStyle: 보통·어려움 난이도 방식(어려움은 이 위에 반박·동시치기를 더 넣음) 1=반박(8분) 허용, 2=동시치기 많이, 3=둘 다
import { storage } from '../core/storage.js';
import { PUBLIC_URL } from '../online/code.js';

export const HARD_STYLES = {
  1: { name: '반박 허용', desc: '박과 박 사이(8분음표)에도 실제 소리가 있으면 노트. 리듬이 촘촘해져요.' },
  2: { name: '동시치기 많이', desc: '박에만 두고, 여러 건반을 함께 누르는 자리를 늘려요.' },
  3: { name: '둘 다', desc: '반박 + 동시치기. 가장 어려워요.' },
};
const KEY = 'chart-config';
let cfg = { hardStyle: 1, ...(storage.get(KEY, null) || {}) };
const valid = (n) => [1, 2, 3].includes(+n);

export function chartStyle() { return valid(cfg.hardStyle) ? +cfg.hardStyle : 1; }
export function chartConfig() { return { hardStyle: chartStyle() }; }
/** 받아 온 config 적용(새것이면) */
export function applyChartConfig(c) {
  if (!c || !valid(c.hardStyle)) return;
  if ((+c.updatedAt || 0) < (+cfg.updatedAt || 0)) return;
  cfg = { hardStyle: +c.hardStyle, updatedAt: +c.updatedAt || 0 };
  storage.set(KEY, cfg);
}
/** 이 기기에서 바로 바꾸기(관리자) */
export function setLocalChartConfig(c) {
  cfg = { hardStyle: +c.hardStyle, updatedAt: Date.now() };
  storage.set(KEY, cfg);
  return { ...cfg };
}
/** 시작할 때: 온라인 주소의 yt-library.json(모두 공유) → 없으면 같은 폴더 것 */
export async function refreshChartConfig() {
  if (typeof location === 'undefined' || !/^https?:$/.test(location.protocol)) return chartConfig();
  const urls = [];
  if (PUBLIC_URL) urls.push(PUBLIC_URL.replace(/\/?$/, '/') + 'yt-library.json');
  urls.push('./yt-library.json');
  for (const u of urls) {
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 2500);
      const r = await fetch(u, { cache: 'no-cache', signal: ctl.signal }); clearTimeout(t);
      if (!r.ok) continue;
      const j = await r.json();
      if (j?.config) { applyChartConfig(j.config); return chartConfig(); }
    } catch {}
  }
  return chartConfig();
}
