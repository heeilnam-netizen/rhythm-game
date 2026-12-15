// [소유: 엔진 팀] 소리 맞추기 계산(DOM 없음)
export function median(a) { const s = [...a].sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; }
/** 두드린 오차(ms) 목록 → {offsetMs, spreadMs, ok} */
export function summarizeTaps(deltasMs) {
  const m = median(deltasMs);
  const spread = median(deltasMs.map((d) => Math.abs(d - m)));
  return { offsetMs: Math.max(-300, Math.min(300, Math.round(m))), spreadMs: Math.round(spread), ok: deltasMs.length >= 8 && spread <= 45 };
}

