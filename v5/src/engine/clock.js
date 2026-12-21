// [소유: 엔진 팀] SongClock: 재생 방식(합성/파일/유튜브)과 상관없이 "지금 귀에 들리는 곡 시각(초)"을 준다.
// 공통: sample() 로 원천 시계를 읽어 performance.now() → 곡 시각 직선 모델을 고치고(작은 오차는 천천히, 큰 점프는 바로),
//       now(perfMs) 로 아무 시점(키 이벤트 timeStamp 포함)의 곡 시각을 구한다. 모델은 앞으로만 간다(단조).

class LinearModel {
  constructor({ snap = 0.05, slew = 0.08 } = {}) { this.snapLimit = snap; this.slew = slew; this.rate = 1; this.base = 0; this.p0 = 0; this.valid = false; this.running = false; this.frozen = 0; this.lastOut = -Infinity; }
  at(p) {
    if (!this.valid) return null;
    if (!this.running) return this.frozen;
    return this.base + ((p - this.p0) / 1000) * this.rate;
  }
  observe(v, p) {
    if (!this.valid || !this.running) { this.base = v; this.p0 = p; this.valid = true; this.running = true; this.lastOut = -Infinity; return 'snap'; }
    const err = v - this.at(p);
    if (Math.abs(err) > this.snapLimit) { this.base = v; this.p0 = p; this.lastOut = -Infinity; return err < 0 ? 'jump-back' : 'jump'; }
    // 천천히 따라가기. 뒤로 가는 보정은 "이미 내보낸 값"보다 작아지지 않게
    let nb = this.base + err * this.slew;
    const out = nb + ((p - this.p0) / 1000) * this.rate;
    if (out < this.lastOut) nb += this.lastOut - out;
    this.base = nb;
    return 'ok';
  }
  freeze(p) { if (this.valid && this.running) { this.frozen = this.at(p); this.running = false; } }
  read(p) {
    const v = this.at(p); if (v == null) return null;
    if (!this.running) return v;
    if (this._lastP == null || p >= this._lastP) { const out = Math.max(v, this.lastOut); this.lastOut = out; this._lastP = p; return out; }
    return v; // 과거 시점(이벤트 timeStamp) 조회는 그대로
  }
}

/** 합성 음악: AudioContext. getOutputTimestamp 가 주는 "지금 출력 중인 contextTime"을 보간한다.
 *  Chromium 은 contextTime 에 출력 지연이 이미 들어 있어(실측: currentTime 보다 ≈outputLatency 만큼 늦음)
 *  outputLatency 를 또 빼면 두 번 빼게 된다. 그래서 "outputLatency − 실제로 관측된 지연"만 추가로 뺀다. */
export class SynthClock {
  constructor(ctx) { this.ctx = ctx; this.m = new LinearModel({ snap: 0.04, slew: 0.06 }); this.startCtx = 0; this.lag = null; this.extra = 0; this.from = 0; this.rate = 1; }
  /** from: 곡의 몇 초부터(연습), rate: 재생 속도(연습) */
  setStart(startCtx, from = 0, rate = 1) { this.startCtx = startCtx; this.from = from; this.rate = rate; }
  /** 출력(들리는) contextTime 을 perf 시각 p 에서 추정 */
  outputCtxAt(p) {
    const ctx = this.ctx;
    const ts = ctx.getOutputTimestamp ? ctx.getOutputTimestamp() : null;
    const pn = performance.now();
    let v;
    if (ts && ts.performanceTime > 0 && ts.contextTime > 0) {
      v = ts.contextTime + (pn - ts.performanceTime) / 1000;
      const lag = ctx.currentTime - v; // 관측된 지연
      this.lag = this.lag == null ? lag : this.lag * 0.95 + lag * 0.05;
      const ol = (ctx.outputLatency || 0);
      this.extra = Math.max(0, ol - Math.max(0, this.lag));
      v -= this.extra;
    } else {
      v = ctx.currentTime - (ctx.outputLatency || 0) - (ctx.baseLatency || 0);
    }
    return v + (p - pn) / 1000;
  }
  sample(p = performance.now()) {
    if (this.ctx.state !== 'running') { this.m.freeze(p); return; }
    this.m.observe(this.outputCtxAt(p), p);
  }
  now(p = performance.now()) { const v = this.m.read(p); return v == null ? -1e9 : this.from + (v - this.startCtx) * this.rate; }
  pause(p = performance.now()) { this.m.freeze(p); }
  get latencyMs() { return Math.round(((this.lag || 0) + this.extra) * 1000); }
}

/** 파일 재생: <audio>/<video>.currentTime 보간 */
export class MediaClock {
  constructor(el, { latency = 0 } = {}) { this.el = el; this.m = new LinearModel({ snap: 0.12, slew: 0.1 }); this.latency = latency; this.lastV = -1; this.events = []; }
  setRate(r) { this.m.rate = r || 1; }
  sample(p = performance.now()) {
    const el = this.el;
    if (el.paused || el.ended || el.readyState < 2 || el.seeking) { this.m.freeze(p); return; }
    const v = el.currentTime;
    if (v === this.lastV && this.m.running) return; // 값이 그대로면 보간만
    this.lastV = v;
    const r = this.m.observe(v - this.latency, p);
    if (r !== 'ok') this.events.push(r);
  }
  now(p = performance.now()) { const v = this.m.read(p); return v == null ? -1e9 : v; }
  pause(p = performance.now()) { this.m.freeze(p); }
}

/** 유튜브: 공식 YT.Player.getCurrentTime() 을 매 프레임 폴링. 값이 바뀐 순간만 표본으로 쓰고 단조 보정 */
export class YouTubeClock {
  constructor(player, { latency = 0 } = {}) { this.p = player; this.m = new LinearModel({ snap: 0.4, slew: 0.25 }); this.latency = latency; this.lastV = null; this.lastChangeP = 0; this.events = []; this.advancing = false; this.hist = []; }
  setRate(r) { this.m.rate = r || 1; }
  /** 유튜브 상태 1(재생 중)이고 시각이 실제로 흐를 때만 달린다 */
  sample(p = performance.now()) {
    let st; let v;
    try { st = this.p.getPlayerState(); v = this.p.getCurrentTime(); } catch { return; }
    if (typeof v !== 'number' || !Number.isFinite(v)) return;
    if (v !== this.lastV) {
      this.hist.push([p, v]); if (this.hist.length > 6) this.hist.shift();
      this.lastV = v; this.lastChangeP = p;
      if (st === 1) { const r = this.m.observe(v - this.latency, p); if (r !== 'ok') this.events.push(r); }
    }
    // 흐르는지: 최근 표본들이 벽시계와 비슷한 속도로 늘어남
    const h = this.hist; this.advancing = false;
    if (st === 1 && h.length >= 2) {
      const [pa, va] = h[0]; const [pb, vb] = h[h.length - 1];
      const rate = (vb - va) / Math.max(1e-6, (pb - pa) / 1000) / this.m.rate;
      this.advancing = vb > va && rate > 0.5 && rate < 2 && p - this.lastChangeP < 1500;
    }
    if (st !== 1) { this.m.freeze(p); this.hist = []; }
    else if (p - this.lastChangeP > 1500) this.m.freeze(p); // 멈춘 듯함(버퍼링 등)
  }
  now(p = performance.now()) { const v = this.m.read(p); return v == null ? -1e9 : v; }
  pause(p = performance.now()) { this.m.freeze(p); }
}

/** 곡 시작 전 준비 구간: 음수 시각을 벽시계로 센 뒤, 본 시계로 넘어감 */
export class LeadInClock {
  constructor(startP) { this.startP = startP; }
  now(p = performance.now()) { return (p - this.startP) / 1000; }
  sample() {}
  pause() {}
}

/** 곡이 끝난 뒤(영상 끝 등) 남은 노트의 판정창을 위해 벽시계로 이어서 흐르는 시계 */
export class TailClock {
  constructor(fromSong, fromP) { this.s = fromSong; this.p0 = fromP; }
  now(p = performance.now()) { return this.s + (p - this.p0) / 1000; }
  sample() {}
  pause() {}
}
