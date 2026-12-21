// [소유: 엔진 팀] 플레이 화면 전체: 노트판·HUD·아바타 무대·일시정지·유튜브 플레이어·입력·판정 연결
import { h } from '../core/dom.js';
import { createAvatar } from '../char/avatar.js';
import { laneArt, LANE_THEMES } from '../char/lanes.js';
import { ITEM_BY_ID } from '../char/catalog.js';
import { createMoodEngine } from '../char/mood.js';
import { Judge, WIN_MAX as WIN } from './judge.js';
import { buildOriginalChart, getSongDef, ORIGINAL_SONGS } from './songs.js';
import { buildCustomChart, hashStr } from './chart.js';
import { getAudioContext, unlockAudio, SoundBus, SynthPlayer } from './audio.js';
import { SynthClock, MediaClock, YouTubeClock, LeadInClock, TailClock } from './clock.js';
import { envelopeForFile, cachedYouTubeAnalysis, canonicalEnv } from './analyze.js';
import { chartStyle, diffConfig, cleanDiff, DEFAULT_DIFF, diffSig } from './chartconfig.js';
import { createPlayer, youtubeErrorMessage } from './youtube.js';
import { getYtAdjust, setYtAdjust, hitTiming } from './ytadjust.js';

export const KEYMAP = {
  5: [['KeyD', 'D'], ['KeyF', 'F'], ['Space', 'SPACE'], ['KeyJ', 'J'], ['KeyK', 'K']],
  7: [['KeyS', 'S'], ['KeyD', 'D'], ['KeyF', 'F'], ['Space', 'SPACE'], ['KeyJ', 'J'], ['KeyK', 'K'], ['KeyL', 'L']],
};
const DEFAULTS = { keys: 7, speed: 2.0, audioOffsetMs: 0, visualOffsetMs: 0, volume: 0.8, sfx: true, effects: true, laneCover: 0 };
const JUDGE_LABEL = { perfect: 'PERFECT', great: 'GREAT', good: 'GOOD', miss: 'MISS', break: 'BREAK', empty: '' };
const COLORS = { white: ['#eef2ff', '#93c5fd'], blue: ['#38bdf8', '#bae6fd'], center: ['#f472b6', '#fbcfe8'] };

function laneKind(i, n) { if (i === Math.floor(n / 2)) return 'center'; if (n === 5) return i === 1 || i === 3 ? 'blue' : 'white'; return i % 2 === 1 ? 'blue' : 'white'; }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

/** 계약: startGame(root, opts) → {pause, resume, quit, getState, startAt} */
export function startGame(root, opts = {}) {
  let game = null; let restarts = 0;
  const make = () => {
    game = new Game(root, { ...opts, playId: restarts ? `${opts.playId || 'play'}-r${restarts}` : opts.playId }, {
      onRestart: () => { game.destroy(); restarts++; make(); },
    });
    try { opts.debugHook?.(game); } catch {}
    game.boot().catch((e) => { console.error(e); game.fail(e.message || '시작하지 못했어요.'); });
  };
  make();
  return {
    pause: () => game.pause(),
    resume: () => game.resume(),
    quit: () => game.destroy(),
    getState: () => game.state(),
    startAt: (epochMs, clockOffsetMs) => game.startAt(epochMs, clockOffsetMs),
  };
}

class Game {
  constructor(root, opts, hooks) {
    this.root = root; this.opts = opts; this.hooks = hooks;
    this.settings = { ...DEFAULTS, ...(opts.settings || {}) };
    this.keys = this.settings.keys === 5 ? 5 : 7;
    this.map = KEYMAP[this.keys];
    this.song = opts.song || { type: 'original', id: 'neon' };
    this.difficulty = ['easy', 'normal', 'hard'].includes(opts.difficulty) ? opts.difficulty : 'normal';
    // 보통·어려움 자세한 설정: 온라인 대결이면 방장이 보낸 것(song.diffCfg), 아니면 관리자 공유 설정
    { const sd = opts.song?.diffCfg; this.diffCfg = this.difficulty === 'easy' ? null : (sd && sd[this.difficulty] ? cleanDiff(sd[this.difficulty], DEFAULT_DIFF[this.difficulty]) : diffConfig()[this.difficulty]); }
    this.allowPause = opts.allowPause != null ? !!opts.allowPause : !opts.online; // 온라인 대결은 기본으로 멈춤 없음
    this.autoPause = opts.autoPause !== false;
    // 연습 모드 {from, to, rate}: 고른 구간만, 느리게. 게임 오버 없음, 기록·보상 없음
    { const pr = opts.practice; this.practice = pr && !opts.online ? { from: Math.max(0, +pr.from || 0), to: +pr.to > 0 ? +pr.to : Infinity, rate: [0.5, 0.75, 1].includes(+pr.rate) ? +pr.rate : 1 } : null; }
    this.pFrom = this.practice?.from || 0; this.pRate = this.practice?.rate || 1;
    this.phase = 'ready';
    this.finished = false; this.destroyed = false;
    this.sources = Array.from({ length: this.keys }, () => new Set());
    this.pointerLane = new Map();
    this.effects = []; this.particles = [];
    this.flash = new Array(this.keys).fill(0);
    this.listeners = [];
    this.timers = [];
    this.lastStateEmit = 0;
    this.mood = safe(() => createMoodEngine()) || { onJudge() {}, tick() {}, mood: 'basic', reset() {} };
    this.curMood = 'basic';
    this.playedFrom = null; this.endSong = 0;
    this.buildDom();
  }

  // ---------------- DOM ----------------
  buildDom() {
    const s = this.song;
    const title = s.type === 'original' ? (getSongDef(s.id)?.title || '') : (s.title || (s.type === 'youtube' ? '유튜브 영상' : '내 노래'));
    this.title = title;
    this.el = h('div', { class: 'en-play', 'data-type': s.type, tabindex: '-1' });
    this.stageEl = h('div', { class: 'en-stage' });
    this.ytSlot = h('div', { class: 'en-ytslot' });
    this.sideL = h('div', { class: 'en-side en-side-l' }, this.ytSlot, this.stageEl);
    this.canvas = h('canvas', { class: 'en-canvas', 'aria-hidden': 'true' });
    this.judgeEl = h('div', { class: 'en-judge', 'aria-live': 'off' });
    this.bgVideoBox = h('div', { class: 'en-bgvideo' });
    this.keysEl = h('div', { class: 'en-keys' }, this.map.map(([, label], i) => h('div', { class: 'en-key en-k-' + laneKind(i, this.keys), 'data-lane': i }, h('span', { class: 'en-key-label' }, label === 'SPACE' ? '␣' : label))));
    // 상점 건반 배경 테마(움직이지 않는 그림 한 장을 캔버스 뒤에 깔기만 함)
    const theme = ITEM_BY_ID[this.opts.avatar?.equip?.lane]?.theme; const art = laneArt(theme);
    this.lineRGB = (art && LANE_THEMES[theme]?.line) || '34,211,238';
    this.laneBg = art ? h('div', { class: 'en-lanebg', 'data-theme': theme, style: { backgroundImage: `url("${art}")` } }) : null;
    this.lanesBox = h('div', { class: 'en-lanes' }, this.laneBg, this.bgVideoBox, this.canvas, this.judgeEl);
    this.field = h('div', { class: 'en-field' }, this.lanesBox, this.keysEl);
    this.progressFill = h('div', { class: 'en-progress-fill' });
    this.center = h('div', { class: 'en-center' }, this.field, h('div', { class: 'en-progress' }, this.progressFill));
    // HUD
    this.scoreEl = h('div', { class: 'en-score' }, '0');
    this.comboEl = h('div', { class: 'en-combo' });
    this.accEl = h('div', { class: 'en-acc' }, '정확도 —');
    this.gaugeFill = h('div', { class: 'en-gauge-fill' });
    this.gaugeTxt = h('span', { class: 'en-gauge-txt' }, '100%');
    this.pauseBtn = h('button', { class: 'en-pausebtn', type: 'button', 'aria-label': this.allowPause ? '일시정지' : '나가기', title: this.allowPause ? '일시정지 (Esc)' : '나가기' }, this.allowPause ? 'Ⅱ' : '✕');
    this.sideSlotEl = h('div', { class: 'en-sideslot' });
    const diffName = { easy: '쉬움', normal: '보통', hard: '어려움' }[this.difficulty];
    this.hud = h('div', { class: 'en-hud' },
      h('div', { class: 'en-hud-head' }, h('div', { class: 'en-title' }, h('b', null, title), h('small', null, `${diffName} · ${this.keys}건반` + (this.practice ? ` · 연습${this.pRate < 1 ? ' ' + Math.round(this.pRate * 100) + '%' : ''}` : ''))), this.pauseBtn),
      h('div', { class: 'en-hud-score' }, h('small', null, '점수'), this.scoreEl),
      h('div', { class: 'en-hud-row' }, this.comboEl, this.accEl),
      this.gaugeBox = h('div', { class: 'en-gauge', title: '게이지가 0%가 되면 게임 오버, 끝났을 때 선 위면 클리어' }, this.gaugeFill, this.gaugeLine = h('i', { class: 'en-gauge-line' }), this.gaugeTxt),
      this.sideSlotEl);
    this.sideR = h('div', { class: 'en-side en-side-r' }, this.hud);
    this.ytBox = h('div', { class: 'en-yt', hidden: true });
    this.ov = h('div', { class: 'en-ov', hidden: true });
    this.el.append(this.sideL, this.center, this.sideR, this.ytBox, this.ov);
    this.root.replaceChildren(this.el);
    this.ctx2d = this.canvas.getContext('2d');

    this.on(this.pauseBtn, 'click', () => { this.pauseBtn.blur(); if (this.allowPause) this.pause(); else this.confirmQuit(); });
    this.bindInput();
    this.ro = new ResizeObserver(() => this.layout());
    this.ro.observe(this.root);
    this.layout();
    // 아바타
    if (this.opts.avatar) {
      try { this.avatar = createAvatar(this.stageEl, { ...this.opts.avatar, view: 'stage' }); } catch (e) { console.warn('avatar', e); }
    } else this.el.classList.add('en-noavatar');
    if (this.opts.sideSlot) { this.el.classList.add('en-has-slot'); try { this.opts.sideSlot(this.sideSlotEl); } catch (e) { console.error(e); } }

    this.raf = requestAnimationFrame(this.frame);
    this.logicTimer = setInterval(() => { if (document.hidden) this.tick(performance.now(), false); }, 50);
    this.stateTimer = setInterval(() => this.emitState(), 250);
  }

  on(target, type, fn, o) { target.addEventListener(type, fn, o); this.listeners.push([target, type, fn, o]); }

  layout() {
    const r = this.root.getBoundingClientRect();
    const w = Math.max(1, r.width); const hgt = Math.max(1, r.height);
    const land = w >= hgt * 1.05 && w >= 560;
    this.el.dataset.layout = land ? 'land' : 'port';
    this.el.classList.toggle('en-compact', hgt < 520);
    if (land) {
      const side = hgt < 520 ? 150 : 190;
      const laneMax = hgt < 520 ? 76 : 84;
      const fw = Math.floor(clamp(Math.min(w - side * 2, this.keys * laneMax), this.keys * 40, w));
      this.el.style.setProperty('--en-field-w', fw + 'px');
    } else this.el.style.removeProperty('--en-field-w');
    this.resizeCanvas();
    this.placeYt();
  }
  resizeCanvas() {
    const r = this.lanesBox.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, this.lite ? 1 : (matchMedia?.('(pointer: coarse)').matches ? 1.5 : 2));
    this.cw = Math.max(1, r.width); this.ch = Math.max(1, r.height); this.dpr = dpr;
    const W = Math.round(this.cw * dpr); const H = Math.round(this.ch * dpr);
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
    // 판정선 아래 판정 글씨 칸(노트를 가리지 않게)
    this.zone = clamp(this.ch * 0.11, 30, 58);
    this.judgeEl.style.height = this.zone + 'px';
    this.judgeEl.style.fontSize = Math.round(clamp(this.zone * 0.5, 15, 28)) + 'px';
  }
  placeYt() {
    if (!this.ytBox || this.ytBox.hidden) return;
    const big = this.ytBig;
    const er = this.el.getBoundingClientRect();
    let x; let y; let w; let hh;
    if (big) {
      const land = this.el.dataset.layout === 'land';
      const maxW = er.width * (land ? 0.62 : 0.94); const maxH = er.height * (land ? 0.62 : 0.42);
      w = Math.min(maxW, (maxH * 16) / 9); hh = (w * 9) / 16;
      if (hh < 200) { hh = Math.min(200, er.height * 0.6); w = Math.min(er.width * 0.94, Math.max(w, 200)); }
      x = (er.width - w) / 2; y = land ? Math.max(8, er.height * 0.06) : Math.max(8, er.height * 0.05);
    } else {
      const sr = this.ytSlot.getBoundingClientRect();
      x = sr.left - er.left; y = sr.top - er.top; w = sr.width; hh = sr.height;
    }
    Object.assign(this.ytBox.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: hh + 'px' });
    this.ytBox.classList.toggle('en-yt-big', !!big);
    this.ytBigRect = { x, y, w, h: hh };
    if (this.ovMode === 'yt') this.positionYtOverlay();
  }

  // ---------------- 시작 준비 ----------------
  async boot() {
    const s = this.song;
    this.showOverlay('loading', { text: '준비하고 있어요…' });
    if (s.type === 'original') {
      if (!getSongDef(s.id)) throw new Error('곡을 찾을 수 없어요.');
      this.chart = buildOriginalChart(s.id, this.difficulty, this.keys, { origPct: this.diffCfg?.origPct });
      this.lengthSec = this.chart.lengthSec;
      this.endSong = Math.max(this.chart.lengthSec + 0.2, this.chart.lastNoteEnd + WIN.good + 0.3);
    } else if (s.type === 'file') {
      let env = null;
      try { env = canonicalEnv(await envelopeForFile(s.file)); } catch (e) { console.warn('envelope', e); }
      if (this.destroyed) return;
      const lengthSec = s.lengthSec || 0;
      this.chart = buildCustomChart({ bpm: s.bpm, firstBeat: s.firstBeat || 0, lengthSec: lengthSec || 180, difficulty: this.difficulty, keys: this.keys, hardStyle: s.hardStyle || chartStyle(), diffCfg: this.diffCfg, env, seed: hashStr(s.key || s.title || 'file') });
      this.lengthSec = lengthSec;
    } else if (s.type === 'youtube') {
      const ytEnv = canonicalEnv(s.env || cachedYouTubeAnalysis(s.videoId)?.env || null);
      this.chart = buildCustomChart({ bpm: s.bpm, firstBeat: s.firstBeat || 0, lengthSec: s.lengthSec || 180, difficulty: this.difficulty, keys: this.keys, hardStyle: s.hardStyle || chartStyle(), diffCfg: this.diffCfg, env: ytEnv, seed: hashStr(s.videoId || 'yt') });
      this.lengthSec = s.lengthSec || 0;
    } else throw new Error('알 수 없는 곡 종류예요.');
    this.makeJudge();
    this.renderCursor = 0;
    this.updateHud(true);
    if (s.type === 'original') return this.prepareSynth();
    if (s.type === 'file') return this.prepareFile();
    return this.prepareYouTube();
  }

  /** 판정기를 만듦. 연습이면 고른 구간의 노트만 남기고 구간 끝에서 마침 */
  makeJudge() {
    const pr = this.practice;
    if (pr) {
      const notes = this.chart.notes.filter((n) => n.time >= pr.from - 0.001 && n.time < pr.to);
      const lastNoteEnd = notes.reduce((m, n) => Math.max(m, n.end || n.time), pr.from);
      this.chart = { ...this.chart, notes, lastNoteEnd };
      if (Number.isFinite(pr.to)) this.endSong = Math.max(pr.to, lastNoteEnd) + WIN.good + 0.3;
    }
    this.judge = new Judge(this.chart.notes, { difficulty: this.difficulty, noFail: !!pr, onJudge: (ev) => this.onJudge(ev) });
  }

  // 오리지널(합성)
  async prepareSynth() {
    const ctx = getAudioContext();
    this.audioCtx = ctx;
    if (ctx.state !== 'running') { try { await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 400))]); } catch {} }
    this.bus = new SoundBus(ctx, this.settings);
    this.clock = new SynthClock(ctx);
    this.player = new SynthPlayer(this.bus, this.chart.events);
    this.holdStart = !!this.opts.holdStart;
    if (this.opts.startAtEpochMs) return this.startAt(this.opts.startAtEpochMs, this.opts.clockOffsetMs);
    if (this.holdStart) { this.showOverlay('wait', { text: '곧 시작해요' }); return; }
    if (ctx.state !== 'running') return this.askTapToStart(() => this.startSynthAt(performance.now() + 3000));
    this.startSynthAt(performance.now() + 3000); // 3·2·1 뒤 시작
  }
  askTapToStart(fn) {
    this.setPhase('ready');
    this.showOverlay('tap', { text: '화면을 눌러 시작해요', button: '시작', onClick: async () => { await unlockAudio(); fn(); } });
  }
  /** perf 시각 P 에 곡 0초가 "들리게" 시작 */
  startSynthAt(P) {
    if (this.destroyed) return;
    const ctx = this.audioCtx;
    if (ctx.state !== 'running') return this.askTapToStart(() => this.startSynthAt(Math.max(P, performance.now() + 3000)));
    this.clock.sample();
    const startCtx = this.clock.outputCtxAt(P);
    this.clock.setStart(startCtx, this.pFrom, this.pRate);
    // 스케줄 기준(currentTime 영역)은 출력 시각과 같은 축이라 startCtx 그대로
    this.player.start(startCtx, this.pFrom, this.pRate);
    this.startP = P;
    this.setPhase('countdown');
    this.showOverlay('count', {});
    this.focusGame();
  }
  startAt(epochMs, clockOffsetMs = 0) {
    if (!epochMs || this.song.type !== 'original' || !this.clock || this.phase === 'playing') return false;
    const localEpoch = epochMs + (clockOffsetMs || 0); // 내 시계 = 기준 시계 + clockOffsetMs
    const P = performance.now() + (localEpoch - Date.now());
    if (P < performance.now() + 300) { this.startSynthAt(performance.now() + 300); return true; }
    this.startSynthAt(P);
    return true;
  }

  // 파일
  async prepareFile() {
    const s = this.song;
    this.url = URL.createObjectURL(s.file);
    const el = document.createElement(s.isVideo ? 'video' : 'audio');
    el.src = this.url; el.preload = 'auto'; el.playsInline = true; el.setAttribute('playsinline', ''); el.controls = false;
    el.volume = clamp(this.settings.volume, 0, 1);
    if (s.isVideo) { el.muted = false; this.bgVideoBox.append(el); this.el.classList.add('en-has-video'); }
    this.media = el;
    await new Promise((res, rej) => {
      if (el.readyState >= 2) return res();
      const t = setTimeout(() => rej(new Error('파일을 재생할 준비가 되지 않았어요. 다른 파일로 해 주세요.')), 15000);
      el.addEventListener('canplay', () => { clearTimeout(t); res(); }, { once: true });
      el.addEventListener('error', () => { clearTimeout(t); rej(new Error('이 파일은 재생할 수 없어요. 다른 파일로 해 주세요.')); }, { once: true });
    });
    if (this.destroyed) return;
    if (!this.lengthSec && Number.isFinite(el.duration)) {
      this.lengthSec = el.duration;
      this.chart = buildCustomChart({ bpm: s.bpm, firstBeat: s.firstBeat || 0, lengthSec: el.duration, difficulty: this.difficulty, keys: this.keys, hardStyle: s.hardStyle || chartStyle(), diffCfg: this.diffCfg, env: canonicalEnv(await envelopeForFile(s.file).catch(() => null)), seed: hashStr(s.key || s.title || 'file') });
      this.makeJudge();
    }
    this.on(el, 'ended', () => this.mediaEnded());
    this.on(el, 'pause', () => { if (this.phase === 'playing' && !el.ended && !this.internalPause) this.pause(); });
    try { const ctx = getAudioContext(); this.audioCtx = ctx; this.bus = new SoundBus(ctx, this.settings); ctx.resume().catch(() => {}); } catch {}
    this.mediaClock = new MediaClock(el, { latency: this.outputLatency() });
    if (this.pRate !== 1) { try { el.playbackRate = this.pRate; } catch {} this.mediaClock.setRate(this.pRate); }
    this.startFileLeadIn();
  }
  outputLatency() { try { const c = getAudioContext(); return (c.outputLatency || 0); } catch { return 0; } }
  startFileLeadIn() {
    const P = performance.now() + 3000; // 3·2·1 뒤 재생
    const from = this.pFrom; const rate = this.pRate;
    if (this.practice && this.media) { try { this.media.currentTime = from; } catch {} }
    this.clock = { now: (p = performance.now()) => from + Math.min(0, (p - P) / 1000) * rate, sample() {}, pause() {} };
    this.setPhase('countdown'); this.showOverlay('count', {});
    this.startP = P;
    this.leadTimer = setTimeout(() => this.playMedia(), 3000);
    this.focusGame();
  }
  async playMedia() {
    const el = this.media; if (!el || this.destroyed) return;
    try {
      this.internalPause = false;
      await el.play();
    } catch (e) {
      this.setPhase('waiting-media');
      this.showOverlay('tap', { text: '눌러서 시작해요', button: '시작', onClick: () => this.playMedia() });
      return;
    }
    this.clock = this.mediaClock;
    if (this.phase !== 'paused') { this.setPhase('playing'); this.hideOverlay(); }
    this.focusGame();
  }
  mediaEnded() {
    if (this.finished) return;
    const t = this.songTime();
    this.clock = new TailClock(t + this.offsetSec(), performance.now()); // 남은 판정창을 위해 이어서 흐름
    this.endSong = Math.max(t + 0.05, this.chart.lastNoteEnd + WIN.good + 0.2);
  }

  // 유튜브
  async prepareYouTube() {
    const s = this.song;
    this.ytBox.hidden = false; this.ytBig = true;
    const host = h('div', { class: 'en-yt-host' }); this.ytBox.append(host);
    this.el.classList.add('en-has-yt');
    this.layout();
    this.setPhase('waiting-media');
    this.showOverlay('yt', { text: '유튜브를 불러오고 있어요…' });
    try { const ctx = getAudioContext(); this.audioCtx = ctx; this.bus = new SoundBus(ctx, this.settings); } catch {}
    let player;
    try {
      player = await createPlayer(host, s.videoId, {
        events: {
          onStateChange: (e) => this.onYtState(e.data),
          onError: (e) => this.onYtError(e.data),
        },
      });
    } catch (e) {
      if (this.destroyed) return;
      this.ytError = true;
      this.showOverlay('yt', { text: e.message || youtubeErrorMessage(e.code), error: true });
      return;
    }
    if (this.destroyed) { try { player.destroy(); } catch {} return; }
    this.yt = player;
    try { player.setVolume(Math.round(clamp(this.settings.volume, 0, 1) * 100)); } catch {}
    if (this.pRate !== 1) { try { player.setPlaybackRate(this.pRate); } catch {} }
    this.ytClock = new YouTubeClock(player, { latency: 0 }); // 유튜브 currentTime 은 이미 들리는 시각(우리 AudioContext 지연과 무관). 빼면 노트가 늦게 보임
    this.ytClock.setRate(this.pRate);
    this.clock = { now: () => -5, sample() {}, pause() {} };
    this.showOverlay('yt', { text: '시작을 누르면 영상이 재생돼요. 박자가 어긋나 보이면 플레이 중 [ ] 키로 맞출 수 있어요.', button: '시작', onClick: () => this.ytStart() });
  }
  ytStart() {
    if (!this.yt) return;
    this.ytStartAsked = performance.now();
    unlockAudio().catch(() => {});
    try { if ((this.yt.getCurrentTime?.() || 0) > 1) this.yt.seekTo(0, true); this.yt.playVideo(); } catch {}
    this.showOverlay('yt', { text: '영상을 재생하고 있어요…' });
    clearTimeout(this.ytBlockTimer);
    this.ytBlockTimer = setTimeout(() => {
      if (this.phase === 'waiting-media' && !this.ytPlaying()) this.showOverlay('yt', { text: '자동 재생이 막혔어요. 영상 가운데의 ▶ 버튼을 직접 눌러 주세요.', hint: true });
    }, 2500);
  }
  /** 영상을 멈춘 채 3·2·1 을 센 뒤 재생. at=0 이면 처음부터(시작), null 이면 멈춘 자리에서 이어서 */
  ytCountdown(at) {
    this.ytCounted = true;
    this.internalPause = true;
    try { this.yt.pauseVideo(); if (at != null) this.yt.seekTo(at, true); } catch {}
    const P0 = performance.now() + 3000;
    this.countEndP = P0;
    const rate = this.pRate;
    if (at != null) this.clock = { now: (p = performance.now()) => at + Math.min(0, (p - P0) / 1000) * rate, sample() {}, pause() {} };
    this.ytBig = false; this.placeYt();
    this.setPhase('countdown'); this.showOverlay('count', {});
    this.focusGame();
    clearTimeout(this.ytCountTimer);
    this.ytCountTimer = setTimeout(() => {
      if (this.destroyed || this.phase !== 'countdown') return;
      this.internalPause = false;
      this.ytStartAsked = performance.now();
      this.setPhase('waiting-media');
      try { this.yt.playVideo(); } catch {}
      clearTimeout(this.ytBlockTimer);
      this.ytBlockTimer = setTimeout(() => { if (this.phase === 'waiting-media' && !this.ytPlaying()) { this.ytBig = true; this.placeYt(); this.showOverlay('yt', { text: '영상의 ▶ 버튼을 눌러 주세요.', hint: true }); } }, 2500);
    }, 3000);
  }
  /** 유튜브는 재생 뒤 박자를 맞추는 데 1초쯤 걸려서, 연습은 구간보다 1.5초 앞에서 틂(그 사이 노트 없음) */
  ytFrom() { return this.practice ? Math.max(0, this.pFrom - 1.5) : 0; }
  ytPlaying() { try { return this.yt.getPlayerState() === 1; } catch { return false; } }
  onYtState(st) {
    if (this.destroyed || this.finished) return;
    if (st === 0) { // 끝
      if (this.phase === 'playing' || this.phase === 'paused') this.ytEnded();
      return;
    }
    if (st === 2 && this.phase === 'playing' && !this.internalPause) this.pause({ fromPlayer: true });
  }
  onYtError(code) {
    if (this.destroyed) return;
    this.ytError = true;
    if (this.phase === 'playing') { this.ytEnded(); return; }
    this.ytBig = true; this.placeYt();
    this.showOverlay('yt', { text: youtubeErrorMessage(code), error: true });
  }
  /** 매 프레임: 유튜브 상태 확인(광고·대기·동기화) */
  pollYt(P) {
    const yc = this.ytClock; if (!yc) return;
    yc.sample(P);
    let st = -1; let vid = ''; let dur = 0;
    try { st = this.yt.getPlayerState(); vid = this.yt.getVideoData?.()?.video_id || ''; dur = this.yt.getDuration?.() || 0; } catch {}
    const isAd = !!vid && vid !== this.song.videoId;
    // 연습 속도: 유튜브가 실제로 재생하는 속도를 따름(영상에 따라 속도 바꾸기가 안 될 수 있음)
    if (this.practice && !isAd && st === 1) { let r = 1; try { r = +this.yt.getPlaybackRate?.() || 1; } catch {} if (r !== yc.m.rate) yc.setRate(r); }
    if (this.phase === 'waiting-media') {
      if (st === 1 && yc.advancing && !isAd) {
        clearTimeout(this.ytBlockTimer);
        if (!this.ytCounted) { this.ytCountdown(this.ytFrom()); return; } // 광고가 끝났거나 바로 재생돼도: 영상을 멈추고 3·2·1 뒤 시작
        // 본 영상이 흐르기 시작 → 동기화
        this.clock = yc; yc.events.length = 0;
        this.ytBig = false; this.placeYt();
        this.setPhase('playing'); this.hideOverlay();
        this.focusGame();
      } else if (st === 1 && (isAd || (!yc.advancing && P - (this.ytStartAsked || 0) > 1500)) && this.ytStartAsked) {
        if (isAd || P - (yc.lastChangeP || P) > 900) this.showOverlay('yt', { text: '광고가 끝나면 자동으로 시작해요. 광고는 영상에서 직접 넘길 수 있어요.', hint: true });
      }
    } else if (this.phase === 'playing') {
      if (dur && !this.lengthSec) this.lengthSec = dur;
      if (dur > 0 && yc.lastV >= dur - 0.05) this.ytEnded();
      const ev = yc.events.splice(0);
      if (ev.includes('jump-back')) this.onSeekBack();
      this.el.classList.toggle('en-buffering', st === 3);
    }
  }
  onSeekBack() { /* 이미 판정한 노트는 다시 세지 않는다(Judge 가 단조라 그대로 둠) */ this.judge.lastT = Math.min(this.judge.lastT, this.songTime()); }
  ytEnded() {
    if (this.finished || this.tailing) return;
    this.tailing = true;
    const t = this.songTime();
    this.clock = new TailClock(t + this.offsetSec(), performance.now());
    this.endSong = Math.max(t + 0.05, Math.min(this.chart.lastNoteEnd + WIN.good + 0.2, t + 2));
  }

  // ---------------- 시간 ----------------
  offsetSec() { return (this.settings.audioOffsetMs || 0) / 1000; }
  /** 들린 곡 시각(오프셋 적용). p 는 performance.now() 기준 ms(이벤트 timeStamp) */
  songTime(p = performance.now()) { return this.clock ? this.clock.now(p) - this.offsetSec() + this.ytAdjSec() : -10; }
  ytAdjId() { return this.song?.type === 'youtube' && this.song.videoId ? this.song.videoId : null; }
  ytAdjSec() {
    if (this._ytAdj == null) this._ytAdj = getYtAdjust(this.ytAdjId());
    return this._ytAdj / 1000;
  }
  /** 플레이 중 [ ] 키: 이 영상만 노트 박자를 10ms씩 당기기/미루기(+ = 노트가 더 일찍 옴) */
  nudgeYt(d) {
    const id = this.ytAdjId(); if (!id) return;
    this._ytAdj = setYtAdjust(id, this.ytAdjSec() * 1000 + d);
    this.hitDeltas = []; // 바꾸기 전 타격은 결과 화면의 박자 계산에서 뺌
    const el = this.judgeEl; if (el) {
      el.className = 'en-judge en-j-great';
      el.replaceChildren(h('small', null, `박자 ${this._ytAdj > 0 ? '+' : ''}${this._ytAdj}ms ${this._ytAdj > 0 ? '노트 당김' : this._ytAdj < 0 ? '노트 미룸' : ''}`));
      clearTimeout(this.judgeHide); this.judgeHide = setTimeout(() => { el.className = 'en-judge en-j-fade'; }, 1200);
    }
  }
  eventTime(e) {
    const P = performance.now(); let ts = e && e.timeStamp;
    if (!(ts > 0) || ts > P + 5 || P - ts > 1000) ts = P; // timeStamp 가 이상하면 지금 시각
    return this.songTime(ts);
  }

  // ---------------- 입력 ----------------
  bindInput() {
    const isTyping = (t) => t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable || t.tagName === 'SELECT');
    this.on(window, 'keydown', (e) => {
      if (this.destroyed || isTyping(e.target)) return;
      if (document.getElementById('overlayRoot')?.childElementCount) return; // 다른 창이 떠 있으면 양보
      if (e.code === 'Escape' || e.code === 'KeyP') {
        e.preventDefault(); if (e.repeat) return;
        if (!this.allowPause) { this.confirmQuit(); return; }
        if (this.phase === 'paused') this.resume(); else this.pause();
        return;
      }
      if ((e.code === 'BracketLeft' || e.code === 'BracketRight') && this.ytAdjId()) {
        e.preventDefault(); this.nudgeYt(e.code === 'BracketRight' ? 10 : -10); return;
      }
      const lane = this.map.findIndex(([c]) => c === e.code);
      if (lane < 0) return;
      e.preventDefault(); e.stopPropagation();
      if (e.repeat) return;
      if (this.ovMode === 'pause' || this.ovMode === 'tap') return;
      this.pressSource(lane, 'k:' + e.code, e);
    }, true);
    this.on(window, 'keyup', (e) => {
      const lane = this.map.findIndex(([c]) => c === e.code);
      if (lane < 0) return;
      e.preventDefault();
      this.releaseSource(lane, 'k:' + e.code, e);
    }, true);
    this.on(window, 'blur', () => this.releaseAll());
    this.on(document, 'visibilitychange', () => {
      if (document.hidden) { this.releaseAll(); if (this.autoPause && this.allowPause) this.pause(); }
    });
    const laneAt = (e) => {
      const r = this.field.getBoundingClientRect();
      return clamp(Math.floor(((e.clientX - r.left) / r.width) * this.keys), 0, this.keys - 1);
    };
    this.on(this.field, 'pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      try { this.field.setPointerCapture(e.pointerId); } catch {}
      const lane = laneAt(e); this.pointerLane.set(e.pointerId, lane);
      this.pressSource(lane, 'p:' + e.pointerId, e);
    });
    this.on(this.field, 'pointermove', (e) => {
      if (!this.pointerLane.has(e.pointerId)) return;
      const lane = laneAt(e); const old = this.pointerLane.get(e.pointerId);
      if (lane === old) return;
      // 슬라이드: 떠난 레인은 떼고, 새로 들어간 레인 하나만 판정(건너뛴 레인은 판정 안 함)
      this.pointerLane.set(e.pointerId, lane);
      this.releaseSource(old, 'p:' + e.pointerId, e);
      this.pressSource(lane, 'p:' + e.pointerId, e);
    });
    const end = (e) => {
      if (!this.pointerLane.has(e.pointerId)) return;
      const lane = this.pointerLane.get(e.pointerId); this.pointerLane.delete(e.pointerId);
      this.releaseSource(lane, 'p:' + e.pointerId, e);
    };
    this.on(this.field, 'pointerup', end); this.on(this.field, 'pointercancel', end); this.on(this.field, 'lostpointercapture', end);
    this.on(this.field, 'contextmenu', (e) => e.preventDefault());
    this.on(this.el, 'pointerdown', (e) => { if (!e.target.closest('button, a, input, iframe, .en-yt')) this.focusGame(); });
  }
  pressSource(lane, src, e) {
    const set = this.sources[lane];
    if (set.has(src)) return;
    set.add(src);
    this.keysEl.children[lane]?.classList.add('en-down');
    if (this.phase !== 'playing' || !this.judge) return;
    const t = this.eventTime(e);
    this.judge.press(lane, t);
  }
  releaseSource(lane, src, e) {
    const set = this.sources[lane];
    if (!set.delete(src)) return;
    if (set.size) return; // 다른 입력(키/손가락)이 아직 누르고 있음
    this.keysEl.children[lane]?.classList.remove('en-down');
    if (this.phase !== 'playing' || !this.judge) return;
    this.judge.release(lane, this.eventTime(e));
  }
  releaseAll() {
    for (let l = 0; l < this.keys; l++) for (const src of [...this.sources[l]]) if (src.startsWith('k:')) this.releaseSource(l, src, null);
  }
  isPressed(l) { return this.sources[l].size > 0; }
  focusGame() {
    try {
      const ae = document.activeElement;
      if (ae === this.el) return;           // 이미 게임에 초점이 있으면 아무것도 안 함(누를 때마다 다시 하지 않게)
      if (ae && ae !== document.body && ae.blur) ae.blur();
      this.el.focus({ preventScroll: true });
    } catch {}
  }

  // ---------------- 판정 결과 ----------------
  onJudge(ev) {
    if (ev.failed && !this.finished && this.phase !== 'ended') { this.updateHud?.(true); setTimeout(() => this.finish(), 0); }
    const P = performance.now();
    if (ev.deltaMs != null && ev.part !== 'tail' && (ev.judge === 'perfect' || ev.judge === 'great' || ev.judge === 'good')) (this.hitDeltas ||= []).push(ev.deltaMs);
    if (ev.judge === 'empty') {
      if (this.settings.sfx) this.bus?.empty();
    } else if (ev.judge === 'miss' || ev.judge === 'break') {
      this.showJudge(ev);
      if (this.settings.sfx && ev.judge === 'break') this.bus?.miss();
      this.avatar?.pulse?.('miss');
    } else {
      this.showJudge(ev);
      if (this.settings.sfx && ev.part !== 'tail') this.bus?.hit(ev.judge === 'perfect');
      if (this.settings.effects) this.spawn(ev.lane, ev.judge, P);
      if (ev.judge === 'perfect' && P - (this.lastPulse || 0) > 400) { this.lastPulse = P; this.avatar?.pulse?.('perfect'); }
      if (ev.combo > 0 && ev.combo % 25 === 0) this.avatar?.pulse?.('combo');
    }
    try { this.mood.onJudge(ev); } catch {}
    this.hudDirty = true;
    try { this.opts.onJudge?.(ev); } catch (e) { console.error(e); }
  }
  showJudge(ev) {
    const el = this.judgeEl;
    const fs = ev.deltaMs != null && ev.judge !== 'perfect' && ev.part !== 'tail' && (ev.judge === 'great' || ev.judge === 'good') ? (ev.deltaMs < 0 ? 'FAST' : 'SLOW') : '';
    el.className = 'en-judge en-j-' + ev.judge;
    el.replaceChildren(...[h('b', null, JUDGE_LABEL[ev.judge]), fs ? h('small', null, fs) : null, ev.combo >= 2 && ev.judge !== 'miss' && ev.judge !== 'break' ? h('span', { class: 'en-jcombo' }, ev.combo) : null].filter(Boolean));
    if (el.animate && this.settings.effects) el.animate([{ transform: 'scale(1.18)', opacity: 1 }, { transform: 'scale(1)', opacity: 1 }], { duration: 120, easing: 'ease-out' });
    clearTimeout(this.judgeHide); this.judgeHide = setTimeout(() => { el.className = 'en-judge en-j-fade'; }, 700);
  }
  spawn(lane, kind, P) {
    this.effects.push({ lane, t: P, kind });
    if (this.particles.length > 120) return;
    const col = kind === 'perfect' ? '#fde047' : kind === 'great' ? '#22d3ee' : '#a3e635';
    for (let i = 0; i < 6; i++) this.particles.push({ lane, born: P, vx: (Math.random() - 0.5) * 2.4, vy: -(Math.random() * 2 + 0.8), col, size: Math.random() * 2.5 + 1.5 });
  }

  // ---------------- 진행 ----------------
  setPhase(p) {
    if (this.phase === p) return;
    this.phase = p; this.el.dataset.phase = p;
    if (p === 'playing' && this.playedFrom == null) this.playedFrom = performance.now();
    this.emitState(true);
  }
  frame = (P) => {
    if (this.destroyed) return;
    this.raf = requestAnimationFrame(this.frame);
    this.tick(performance.now(), true);
  };
  tick(P, draw) {
    if (!this.judge || !this.clock) { if (draw) this.draw(P, -10); return; }
    if (this.song.type === 'youtube' && this.yt) this.pollYt(P);
    if (this.phase === 'playing' || this.phase === 'countdown') this.clock.sample?.(P);
    if (this.song.type === 'original' && this.player && (this.phase === 'playing' || this.phase === 'countdown')) this.player.pump();
    if (this.song.type === 'file' && this.mediaClock && this.clock === this.mediaClock) {
      const ev = this.mediaClock.events.splice(0); if (ev.includes('jump-back')) this.onSeekBack();
    }
    const t = this.songTime(P);
    if (this.phase === 'countdown') {
      if (this.song.type === 'original') { if (t >= this.pFrom) { this.setPhase('playing'); this.hideOverlay(); } else this.updateCount((t - this.pFrom) / this.pRate); }
      else this.updateCount(this.countEndP && this.yt ? (P - this.countEndP) / 1000 : t);
    }
    if (this.phase === 'playing') {
      this.judge.advance(t - 0.025); // 이벤트 timeStamp 가 프레임보다 조금 이를 수 있어 25ms 늦게 정리
      if (!this.finished && t >= this.endSong && this.endSong > 0) this.finish();
      if (this.song.type !== 'original' && !this.endSong && this.lengthSec && t > this.lengthSec + 3) this.finish(); // 최후 방어
    }
    // 기분
    try { const m = this.mood.tick(P) || this.mood.mood; if (m && m !== this.curMood) { this.curMood = m; this.avatar?.setMood?.(m); } } catch {}
    if (this.hudDirty) this.updateHud();
    if (draw) {
      const dt = this._lastP ? P - this._lastP : 16.7; this._lastP = P;
      if (dt > 4 && dt < 50) this._frameMs = this._frameMs ? this._frameMs * 0.95 + dt * 0.05 : dt;
      if (this.phase === 'playing' && !this.lite) {
        // 2초 넘게 평균 22ms(약 45fps) 아래로 떨어지면 가벼운 모드: 캐릭터 효과 줄이고 화면 해상도 낮춤
        if ((this._frameMs || 0) > 22) { this._slowSince = this._slowSince || P; if (P - this._slowSince > 2000) this.setLite(true); } else this._slowSince = 0;
      }
      const lead = Math.min(25, this._frameMs || 16.7) / 1000; // 그린 화면은 약 한 프레임 뒤에 보임
      this.draw(P, t + lead + (this.settings.visualOffsetMs || 0) / 1000);
    }
  }
  setLite(on) {
    if (this.lite === on) return;
    this.lite = on; this.el.classList.toggle('en-lite', on);
    try { this.avatar?.update?.({ effects: !on && this.settings.effects !== false }); } catch {}
    this.resizeCanvas();
  }
  updateCount(t) {
    if (this.ovMode !== 'count') return;
    const n = Math.ceil(-t - 0.05);
    const txt = n >= 1 && n <= 5 ? String(n) : '';
    if (this.countTxt !== txt) { this.countTxt = txt; const b = this.ov.querySelector('.en-count'); if (b) b.textContent = txt || '시작!'; }
  }
  updateHud(force) {
    this.hudDirty = false;
    const j = this.judge; if (!j) return;
    const sc = j.score.toLocaleString('ko-KR');
    if (force || this.scoreEl.textContent !== sc) this.scoreEl.textContent = sc;
    this.comboEl.textContent = j.combo >= 2 ? `${j.combo} 콤보` : '';
    this.accEl.textContent = j.judgedUnits ? `정확도 ${j.accuracy.toFixed(1)}%` : '정확도 —';
    const g = clamp(j.gauge, 0, 100);
    this.gaugeFill.style.width = g + '%';
    const cl = this.judge?.gaugeClear ?? 70;
    if (this.gaugeLine && this.gaugeLine.dataset.cl !== String(cl)) { this.gaugeLine.dataset.cl = String(cl); this.gaugeLine.style.left = cl + '%'; }
    this.gaugeFill.classList.toggle('en-ok', g >= cl);
    this.gaugeFill.classList.toggle('en-low', g < 30);
    this.gaugeTxt.textContent = Math.round(g) + '%';
  }

  // ---------------- 그리기 ----------------
  draw(P, t) {
    const c = this.ctx2d; const dpr = this.dpr || 1;
    const W = this.cw; const H = this.ch; if (!W || !H) return;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    const n = this.keys; const lw = W / n;
    const judgeY = H - this.zone;
    const approach = 2.4 / clamp(this.settings.speed || 2, 1, 4);
    const fx = this.settings.effects !== false;
    // 레인
    for (let i = 0; i < n; i++) {
      const k = laneKind(i, n);
      c.fillStyle = k === 'center' ? 'rgba(219,39,119,.10)' : k === 'blue' ? 'rgba(37,99,235,.10)' : 'rgba(148,163,255,.05)';
      c.fillRect(i * lw, 0, lw, H);
      if (this.isPressed(i)) {
        const g = c.createLinearGradient(0, judgeY * 0.3, 0, judgeY);
        const beam = k === 'center' ? '244,114,182' : k === 'blue' ? '56,189,248' : '226,232,255';
        g.addColorStop(0, `rgba(${beam},0)`); g.addColorStop(1, `rgba(${beam},.38)`);
        c.fillStyle = g; c.fillRect(i * lw, 0, lw, judgeY);
      }
      c.fillStyle = 'rgba(148,163,255,.2)'; c.fillRect(i * lw, 0, 1, H);
    }
    c.fillRect(W - 1, 0, 1, H);
    const yOf = (time) => judgeY - ((time - t) / approach) * judgeY;
    if (this.chart && t > -9) {
      // 박자선
      const spb = this.chart.spb; const fb = this.chart.firstBeat;
      let b = Math.floor((t - fb) / spb);
      for (let k = 0; k < 64; k++, b++) {
        const bt = fb + b * spb; if (bt - t > approach) break; if (bt < t) continue;
        const y = yOf(bt); const bar = ((b % 4) + 4) % 4 === 0;
        c.fillStyle = bar ? 'rgba(196,181,253,.32)' : 'rgba(148,163,255,.12)';
        c.fillRect(0, y, W, bar ? 2 : 1);
      }
      // 노트
      const notes = this.judge.notes;
      const thickK = this.difficulty === 'easy' ? 1.6 : this.difficulty === 'normal' ? 1.25 : 1;
      const nh = clamp(Math.min(lw * 0.3, H * 0.028) * thickK, 9, 28);
      while (this.renderCursor < notes.length && (notes[this.renderCursor].end || notes[this.renderCursor].time) < t - approach * 0.6) this.renderCursor++;
      for (let k = this.renderCursor; k < notes.length; k++) {
        const nt = notes[k];
        if (nt.time - t > approach) break;
        const x = nt.lane * lw + lw * 0.07; const w = lw * 0.86;
        const kind = laneKind(nt.lane, n); const [col, edge] = COLORS[kind];
        const headMissed = nt.head === 'miss';
        if (!nt.end) {
          if (nt.head && !headMissed) continue; // 친 노트는 사라짐
          const y = yOf(nt.time); if (y > H + nh) continue;
          this.noteRect(c, x, y, w, nh, headMissed ? '#475569' : col, headMissed ? '#64748b' : edge, headMissed ? 0.55 : 1, fx && !headMissed);
          continue;
        }
        // 롱노트
        if (nt.tail && nt.tail !== 'break' && nt.tail !== 'miss') continue; // 끝까지 처리됨
        const dim = headMissed || nt.tail === 'break';
        const holding = nt.holding && this.isPressed(nt.lane);
        let headY = yOf(nt.time); const tailY = yOf(nt.end);
        if (nt.head && !dim) headY = Math.min(headY, judgeY); // 누르고 있으면 머리는 판정선에 고정(G-13)
        if (tailY > H + nh) continue;
        const top = Math.max(-nh, tailY); const bottom = Math.min(H + nh, headY);
        c.globalAlpha = dim ? 0.35 : holding ? 0.95 : 0.7;
        c.fillStyle = dim ? '#475569' : col;
        this.rr(c, x + w * 0.2, top, w * 0.6, Math.max(bottom - top, 2), 4); c.fill();
        c.globalAlpha = 1;
        if (!nt.head || dim) this.noteRect(c, x, headY, w, nh, dim ? '#475569' : col, dim ? '#64748b' : edge, dim ? 0.55 : 1, false);
        else this.noteRect(c, x, judgeY, w, nh, col, '#fff', holding ? 1 : 0.6, false);
        this.noteRect(c, x + w * 0.12, tailY, w * 0.76, nh * 0.6, dim ? '#475569' : col, dim ? '#64748b' : edge, dim ? 0.5 : 0.9, false);
      }
    }
    // 판정선
    if (fx && !this.lite) { c.fillStyle = `rgba(${this.lineRGB},.22)`; c.fillRect(0, judgeY - 6, W, 12); }
    c.fillStyle = `rgba(${this.lineRGB},.95)`;
    c.fillRect(0, judgeY - 2, W, 4);
    c.fillStyle = 'rgba(8,12,32,.55)'; c.fillRect(0, judgeY + 2, W, H - judgeY - 2); // 판정 글씨 칸
    // 효과
    if (fx) {
      this.effects = this.effects.filter((e) => P - e.t < 300);
      for (const e of this.effects) {
        const p = (P - e.t) / 300; const cx = e.lane * lw + lw / 2;
        c.beginPath(); c.arc(cx, judgeY, lw * (0.2 + p * 0.38), 0, Math.PI * 2);
        c.strokeStyle = e.kind === 'perfect' ? `rgba(253,224,71,${1 - p})` : e.kind === 'great' ? `rgba(34,211,238,${1 - p})` : `rgba(163,230,53,${1 - p})`;
        c.lineWidth = 3 * (1 - p) + 0.5; c.stroke();
      }
      this.particles = this.particles.filter((q) => P - q.born < 420);
      for (const q of this.particles) {
        const age = (P - q.born) / 16.7;
        const px = q.lane * lw + lw / 2 + q.vx * age * lw * 0.05; const py = judgeY + q.vy * age * 6 + age * age * 0.5;
        if (py > judgeY + 2) continue;
        c.globalAlpha = Math.max(0, 1 - (P - q.born) / 420); c.fillStyle = q.col;
        c.beginPath(); c.arc(px, py, q.size, 0, Math.PI * 2); c.fill();
      }
      c.globalAlpha = 1;
    }
    // 레인 가리개
    const cover = clamp(this.settings.laneCover || 0, 0, 60);
    if (cover > 0) { c.fillStyle = 'rgba(11,15,36,.96)'; c.fillRect(0, 0, W, judgeY * (cover / 100)); }
    // 진행 막대
    const total = this.lengthSec || this.chart?.lengthSec || 0;
    if (total > 0 && t > -9) { const pr = clamp(t / total, 0, 1); if (Math.abs(pr - (this.lastPr || 0)) > 0.002) { this.lastPr = pr; this.progressFill.style.width = (pr * 100).toFixed(1) + '%'; } }
  }
  noteRect(c, x, y, w, hh, fill, edge, alpha, glow) {
    // 빛(glow)은 shadowBlur 대신 살짝 큰 반투명 사각형 한 장 (휴대폰에서 shadowBlur 는 매우 느림)
    if (glow && !this.lite) { c.globalAlpha = alpha * 0.28; c.fillStyle = fill; this.rr(c, x - 3, y - hh / 2 - 3, w + 6, hh + 6, 7); c.fill(); }
    c.globalAlpha = alpha;
    c.fillStyle = fill; this.rr(c, x, y - hh / 2, w, hh, 4); c.fill();
    c.strokeStyle = edge; c.lineWidth = 1.5; this.rr(c, x, y - hh / 2, w, hh, 4); c.stroke();
    c.globalAlpha = 1;
  }
  rr(c, x, y, w, hh, r) {
    r = Math.min(r, w / 2, Math.abs(hh) / 2);
    c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + hh, r); c.arcTo(x + w, y + hh, x, y + hh, r); c.arcTo(x, y + hh, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }

  // ---------------- 오버레이 ----------------
  showOverlay(mode, { text = '', button = '', onClick = null, error = false, hint = false } = {}) {
    this.ovMode = mode;
    const ov = this.ov; ov.hidden = false; ov.className = 'en-ov en-ov-' + mode;
    const kids = [];
    if (mode === 'count') {
      kids.push(h('div', { class: 'en-ov-card en-ov-count' }, h('div', { class: 'en-ov-title' }, this.title), h('div', { class: 'en-count' }, '준비'), h('div', { class: 'en-ov-help' }, this.helpText())));
    } else if (mode === 'pause') {
      kids.push(h('div', { class: 'en-ov-card', role: 'dialog', 'aria-label': '일시정지' },
        h('div', { class: 'en-ov-title' }, '잠깐 멈췄어요'),
        text ? h('p', { class: 'en-ov-text' }, text) : null,
        h('div', { class: 'en-ov-btns' },
          h('button', { class: 'btn btn-primary en-btn', type: 'button', onclick: () => this.resume() }, '계속'),
          h('button', { class: 'btn en-btn', type: 'button', onclick: () => this.restart() }, '다시'),
          h('button', { class: 'btn btn-ghost en-btn', type: 'button', onclick: () => this.quitByUser() }, '나가기'))));
    } else if (mode === 'quit') {
      kids.push(h('div', { class: 'en-ov-card', role: 'dialog' }, h('div', { class: 'en-ov-title' }, '대결을 그만할까요?'),
        h('div', { class: 'en-ov-btns' }, h('button', { class: 'btn btn-primary en-btn', type: 'button', onclick: () => this.hideOverlay() }, '계속하기'),
          h('button', { class: 'btn btn-ghost en-btn', type: 'button', onclick: () => this.quitByUser() }, '나가기'))));
    } else if (mode === 'end') {
      kids.push(h('div', { class: 'en-ov-card en-ov-end' + (error ? ' en-fail' : '') }, h('div', { class: 'en-ov-big' }, text)));
    } else {
      // loading / tap / wait / yt / error
      const btns = [];
      if (button) btns.push(h('button', { class: 'btn btn-primary en-btn en-btn-big', type: 'button', onclick: (e) => { e.currentTarget.blur(); onClick?.(); } }, button));
      if (mode === 'yt' || mode === 'error' || mode === 'tap') btns.push(h('button', { class: 'btn btn-ghost en-btn', type: 'button', onclick: () => this.quitByUser() }, '나가기'));
      kids.push(h('div', { class: 'en-ov-card' + (error ? ' en-err' : '') + (hint ? ' en-hint' : '') },
        mode === 'yt' ? null : h('div', { class: 'en-ov-title' }, this.title),
        text ? h('p', { class: 'en-ov-text', role: error ? 'alert' : 'status' }, text) : null,
        btns.length ? h('div', { class: 'en-ov-btns' }, btns) : null));
    }
    ov.replaceChildren(...kids);
    if (mode === 'yt') this.positionYtOverlay(); else ov.style.cssText = '';
    const first = ov.querySelector('.btn-primary'); if (first && mode !== 'yt') first.focus({ preventScroll: true });
  }
  positionYtOverlay() {
    // 플레이어를 가리지 않게, 플레이어 아래(또는 옆) 남은 칸에 안내를 둔다
    const r = this.ytBigRect; if (!r || !this.ytBig) { this.ov.style.cssText = ''; return; }
    const er = this.el.getBoundingClientRect();
    const below = er.height - (r.y + r.h);
    if (below >= 110) Object.assign(this.ov.style, { top: r.y + r.h + 'px', left: '0', right: '0', bottom: '0', height: 'auto' });
    else Object.assign(this.ov.style, { top: '0', bottom: '0', left: Math.min(er.width - 10, r.x + r.w) + 'px', right: '0' });
  }
  hideOverlay() { this.ovMode = null; this.ov.hidden = true; this.ov.replaceChildren(); if (this.phase === 'playing') this.focusGame(); }
  helpText() {
    const keys = this.map.map(([, l]) => l).join(' ');
    return matchMedia('(pointer: coarse)').matches ? '아래 건반을 눌러요' : `${keys} 키 · 멈춤 Esc`;
  }
  fail(msg) { this.setPhase('ready'); this.showOverlay('error', { text: msg, error: true }); }

  // ---------------- 일시정지 ----------------
  pause({ fromPlayer = false } = {}) {
    if (!this.allowPause || this.finished || this.destroyed) return;
    if (!['playing', 'countdown', 'waiting-media'].includes(this.phase)) return;
    if (this.phase === 'waiting-media' && !this.yt) return;
    this.pausedFrom = this.phase;
    this.internalPause = true;
    this.releaseAll();
    try {
      if (this.song.type === 'original') { this.audioCtx?.suspend(); this.clock?.pause(); }
      else if (this.media) { this.media.pause(); this.clock?.pause?.(); clearTimeout(this.leadTimer); }
      else if (this.yt) { if (!fromPlayer) this.yt.pauseVideo(); this.clock?.pause?.(); clearTimeout(this.ytCountTimer); }
    } catch {}
    this.setPhase('paused');
    this.showOverlay('pause', { text: fromPlayer ? '영상이 멈췄어요.' : '' });
  }
  async resume() {
    if (this.phase !== 'paused' || this.destroyed) return;
    this.hideOverlay();
    const from = this.pausedFrom;
    if (this.song.type === 'original') {
      await unlockAudio();
      this.setPhase(from === 'countdown' ? 'countdown' : 'playing');
      if (from === 'countdown') this.showOverlay('count', {});
    } else if (this.media) {
      if (from === 'countdown' || this.clock !== this.mediaClock) { this.startFileLeadIn(); return; }
      this.internalPause = false;
      try { await this.media.play(); this.setPhase('playing'); } catch { this.setPhase('waiting-media'); this.showOverlay('tap', { text: '눌러서 이어 해요', button: '계속', onClick: () => this.resumeMedia() }); }
    } else if (this.yt) {
      // 이어 할 때도 3·2·1 뒤 재생(처음 카운트 중이었다면 처음부터)
      if (!this.ytCounted) { this.setPhase('waiting-media'); this.ytStart(); }
      else this.ytCountdown(this.clock === this.ytClock ? null : this.ytFrom());
      return;
    }
    this.focusGame();
  }
  async resumeMedia() { try { await this.media.play(); this.setPhase('playing'); this.hideOverlay(); } catch {} }
  confirmQuit() { if (this.ovMode === 'quit') this.hideOverlay(); else this.showOverlay('quit'); }
  restart() { this.hooks.onRestart?.(); }
  quitByUser() {
    if (this.destroyed) return;
    const cb = this.opts.onQuit;
    this.destroy();
    try { cb?.(); } catch (e) { console.error(e); }
  }

  // ---------------- 끝 ----------------
  finish() {
    if (this.finished) return;
    this.finished = true;
    const gameOver = !!this.judge.failed;
    if (!gameOver) this.judge.flush();
    this.updateHud(true);
    const r = this.judge.result();
    const s = this.song;
    const key = s.type === 'original' ? `original:${s.id}` : s.type === 'youtube' ? `youtube:${s.videoId}` : `file:${s.key || hashStr((s.title || '') + ':' + Math.round(s.lengthSec || this.lengthSec || 0)).toString(36)}`;
    const result = {
      playId: this.opts.playId || `p${Date.now().toString(36)}`, songKey: `${key}:${this.difficulty}:${this.keys}k`, title: this.title, songType: s.type, difficulty: this.difficulty,
      score: r.score, maxCombo: r.maxCombo, accuracy: r.accuracy, counts: r.counts, totalNotes: r.totalNotes, rank: r.rank, cleared: r.cleared,
      durationSec: Math.round(Math.max(0, Math.min(this.songTime(), this.lengthSec || 1e9))), quit: false,
      keys: this.keys, gauge: r.gauge, bpm: this.chart.bpm, gameOver,
      hardStyle: this.difficulty === 'hard' && s.type !== 'original' ? (s.hardStyle || chartStyle()) : 0,
      chartSig: this.difficulty !== 'easy' ? diffSig(this.diffCfg) : '',
      speed: +this.settings.speed || 2,
      timing: hitTiming(this.hitDeltas),
      fastSlow: this.fastSlow(),
      practice: this.practice ? { from: this.practice.from, to: Number.isFinite(this.practice.to) ? this.practice.to : 0, rate: this.pRate } : null,
    };
    this.result = result;
    this.setPhase('ended');
    this.showOverlay('end', { text: gameOver ? '게임 오버' : r.cleared ? '클리어!' : '아쉬워요', error: !r.cleared });
    this.endTimer = setTimeout(() => {
      this.stopSound();
      if (this.destroyed) return;
      try { this.opts.onFinish?.(result); } catch (e) { console.error(e); }
    }, 1100);
  }
  /** 빠름·느림: PERFECT 가 아닌 맞힘 중 일찍 친 것 / 늦게 친 것 */
  fastSlow() {
    const pw = (this.judge?.win?.perfect || 0.045) * 1000; let fast = 0; let slow = 0;
    for (const d of this.hitDeltas || []) { if (d < -pw) fast++; else if (d > pw) slow++; }
    return { fast, slow, n: (this.hitDeltas || []).length };
  }
  stopSound() {
    try { this.bus?.destroy(); } catch {}
    try { this.media?.pause(); } catch {}
    try { this.yt?.pauseVideo?.(); } catch {}
  }

  state() {
    const j = this.judge;
    return { t: Math.round(Math.max(0, this.songTime()) * 100) / 100, lengthSec: Math.round(this.lengthSec || 0), score: j ? j.score : 0, combo: j ? j.combo : 0, maxCombo: j ? j.maxCombo : 0,
      accuracy: j ? Math.round(j.accuracy * 10) / 10 : 100, gauge: j ? Math.round(j.gauge * 10) / 10 : 50, mood: this.curMood, phase: this.phase };
  }
  emitState(force) {
    const P = performance.now(); if (!force && P - this.lastStateEmit < 200) return; this.lastStateEmit = P;
    if (this.destroyed) return;
    try { this.opts.onState?.(this.state()); } catch (e) { console.error(e); }
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    clearInterval(this.logicTimer); clearInterval(this.stateTimer);
    clearTimeout(this.leadTimer); clearTimeout(this.endTimer); clearTimeout(this.ytBlockTimer); clearTimeout(this.ytCountTimer); clearTimeout(this.judgeHide);
    for (const [t, ty, fn, o] of this.listeners) t.removeEventListener(ty, fn, o);
    this.ro?.disconnect();
    this.stopSound();
    if (this.song.type === 'original' && this.audioCtx?.state === 'suspended') this.audioCtx.resume().catch(() => {});
    try { this.yt?.destroy?.(); } catch {}
    if (this.media) { try { this.media.removeAttribute('src'); this.media.load(); } catch {} }
    if (this.url) URL.revokeObjectURL(this.url);
    try { this.avatar?.destroy?.(); } catch {}
    this.el.remove();
  }
}
function safe(fn) { try { return fn(); } catch (e) { console.warn(e); return null; } }
export { ORIGINAL_SONGS };
