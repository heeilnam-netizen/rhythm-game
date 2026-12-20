// [소유: 엔진 팀] 유튜브 곡별 박자 맞추기(이 기기에만 저장). + = 노트가 더 일찍 옴, - = 더 늦게 옴 (ms)
const LIMIT = 300;
const keyOf = (videoId) => 'sb5:ytadj:' + videoId;
const clean = (v) => Math.max(-LIMIT, Math.min(LIMIT, Math.round((Number(v) || 0) / 5) * 5)) || 0;
export function getYtAdjust(videoId) { try { return videoId ? clean(localStorage.getItem(keyOf(videoId))) : 0; } catch { return 0; } }
export function setYtAdjust(videoId, ms) { const v = clean(ms); try { if (videoId) localStorage.setItem(keyOf(videoId), String(v)); } catch {} return v; }

/** 친 노트들의 어긋남(ms, + = 늦게 침) → { median, n }. 30개 미만이면 null(믿기 어려움) */
export function hitTiming(deltas) {
  if (!Array.isArray(deltas) || deltas.length < 30) return null;
  const s = [...deltas].sort((a, b) => a - b); const m = s.length >> 1;
  return { median: Math.round(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2), n: s.length };
}
/** 계속 늦게 쳤으면 노트를 그만큼 늦추고, 일찍 쳤으면 당김 */
export function suggestAdjust(current, timing) { return clean(current - (timing?.median || 0)); }
