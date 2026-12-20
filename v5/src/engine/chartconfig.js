// [소유: 엔진 팀] 모든 사람이 같이 쓰는 채보 설정 (관리자가 정하면 yt-library.json 의 config 로 공유)
// diff: 보통·어려움 난이도를 항목별로 자세히. (예전 hardStyle 1·2·3 은 옛 기기 호환용으로만 남김)
import { storage } from '../core/storage.js';
import { PUBLIC_URL } from '../online/code.js';
import { cleanPrices, applyPrices } from '../char/catalog.js';

export const HARD_STYLES = {
  1: { name: '반박 허용', desc: '박과 박 사이(8분음표)에도 실제 소리가 있으면 노트. 리듬이 촘촘해져요.' },
  2: { name: '동시치기 많이', desc: '박에만 두고, 여러 건반을 함께 누르는 자리를 늘려요.' },
  3: { name: '둘 다', desc: '반박 + 동시치기. 가장 어려워요.' },
};
/** 동시치기 양 0~4 → 채보에서 쓰는 기준 세기(낮을수록 많이) */
export const CHORD_LEVELS = [
  { name: '없음', thr: 9 }, { name: '조금', thr: 1.15 }, { name: '보통', thr: 0.95 }, { name: '많이', thr: 0.8 }, { name: '아주 많이', thr: 0.65 },
];
/** 항목 설명(관리자 화면이 이 목록으로 만들어짐) */
export const DIFF_FIELDS = [
  { k: 'perBar', label: '한 마디 정박 노트', hint: '4박 중 몇 박까지 노트를 둘지 (최대 4)', min: 1, max: 4, step: 1, fmt: (v) => v + '개' },
  { k: 'halves', label: '한 마디 반박 노트', hint: '박과 박 사이(8분음표) 노트 수. 0이면 정박만', min: 0, max: 4, step: 1, fmt: (v) => v + '개' },
  { k: 'chordMax', label: '동시에 누르는 건반', hint: '한 번에 같이 누르는 최대 개수. 2개면 휴대폰을 들고 양손 엄지로 칠 수 있는 모양만 나와요', min: 1, max: 3, step: 1, fmt: (v) => v + '개' },
  { k: 'chordLv', label: '동시치기 양', hint: '같이 누르는 자리가 얼마나 자주 나올지', min: 0, max: 4, step: 1, fmt: (v) => CHORD_LEVELS[v].name },
  { k: 'hat', label: '작은 소리(하이햇)도 노트', hint: '켜면 찰찰거리는 소리에도 노트가 생겨 촘촘해져요', bool: true },
  { k: 'longP', label: '롱노트 비율', hint: '길게 부르는 음을 롱노트로 만들 확률', min: 0, max: 80, step: 10, fmt: (v) => v + '%' },
  { k: 'origPct', label: '기본 3곡 밀도', hint: '네온 드라이브 등 기본 곡의 노트 양 (100% = 이 단계 기본)', min: 50, max: 150, step: 10, fmt: (v) => v + '%' },
];
export const DIFF_PRESETS = {
  light: { name: '가볍게', v: { perBar: 4, halves: 0, chordMax: 2, chordLv: 1, hat: false, longP: 40, origPct: 70 } },      // 유튜브 곡 초당 약 2개
  medium: { name: '적당히', v: { perBar: 4, halves: 0, chordMax: 2, chordLv: 2, hat: true, longP: 40, origPct: 85 } },       // 약 2.5~3개
  harder: { name: '조금 어렵게', v: { perBar: 4, halves: 1, chordMax: 2, chordLv: 2, hat: true, longP: 40, origPct: 100 } },  // 약 3~3.5개
  hard: { name: '어렵게', v: { perBar: 4, halves: 2, chordMax: 3, chordLv: 3, hat: true, longP: 30, origPct: 110 } },         // 약 5~6개
  extreme: { name: '아주 어렵게', v: { perBar: 4, halves: 4, chordMax: 3, chordLv: 4, hat: true, longP: 20, origPct: 140 } },  // 약 8~9개
};
export const DEFAULT_DIFF = {
  normal: { ...DIFF_PRESETS.medium.v },
  hard: { ...DIFF_PRESETS.hard.v },
};

/** 값 정리(범위 밖·이상한 값 막기) */
export function cleanDiff(d, base) {
  const out = { ...base };
  if (d && typeof d === 'object') for (const f of DIFF_FIELDS) {
    if (!(f.k in d)) continue;
    if (f.bool) out[f.k] = !!d[f.k];
    else { const v = Number(d[f.k]); if (Number.isFinite(v)) out[f.k] = Math.min(f.max, Math.max(f.min, Math.round(v / f.step) * f.step)); }
  }
  return out;
}
export function cleanDiffAll(x) {
  return { normal: cleanDiff(x?.normal, DEFAULT_DIFF.normal), hard: cleanDiff(x?.hard, DEFAULT_DIFF.hard) };
}

// ───────── 곡별 통합 순위: 환산 점수 = 점수 × 난이도 × 건반 수 × 기기 가중치 (관리자가 정해 모두 공유)
export const RANK_WEIGHTS = [
  { k: 'easy', label: '쉬움', group: '난이도' }, { k: 'normal', label: '보통', group: '난이도' }, { k: 'hard', label: '어려움', group: '난이도' },
  { k: 'k5', label: '5건반', group: '건반 수' }, { k: 'k7', label: '7건반', group: '건반 수' },
  { k: 'pc', label: 'PC', group: '기기' }, { k: 'tablet', label: '태블릿', group: '기기' }, { k: 'phone', label: '휴대폰', group: '기기' },
  { k: 'unknown', label: '기기 모름', group: '기기', hint: '기기를 기록하기 전(2026-12-16 이전)의 점수' },
];
export const RANK_W_MIN = 0.5; export const RANK_W_MAX = 2; export const RANK_W_STEP = 0.05;
export const RANK_PRESETS = {
  mid: { name: '보통 차이', w: { easy: 0.8, normal: 1, hard: 1.25, k5: 1, k7: 1.1, pc: 1, tablet: 0.95, phone: 0.9, unknown: 1 } },
  big: { name: '큰 차이', w: { easy: 0.7, normal: 1, hard: 1.4, k5: 1, k7: 1.2, pc: 1, tablet: 0.9, phone: 0.8, unknown: 1 } },
  small: { name: '작은 차이', w: { easy: 0.9, normal: 1, hard: 1.1, k5: 1, k7: 1.05, pc: 1, tablet: 1, phone: 0.95, unknown: 1 } },
  none: { name: '가중치 없음', w: { easy: 1, normal: 1, hard: 1, k5: 1, k7: 1, pc: 1, tablet: 1, phone: 1, unknown: 1 } },
};
export const RANK_MODES = { best: '사람마다 최고 1개', all: '모든 기록' };
export const DEFAULT_RANK = { w: { ...RANK_PRESETS.mid.w }, mode: 'best' };
export function cleanRank(r) {
  const w = {};
  for (const f of RANK_WEIGHTS) {
    const v = Number(r?.w?.[f.k]);
    w[f.k] = Number.isFinite(v) ? Math.min(RANK_W_MAX, Math.max(RANK_W_MIN, Math.round(v / RANK_W_STEP) * RANK_W_STEP)) : DEFAULT_RANK.w[f.k];
    w[f.k] = +w[f.k].toFixed(2);
  }
  return { w, mode: r?.mode === 'all' ? 'all' : 'best' };
}

const KEY = 'chart-config';
let cfg = { hardStyle: 1, ...(storage.get(KEY, null) || {}) };
const valid = (n) => [1, 2, 3].includes(+n);
/** 곡별 통합 순위 설정(가중치·목록 방식) */
export function priceConfig() { return cleanPrices(cfg.prices); } // 상점 가격(기본과 다른 것만)
applyPrices(cfg.prices);
export function rankConfig() { return cleanRank(cfg.rank); }

export function chartStyle() { return valid(cfg.hardStyle) ? +cfg.hardStyle : 1; }
/** 보통·어려움 자세한 설정 (모두 공유) */
export function diffConfig() { return cleanDiffAll(cfg.diff); }
export function chartConfig() { return { hardStyle: chartStyle(), diff: diffConfig() }; }
/** 점수판 구분용 짧은 표시: 설정이 같으면 같은 글자 */
export function diffSig(d) {
  if (!d) return '';
  const s = DIFF_FIELDS.map((f) => (f.bool ? (d[f.k] ? 1 : 0) : d[f.k])).join('.');
  let x = 0; for (let i = 0; i < s.length; i++) x = (x * 31 + s.charCodeAt(i)) >>> 0;
  return x.toString(36).slice(0, 5);
}
/** 받아 온 config 적용(새것이면) */
export function applyChartConfig(c) {
  if (!c || !(valid(c.hardStyle) || c.diff)) return;
  if ((+c.updatedAt || 0) < (+cfg.updatedAt || 0)) return;
  cfg = { hardStyle: valid(c.hardStyle) ? +c.hardStyle : chartStyle(), ...(c.diff ? { diff: cleanDiffAll(c.diff) } : {}), ...(c.rank ? { rank: cleanRank(c.rank) } : {}), ...(c.prices ? { prices: cleanPrices(c.prices) } : {}), updatedAt: +c.updatedAt || 0 };
  applyPrices(cfg.prices);
  storage.set(KEY, cfg);
}
/** 이 기기에서 바로 바꾸기(관리자) */
export function setLocalChartConfig(c) {
  cfg = { hardStyle: valid(c.hardStyle) ? +c.hardStyle : chartStyle(), diff: c.diff ? cleanDiffAll(c.diff) : diffConfig(), rank: c.rank ? cleanRank(c.rank) : rankConfig(), prices: c.prices ? cleanPrices(c.prices) : priceConfig(), updatedAt: Date.now() };
  applyPrices(cfg.prices);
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
