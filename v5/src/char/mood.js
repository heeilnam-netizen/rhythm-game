// [소유: 캐릭터 팀] 감정 엔진: 판정 → 무대 위 캐릭터 기분.
// 요구사항 4.5 / P-15~P-19:
// - 한 번의 성공·실패로 표정이 바뀌지 않음: 시간창(τ=8초) 감쇠 평균 + 게이지를 섞은 점수
// - 단계마다 들어가는 문턱과 나오는 문턱이 다름(히스테리시스 0.08)
// - 후보 단계가 1.6초 넘게 유지돼야 바뀜(dwell), 바뀐 뒤 최소 3초 유지(minHold)
// - 연속 미스(8개 이상)·게이지 바닥은 빠르게 반영(그래도 dwell 0.9초)
// - tick()으로 쉬는 구간에도 평가(P-19). 큰 시간 간격(일시정지)은 타이머를 밀어서 재개 직후 바뀌지 않게(P-16)
// - snapshot()/restore() 로 일시정지·재개·재접속에도 상태 유지
export const MOODS = ['cry', 'worry', 'basic', 'happy', 'hype'];
export const MOOD_LABEL = { hype: '신나요!', happy: '즐거워요', basic: '노래하는 중', worry: '조금 걱정돼요', cry: '울먹여요' };
const ENTER = [0, 0.42, 0.6, 0.78, 0.9]; // 각 단계에 들어가는 점수(아래 → 위)
export const MOOD_CFG = { tau: 8000, hyst: 0.08, dwell: 1600, dwellFast: 900, minHold: 3000, minWeight: 5, gapMs: 1000, missStreakWorry: 8, missStreakCry: 16 };
const VAL = { perfect: 1, great: 0.85, good: 0.55, miss: 0, break: 0 };

export function createMoodEngine(cfg = {}) {
  const C = { ...MOOD_CFG, ...cfg };
  let s;
  function fresh() {
    return { acc: 0, w: 0, lastT: null, gauge: 0.6, streak: 0, combo: 0, mood: 'basic', since: 0, cand: 'basic', candSince: null, now: 0, lastTick: null, events: 0 };
  }
  s = fresh();

  // 이벤트 시간(ms). ev.t 가 있으면 곡 시간(초)으로 보고 ms로, 없으면 마지막 tick 시각
  function evTime(ev) { return typeof ev.t === 'number' && isFinite(ev.t) ? ev.t * 1000 : s.now; }

  function score() {
    if (s.w < 1e-6) return 0.66;
    const perf = s.acc / s.w;
    return 0.65 * perf + 0.35 * s.gauge;
  }
  function target() {
    const cur = MOODS.indexOf(s.mood);
    if (s.w < C.minWeight) return { m: s.mood, fast: false }; // 표본이 적으면 그대로
    const sc = score();
    // 히스테리시스: 현재보다 위로 가려면 ENTER[i] 이상, 아래로 가려면 ENTER[cur] - hyst 미만
    let lvl = cur;
    while (lvl < 4 && sc >= ENTER[lvl + 1]) lvl++;
    while (lvl > 0 && sc < ENTER[lvl] - (lvl <= cur ? C.hyst : 0)) lvl--;
    let fast = false;
    if (s.streak >= C.missStreakCry || s.gauge <= 0.08) { lvl = Math.min(lvl, 0); fast = true; }
    else if (s.streak >= C.missStreakWorry) { lvl = Math.min(lvl, 1); fast = true; }
    return { m: MOODS[lvl], fast };
  }
  function evaluate() {
    const { m, fast } = target();
    if (m === s.mood) { s.cand = m; s.candSince = null; return; }
    if (m !== s.cand || s.candSince == null) { s.cand = m; s.candSince = s.now; }
    const need = fast ? C.dwellFast : C.dwell;
    const held = s.now - s.since >= (fast ? C.dwellFast : C.minHold);
    if (s.now - s.candSince >= need && held) {
      // 한 번에 한 단계씩(울음→신남 같은 급변 없음). 빠른 하강만 바로
      const cur = MOODS.indexOf(s.mood), to = MOODS.indexOf(m);
      const next = fast ? to : cur + Math.sign(to - cur);
      s.mood = MOODS[next]; s.since = s.now; s.cand = s.mood; s.candSince = null;
    }
  }

  const api = {
    onJudge(ev) {
      if (!ev || !ev.judge) return;
      if (typeof ev.gauge === 'number' && isFinite(ev.gauge)) s.gauge = Math.max(0, Math.min(1, ev.gauge > 1 ? ev.gauge / 100 : ev.gauge));
      if (typeof ev.combo === 'number') s.combo = ev.combo;
      if (ev.judge === 'empty') return; // 빈 건반은 표정에 영향 없음(게이지는 엔진이 반영)
      const v = VAL[ev.judge]; if (v == null) return;
      const t = evTime(ev);
      if (s.lastT != null && t > s.lastT) { const k = Math.exp(-(t - s.lastT) / C.tau); s.acc *= k; s.w *= k; }
      if (s.lastT == null || t > s.lastT) s.lastT = t;
      s.acc += v; s.w += 1; s.events++;
      s.streak = v === 0 ? s.streak + 1 : 0;
    },
    tick(nowMs) {
      if (typeof nowMs === 'number' && isFinite(nowMs)) {
        if (s.lastTick != null) {
          const dt = nowMs - s.lastTick;
          if (dt > C.gapMs || dt < 0) { // 일시정지 등: 지나간 시간만큼 타이머를 밀어 둠
            const shift = dt < 0 ? 0 : dt - 16;
            s.since += shift; if (s.candSince != null) s.candSince += shift;
            s.now += 16;
          } else s.now += dt;
        }
        s.lastTick = nowMs;
      }
      evaluate();
      return s.mood;
    },
    get mood() { return s.mood; },
    get score() { return score(); },
    reset() { s = fresh(); },
    snapshot() { return JSON.parse(JSON.stringify(s)); },
    restore(snap) { if (snap && typeof snap === 'object' && MOODS.includes(snap.mood)) { s = { ...fresh(), ...snap, lastTick: null }; } },
  };
  return api;
}

// 결과 화면용: 최종 랭크·정확도 → 기분
export function moodForResult(r) {
  if (!r) return 'basic';
  if (!r.cleared) return (r.accuracy || 0) < 40 ? 'cry' : 'worry';
  if (r.rank === 'S') return 'hype';
  if (r.rank === 'A' || r.rank === 'B') return 'happy';
  return 'basic';
}
