// [소유: 엔진 팀] 판정·점수·게이지 규칙 (DOM 없음 — node 단위 테스트 가능)
//
// 규칙 요약 (tests/engine/REPORT.md 에도 같은 표가 있음)
// - 판정창(좌우 대칭): PERFECT ≤45ms, GREAT ≤90ms, GOOD ≤145ms. 늦게 145ms를 넘기면 MISS.
// - 판정 단위(unit) = 일반 노트 1 + 롱노트는 머리 1 + 끝 1. totalNotes = 단위 수.
// - 롱노트 끝: 끝 시각까지 누르고 있으면 PERFECT. 끝 145ms 안에서 일찍 떼면 떼는 시각으로 판정.
//   그보다 일찍 떼면 BREAK(콤보 끊김, 점수 0). 머리를 놓치면 끝도 MISS.
// - 빈 타격(EMPTY): 판정창 안에 노트가 없는데 누름. 게이지 −0.5%, 점수에서 단위 1개의 25% 만큼 감점.
// - 점수: 1,000,000 × (Σ가중치 − 0.25×빈타격) / 단위수. 가중치 PERFECT 1, GREAT 0.7, GOOD 0.4, MISS/BREAK 0. 최저 0.
// - 정확도(%): 100 × Σ가중치 / 판정된 단위수 (빈 타격은 정확도에 넣지 않고 점수·게이지에만 반영).
// - 게이지: 시작 50%. PERFECT +g, GREAT +0.8g, GOOD +0.4g (g = 180/단위수 %), MISS/BREAK −3%, EMPTY −0.5%. 0~100.
// - 클리어: 곡이 끝났을 때 게이지 70% 이상. 곡 중간에 강제 종료(실패)는 없음.
// - 랭크(점수 기준): S ≥ 950,000 · A ≥ 900,000 · B ≥ 800,000 · C ≥ 700,000 · D 그 밖 · F = 클리어 실패.

// 난이도별 판정 창(초). 쉬울수록 여유롭게. 어려움은 v4와 같은 ±45/90/145ms
export const WIN_BY_DIFF = {
  easy: { perfect: 0.075, great: 0.135, good: 0.195 },
  normal: { perfect: 0.058, great: 0.110, good: 0.165 },
  hard: { perfect: 0.045, great: 0.090, good: 0.145 },
};
export const WIN = WIN_BY_DIFF.hard;
export const WIN_MAX = WIN_BY_DIFF.easy;
export function winFor(difficulty) { return WIN_BY_DIFF[difficulty] || WIN_BY_DIFF.normal; }
export const WEIGHT = { perfect: 1, great: 0.7, good: 0.4, miss: 0, break: 0 };
export const RULES = {
  gaugeStart: 50, gaugeClear: 70, gaugeGainTotal: 180,
  gaugeMiss: -3, gaugeBreak: -3, gaugeEmpty: -0.5,
  emptyScoreUnit: 0.25,
  // 난이도별 생존 게이지(리듬게임 '하드 게이지' 방식): 100%에서 시작, 0%가 되면 바로 게임 오버.
  // 끝까지 살아남고 끝났을 때 clear% 이상이어야 클리어.
  // gain: 곡 전체를 모두 맞히면 얻는 양(노트 수로 나눔), k: 노트 1개 놓치면 '맞힌 노트 k개'만큼 깎임(최소 minMiss%)
  gaugeByDiff: {
    easy: { clear: 40, gain: 160, k: 3.5, minMiss: 1.5, empty: 0.3 },
    normal: { clear: 55, gain: 140, k: 5, minMiss: 2, empty: 0.5 },
    hard: { clear: 70, gain: 120, k: 6, minMiss: 2, empty: 1 },
  },
  rankScore: [['S', 950000], ['A', 900000], ['B', 800000], ['C', 700000]],
};

export function gradeFor(absSec, w = WIN) {
  if (absSec <= w.perfect) return 'perfect';
  if (absSec <= w.great) return 'great';
  if (absSec <= w.good) return 'good';
  return null;
}

export function rankFor(score, cleared) {
  if (!cleared) return 'F';
  for (const [r, min] of RULES.rankScore) if (score >= min) return r;
  return 'D';
}

/**
 * 판정기. notes: [{time, end?, lane}] (end > time 이면 롱노트). 시각 단위는 초(곡 시각).
 * 입력: press(lane, t), release(lane, t), advance(t) — t 는 곡 시각(오프셋 적용된 "들린" 시각).
 * 판정마다 onJudge({judge, deltaMs, lane, ...}) 호출.
 */
export class Judge {
  constructor(notes, { onJudge, difficulty, noFail } = {}) {
    this.win = winFor(difficulty || 'hard');
    this.noFail = !!noFail; // 연습 모드: 게이지가 0이 돼도 계속
    this.notes = notes.map((n, i) => ({ i, time: n.time, end: n.end && n.end > n.time ? n.end : 0, lane: n.lane,
      head: null, tail: null, holding: false }));
    this.notes.sort((a, b) => a.time - b.time || a.lane - b.lane);
    this.units = this.notes.reduce((s, n) => s + (n.end ? 2 : 1), 0);
    this.onJudge = onJudge || (() => {});
    this.counts = { perfect: 0, great: 0, good: 0, miss: 0, break: 0, empty: 0 };
    this.weightSum = 0; this.judgedUnits = 0;
    this.combo = 0; this.maxCombo = 0;
    const G = RULES.gaugeByDiff[difficulty] || RULES.gaugeByDiff.normal;
    this.gaugeClear = G.clear;
    this.gauge = 100; this.failed = false;
    this.gaugeUnit = G.gain / Math.max(1, this.units);
    this.missLoss = Math.max(G.minMiss, this.gaugeUnit * G.k);
    this.emptyLoss = G.empty;
    this.cursor = 0; // 이 앞의 노트는 머리·끝 모두 처리 완료
    this.lastT = -1e9;
  }
  get score() {
    if (!this.units) return 0;
    const raw = (this.weightSum - RULES.emptyScoreUnit * this.counts.empty) / this.units;
    return Math.max(0, Math.min(1000000, Math.round(raw * 1000000)));
  }
  get accuracy() { return this.judgedUnits ? (this.weightSum / this.judgedUnits) * 100 : 100; }
  get finalAccuracy() { return this.units ? (this.weightSum / this.units) * 100 : 0; }
  get done() { return this.judgedUnits >= this.units; }

  _apply(kind, deltaSec, lane, t, extra) {
    const g0 = this.gauge;
    if (kind === 'empty') {
      this.counts.empty++;
      this.gauge = clamp(this.gauge - this.emptyLoss);
    } else {
      this.counts[kind]++;
      this.judgedUnits++;
      this.weightSum += WEIGHT[kind];
      if (kind === 'miss' || kind === 'break') {
        this.combo = 0;
        this.gauge = clamp(this.gauge - this.missLoss);
      } else {
        this.combo++; if (this.combo > this.maxCombo) this.maxCombo = this.combo;
        this.gauge = clamp(this.gauge + this.gaugeUnit * (kind === 'perfect' ? 1 : kind === 'great' ? 0.8 : 0.4));
      }
    }
    if (this.failed) this.gauge = g0; // 게임 오버 뒤에는 게이지 고정
    if (this.gauge <= 0 && !this.failed && !this.noFail) this.failed = true;
    const ev = { failed: this.failed, judge: kind, deltaMs: deltaSec == null ? null : Math.round(deltaSec * 1000), lane, combo: this.combo,
      score: this.score, gauge: Math.round(this.gauge * 10) / 10, accuracy: Math.round(this.accuracy * 10) / 10, t, ...extra };
    this.onJudge(ev);
    return ev;
  }

  /** 레인을 새로 누름. 돌려줌: 판정 이벤트(또는 빈 타격 이벤트) */
  press(lane, t) {
    this.advance(t);
    let best = null; let bestAbs = Infinity;
    for (let k = this.cursor; k < this.notes.length; k++) {
      const n = this.notes[k];
      if (n.time - t > this.win.good) break;
      if (n.lane !== lane || n.head) continue;
      const a = Math.abs(t - n.time);
      if (a < bestAbs) { bestAbs = a; best = n; }
    }
    if (best && bestAbs <= this.win.good) {
      const kind = gradeFor(bestAbs, this.win);
      best.head = kind;
      if (best.end) best.holding = true;
      return this._apply(kind, t - best.time, lane, t, { part: best.end ? 'head' : 'note', note: best.i });
    }
    return this._apply('empty', null, lane, t, {});
  }

  /** 레인에서 손을 뗌(그 레인을 누르는 입력이 하나도 남지 않았을 때만 부를 것) */
  release(lane, t) {
    this.advance(t);
    for (let k = this.cursor; k < this.notes.length; k++) {
      const n = this.notes[k];
      if (n.time > t) break;
      if (n.lane !== lane || !n.holding || n.tail) continue;
      n.holding = false;
      const early = n.end - t; // >0 이면 일찍 뗌
      if (early > this.win.good) { n.tail = 'break'; this._apply('break', -early, lane, t, { part: 'tail', note: n.i }); }
      else { const kind = gradeFor(Math.max(0, early), this.win) || 'good'; n.tail = kind; this._apply(kind, -Math.max(0, early), lane, t, { part: 'tail', note: n.i }); }
    }
  }

  /** 시간이 흐름: 놓친 머리는 MISS, 끝까지 누른 롱노트는 끝 PERFECT */
  advance(t) {
    if (t < this.lastT) t = this.lastT; // 단조
    this.lastT = t;
    for (let k = this.cursor; k < this.notes.length; k++) {
      const n = this.notes[k];
      if (n.time > t + this.win.good) break;
      if (!n.head && t - n.time > this.win.good) {
        n.head = 'miss';
        this._apply('miss', null, n.lane, t, { part: n.end ? 'head' : 'note', note: n.i });
        if (n.end) { n.tail = 'miss'; this._apply('miss', null, n.lane, t, { part: 'tail', note: n.i }); }
      }
      if (n.end && n.holding && !n.tail && t >= n.end) {
        n.holding = false; n.tail = 'perfect';
        this._apply('perfect', 0, n.lane, t, { part: 'tail', note: n.i });
      }
    }
    while (this.cursor < this.notes.length) {
      const n = this.notes[this.cursor];
      if (n.head && (!n.end || n.tail)) this.cursor++; else break;
    }
  }

  /** 곡이 끝났음: 남은 노트를 모두 정리 */
  flush() {
    let last = this.lastT;
    for (const n of this.notes) last = Math.max(last, (n.end || n.time) + 1);
    this.advance(last);
  }

  isHolding(noteIdx) { return this.notes.find((n) => n.i === noteIdx)?.holding; }

  result() {
    const cleared = !this.failed && this.gauge >= this.gaugeClear;
    const score = this.score;
    return { score, maxCombo: this.maxCombo, accuracy: Math.round(this.finalAccuracy * 100) / 100,
      counts: { ...this.counts }, totalNotes: this.units, rank: rankFor(score, cleared), cleared,
      gauge: Math.round(this.gauge * 10) / 10, failed: this.failed, gaugeClear: this.gaugeClear };
  }
}
function clamp(g) { return Math.max(0, Math.min(100, g)); }
