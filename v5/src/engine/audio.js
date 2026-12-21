// [소유: 엔진 팀] WebAudio: 오리지널 곡 합성(v4 음색 그대로), 타격음, 메트로놈. AudioContext 는 하나만 만들어 같이 쓴다.
let AC = null;
export function getAudioContext() {
  if (AC && AC.state !== 'closed') return AC;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  AC = new Ctx({ latencyHint: 'interactive' });
  return AC;
}
/** 사용자 동작 안에서 부르면 iOS 에서도 소리가 풀린다 */
export async function unlockAudio() {
  const ctx = getAudioContext();
  if (ctx.state === 'suspended') { try { await ctx.resume(); } catch {} }
  try { // 무음 한 번(iOS)
    const b = ctx.createBuffer(1, 1, ctx.sampleRate); const s = ctx.createBufferSource(); s.buffer = b; s.connect(ctx.destination); s.start();
  } catch {}
  return ctx.state === 'running';
}

let noiseBuf = null;
function noise(ctx) {
  if (noiseBuf && noiseBuf.sampleRate === ctx.sampleRate) return noiseBuf;
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
  const ch = noiseBuf.getChannelData(0); for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
  return noiseBuf;
}

/** 한 판의 소리 출력(곡 음악 + 효과음). destroy() 로 연결을 끊는다 */
export class SoundBus {
  constructor(ctx, { volume = 0.8, sfx = true } = {}) {
    this.ctx = ctx;
    this.comp = ctx.createDynamicsCompressor(); this.comp.threshold.value = -14; this.comp.ratio.value = 6; this.comp.connect(ctx.destination);
    this.master = ctx.createGain(); this.master.gain.value = Math.max(0, Math.min(1, volume)); this.master.connect(this.comp);
    this.music = ctx.createGain(); this.music.gain.value = 0.8; this.music.connect(this.master);
    this.sfxGain = ctx.createGain(); this.sfxGain.gain.value = sfx ? 0.7 : 0; this.sfxGain.connect(this.master);
    this.nodes = new Set();
  }
  setVolume(v) { this.master.gain.value = Math.max(0, Math.min(1, v)); }
  destroy() {
    for (const n of this.nodes) { try { n.stop(); } catch {} }
    this.nodes.clear();
    try { this.master.disconnect(); this.comp.disconnect(); } catch {}
  }
  _track(n, end) { this.nodes.add(n); n.onended = () => this.nodes.delete(n); n.start(Math.max(0, end[0])); n.stop(end[1]); }
  env(g, t, peak, dur) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }
  tone(t, freq, dur, peak, type = 'triangle', dest = this.music, cutoff = 0) {
    const ctx = this.ctx; const o = ctx.createOscillator(); const g = ctx.createGain();
    o.type = type; o.frequency.value = freq; let node = o;
    if (cutoff) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff; o.connect(f); node = f; }
    this.env(g, t, peak, dur); node.connect(g); g.connect(dest);
    this._track(o, [t, t + dur + 0.05]);
  }
  noise(t, dur, peak, type, freq, dest = this.music) {
    const ctx = this.ctx; const s = ctx.createBufferSource(); s.buffer = noise(ctx);
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = ctx.createGain(); this.env(g, t, peak, dur); s.connect(f); f.connect(g); g.connect(dest);
    this._track(s, [t, t + dur + 0.05]);
  }
  kick(t) {
    const ctx = this.ctx; const o = ctx.createOscillator(); const g = ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    this.env(g, t, 0.95, 0.24); o.connect(g); g.connect(this.music); this._track(o, [t, t + 0.26]);
  }
  event(ev, t) {
    switch (ev.kind) {
      case 'kick': this.kick(t); break;
      case 'snare': this.noise(t, 0.16, 0.5, 'bandpass', 1800); this.tone(t, 190, 0.09, 0.25, 'triangle'); break;
      case 'hat': this.noise(t, ev.open ? 0.28 : 0.06, ev.open ? 0.2 : 0.16, 'highpass', 7500); break;
      case 'bass': this.tone(t, ev.freq, ev.dur, 0.42, 'sawtooth', this.music, 650); break;
      case 'pad': for (const fr of ev.freqs) this.tone(t, fr, ev.dur, 0.055, 'sawtooth', this.music, 1400); break;
      case 'lead': this.tone(t, ev.freq, ev.dur || 0.28, ev.vol, 'square', this.music, 3200); break;
      default:
    }
  }
  /** 타격음: 반주 방식이라 멜로디를 또 울리지 않고 짧은 딸깍 소리만(G-22) */
  hit(strong) { const t = this.ctx.currentTime; this.tone(t, strong ? 1760 : 1320, 0.05, strong ? 0.16 : 0.11, 'sine', this.sfxGain); }
  empty() { const t = this.ctx.currentTime; this.tone(t, 220, 0.05, 0.035, 'square', this.sfxGain, 1200); }
  miss() { const t = this.ctx.currentTime; this.noise(t, 0.1, 0.06, 'lowpass', 500, this.sfxGain); }
  click(t, accent) { this.tone(t, accent ? 1500 : 1000, 0.06, accent ? 0.5 : 0.35, 'square', this.music, 4000); }
}

/** 합성 곡 예약 재생기: song 시각 t 의 이벤트를 ctx 시각 startCtx+t 에 예약 */
export class SynthPlayer {
  constructor(bus, events) { this.bus = bus; this.events = events; this.idx = 0; this.startCtx = 0; this.from = 0; this.rate = 1; }
  /** from: 곡의 몇 초부터, rate: 재생 속도(연습 모드) */
  start(startCtx, from = 0, rate = 1) {
    this.startCtx = startCtx; this.from = from; this.rate = rate || 1; this.idx = 0;
    while (this.idx < this.events.length && this.events[this.idx].t < from - 0.001) this.idx++;
  }
  pump(lookahead = 0.3) {
    const ctx = this.bus.ctx; if (ctx.state !== 'running') return;
    const until = this.from + (ctx.currentTime + lookahead - this.startCtx) * this.rate;
    const ev = this.events;
    while (this.idx < ev.length && ev[this.idx].t < until) {
      const e = ev[this.idx++]; const at = this.startCtx + (e.t - this.from) / this.rate;
      if (at < ctx.currentTime - 0.05) continue; // 이미 지난 것(일시정지 직후 등)은 건너뜀
      this.bus.event(e, Math.max(at, ctx.currentTime));
    }
  }
}
