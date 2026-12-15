// [소유: 엔진 팀] 박자 분석: 파일 분석과 "화면 소리 공유" 측정이 같은 알고리즘(analyzeSamples)을 쓴다.
//  1) 온셋 엔벨로프: 로그 스펙트럼 플럭스(5ms 간격), 창 중심 시각 + 측정된 고정 지연 보정
//  2) 템포: 엔벨로프 자기상관에 배수 콤 필터 + 템포 사전 확률(로그 정규, 중심 115 BPM)
//  3) 반 배·두 배 후보는 "박 위치 − 박 사이" 대비(salience)로 다시 겨룸
//  4) 위상: 박 주기·위상을 격자 탐색으로 함께 미세 조정(0.01 BPM, 1ms)
//  5) 신뢰도: 박 대비, 후보 간 차이, 앞·뒤 절반 템포 일치도로 계산 — 낮으면 솔직하게 낮게
// DOM 이 없는 함수(analyzeSamples, TapTempo)는 node 에서도 돈다.

const MIN_BPM = 60; const MAX_BPM = 200;
const ONSET_BIAS = 0.014; // 엔벨로프 시각 보정(초). tests/engine/analyze.test.mjs 로 측정해 정함

// ---------- FFT ----------
const fftCache = new Map();
function fftTables(n) {
  if (fftCache.has(n)) return fftCache.get(n);
  const rev = new Uint32Array(n); const bits = Math.log2(n);
  for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); rev[i] = r; }
  const cos = new Float32Array(n / 2); const sin = new Float32Array(n / 2);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos((-2 * Math.PI * i) / n); sin[i] = Math.sin((-2 * Math.PI * i) / n); }
  const win = new Float32Array(n); for (let i = 0; i < n; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  const t = { rev, cos, sin, win }; fftCache.set(n, t); return t;
}
function fft(re, im, t) {
  const n = re.length;
  for (let i = 0; i < n; i++) { const j = t.rev[i]; if (j > i) { let x = re[i]; re[i] = re[j]; re[j] = x; x = im[i]; im[i] = im[j]; im[j] = x; } }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1; const step = n / size;
    for (let i = 0; i < n; i += size) {
      for (let j = 0, k = 0; j < half; j++, k += step) {
        const a = i + j; const b = a + half;
        const tr = re[b] * t.cos[k] - im[b] * t.sin[k]; const ti = re[b] * t.sin[k] + im[b] * t.cos[k];
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
  }
}

/** 온셋 엔벨로프. 돌려줌 {data, rate, t0} — data[i] 의 시각 = t0 + i/rate */
export function onsetEnvelope(x, sr) {
  const N = sr > 32000 ? 2048 : 1024; const hop = Math.max(1, Math.round(sr / 200));
  const t = fftTables(N);
  const frames = Math.max(0, Math.floor((x.length - N) / hop) + 1);
  const maxBin = Math.min(N / 2, Math.round((11000 / sr) * N));
  const minBin = Math.max(1, Math.round((30 / sr) * N));
  // 대역을 로그 간격 묶음으로(저역 킥이 고역 하이햇에 묻히지 않게)
  const bands = []; let b = minBin;
  while (b < maxBin) { const w = Math.max(1, Math.round(b * 0.12)); bands.push([b, Math.min(maxBin, b + w)]); b += w; }
  const nb = bands.length;
  const re = new Float32Array(N); const im = new Float32Array(N);
  const hist = [new Float32Array(nb), new Float32Array(nb), new Float32Array(nb)];
  const data = new Float32Array(frames);
  const pitch = new Float32Array(frames); // 프레임별 주된 음높이(log2 Hz). 멜로디에 맞춘 레인 배치용
  const pLo = Math.max(1, Math.round((130 / sr) * N)); const pHi = Math.min(N / 2 - 1, Math.round((1800 / sr) * N));
  for (let f = 0; f < frames; f++) {
    const off = f * hop;
    for (let i = 0; i < N; i++) { re[i] = x[off + i] * t.win[i]; im[i] = 0; }
    fft(re, im, t);
    const cur = hist[f % 3]; const prev = hist[(f + 1) % 3]; // 두 칸 전(10ms)과 비교
    let flux = 0;
    for (let k = 0; k < nb; k++) {
      let e = 0; for (let j = bands[k][0]; j < bands[k][1]; j++) e += re[j] * re[j] + im[j] * im[j];
      const v = Math.log(1 + 1000 * e / (bands[k][1] - bands[k][0]));
      cur[k] = v;
      if (f >= 2) { const d = v - prev[k]; if (d > 0) flux += d; }
    }
    data[f] = flux / nb;
    let pb = 0; let pm = 0;
    for (let j = pLo; j <= pHi; j++) { const m = re[j] * re[j] + im[j] * im[j]; if (m > pm) { pm = m; pb = j; } }
    pitch[f] = pb ? Math.log2((pb * sr) / N) : 0;
  }
  // 이동 평균을 빼고 반파 정류(지속음·잡음 바닥 제거)
  const rate = sr / hop; const W = Math.round(rate * 0.25);
  const out = new Float32Array(frames); let acc = 0;
  const pre = new Float64Array(frames + 1); for (let i = 0; i < frames; i++) pre[i + 1] = pre[i] + data[i];
  for (let i = 0; i < frames; i++) {
    const a = Math.max(0, i - W); const z = Math.min(frames, i + W + 1);
    acc = (pre[z] - pre[a]) / (z - a);
    out[i] = Math.max(0, data[i] - acc * 1.1);
  }
  // 시각: 두 프레임 차이의 중심 ≈ (f-1)*hop + N/2
  return { data: out, rate, t0: (N / 2 - hop) / sr + ONSET_BIAS, pitch };
}

export function smooth(data, sigmaFrames) {
  const r = Math.max(1, Math.ceil(sigmaFrames * 3)); const k = [];
  for (let i = -r; i <= r; i++) k.push(Math.exp(-0.5 * (i / sigmaFrames) ** 2));
  const ks = k.reduce((a, b) => a + b, 0);
  const out = new Float32Array(data.length);
  for (let i = 0; i < data.length; i++) {
    let s = 0; for (let j = -r; j <= r; j++) { const v = data[i + j]; if (v !== undefined) s += v * k[j + r]; }
    out[i] = s / ks;
  }
  return out;
}
function interp(a, x) { const i = Math.floor(x); if (i < 0 || i + 1 >= a.length) return 0; const f = x - i; return a[i] * (1 - f) + a[i + 1] * f; }

function autocorr(o, maxLag) {
  const n = o.length; const r = new Float32Array(maxLag + 2);
  for (let L = 1; L <= maxLag + 1; L++) { let s = 0; for (let i = L; i < n; i++) s += o[i] * o[i - L]; r[L] = s / (n - L); }
  return r;
}
function prior(bpm) { const z = Math.log2(bpm / 120) / 1.0; return Math.exp(-0.5 * z * z); }

/** 주기 P(프레임), 위상 φ(프레임)에서 박 위치 평균 */
function combMean(es, P, phi, from = 0, to = es.length) {
  let s = 0; let c = 0;
  let k = Math.ceil((from - phi) / P);
  for (let x = phi + k * P; x < to - 1; x += P) { if (x >= from) { s += interp(es, x); c++; } }
  return c ? s / c : 0;
}
function bestPhase(es, P, stepFrames = 1, from = 0, to = es.length) {
  let best = -1; let bphi = 0;
  for (let phi = 0; phi < P; phi += stepFrames) { const v = combMean(es, P, phi, from, to); if (v > best) { best = v; bphi = phi; } }
  return { phi: bphi, value: best };
}
/** 박 위치 대비: 박 위에서 평균 − 박 사이(½, ¼, ¾ 지점) 평균 */
export function salience(es, P, phi, from, to) {
  const on = combMean(es, P, phi, from, to);
  const half = combMean(es, P, phi + P / 2, from, to);
  const q = (combMean(es, P, phi + P / 4, from, to) + combMean(es, P, phi + (3 * P) / 4, from, to)) / 2;
  return { on, half, q, s: on - 2 * q };
}

/**
 * 공통 분석기. mono: Float32Array, sr: 샘플레이트
 * 돌려줌 {bpm, firstBeat, confidence, candidates, lengthSec, env}
 */
export function analyzeSamples(mono, sr, { onProgress } = {}) {
  const lengthSec = mono.length / sr;
  onProgress?.(0.1);
  const env = onsetEnvelope(mono, sr);
  onProgress?.(0.5);
  return analyzeEnvelope(env, lengthSec, { onProgress });
}

/** 온셋 엔벨로프({data, rate, t0})만으로 BPM·첫 박 추정 */
export function analyzeEnvelope(env, lengthSec, { onProgress } = {}) {
  const { data, rate } = env;
  const n = data.length;
  if (n < rate * 4) return { bpm: 0, firstBeat: 0, confidence: 0, candidates: [], lengthSec, env };
  // 정규화
  let mean = 0; for (let i = 0; i < n; i++) mean += data[i]; mean /= n;
  let sd = 0; for (let i = 0; i < n; i++) sd += (data[i] - mean) ** 2; sd = Math.sqrt(sd / n) || 1;
  const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = (data[i] - mean) / sd;
  const es = smooth(data.map((v) => v / sd), rate * 0.008);
  // 소리가 시작된 구간
  const sorted = Float32Array.from(es).sort(); const p95 = sorted[Math.floor(n * 0.95)] || 1e-9;
  let startF = 0; while (startF < n && es[startF] < p95 * 0.3) startF++;
  let endF = n - 1; while (endF > startF && es[endF] < p95 * 0.3) endF--;
  if (endF - startF < rate * 3) return { bpm: 0, firstBeat: 0, confidence: 0, candidates: [], lengthSec, env };

  // 1) 자기상관 + 콤
  const maxLag = Math.ceil((60 * rate) / MIN_BPM) * 2 + 4;
  const ac = autocorr(o.subarray(startF, endF), Math.min(maxLag, endF - startF - 2));
  const scores = [];
  for (let bpm = MIN_BPM; bpm <= MAX_BPM + 1e-9; bpm += 0.25) {
    const L = (60 * rate) / bpm; let s = 0;
    for (let k = 1; k <= 4; k++) { if (k * L < ac.length - 1) s += interp(ac, k * L) / k ** 0.5; }
    scores.push({ bpm, s, p: s * (0.35 + 0.65 * prior(bpm)) });
  }
  onProgress?.(0.65);
  // 지역 최댓값 상위 후보
  const peaks = [];
  for (let i = 1; i < scores.length - 1; i++) if (scores[i].p > scores[i - 1].p && scores[i].p >= scores[i + 1].p && scores[i].p > 0) peaks.push(scores[i]);
  peaks.sort((a, b) => b.p - a.p);
  const top = peaks.slice(0, 4).map((x) => x.bpm);
  if (!top.length) return { bpm: 0, firstBeat: 0, confidence: 0, candidates: [], lengthSec, env };
  // 2) 배수 후보 추가 후 대비로 겨루기
  const cands = new Set();
  for (const b of top.slice(0, 2)) for (const m of [1, 2, 0.5, 1.5, 2 / 3]) { const v = b * m; if (v >= MIN_BPM && v <= MAX_BPM) cands.add(Math.round(v * 4) / 4); }
  const judged = [];
  for (const b0 of cands) {
    const r = refine(es, rate, b0, startF, endF, 0.02, 0.1);
    const sal = salience(es, (60 * rate) / r.bpm, r.phi, startF, endF);
    const pr = prior(r.bpm);
    judged.push({ bpm: r.bpm, phi: r.phi, sal, score: sal.s * (0.4 + 0.6 * pr) });
  }
  judged.sort((a, b) => b.score - a.score);
  onProgress?.(0.8);
  let best = judged[0];
  // 3) 미세 조정
  const fine = refine(es, rate, best.bpm, startF, endF, 0.004, 0.01, 1);
  best = { ...best, bpm: fine.bpm, phi: fine.phi };
  const P = (60 * rate) / best.bpm;
  // 첫 박: 소리가 시작된 곳 이후 첫 박(약간의 여유)
  let k = Math.ceil((startF - best.phi - P * 0.25) / P);
  let fbF = best.phi + k * P;
  const firstBeat = env.t0 + fbF / rate;
  // 4) 신뢰도
  const contrast = best.sal.on > 0 ? Math.max(0, best.sal.s) / best.sal.on : 0; // 0~1
  const second = judged.find((j) => !isMultiple(j.bpm, best.bpm));
  const margin = second ? Math.max(0, 1 - Math.max(0, second.score) / Math.max(1e-9, best.score)) : 1;
  const octave = judged.find((j) => j !== judged[0] && isMultiple(j.bpm, judged[0].bpm) && Math.abs(j.bpm - judged[0].bpm) > 1);
  const octMargin = octave ? Math.max(0, 1 - Math.max(0, octave.score) / Math.max(1e-9, judged[0].score)) : 1;
  const half = Math.floor((startF + endF) / 2);
  let agree = 1;
  if (endF - startF > rate * 16) {
    const a = refine(es, rate, best.bpm, startF, half, 0.05, 0.1, 1.5); const b = refine(es, rate, best.bpm, half, endF, 0.05, 0.1, 1.5);
    agree = Math.max(0, 1 - Math.abs(a.bpm - b.bpm) / 1.5);
  }
  const lenFactor = Math.min(1, (endF - startF) / (rate * 20));
  let confidence = Math.max(0, Math.min(1, (0.15 + 0.85 * Math.min(1, contrast * 1.4)) * (0.5 + 0.5 * margin) * (0.4 + 0.6 * agree) * (0.6 + 0.4 * lenFactor) * Math.min(1, 0.55 + 3 * octMargin)));
  confidence = Math.round(confidence * 100) / 100;
  const candidates = [best.bpm];
  for (const j of judged) if (candidates.length < 3 && !candidates.some((c) => Math.abs(c - j.bpm) < 1.5)) candidates.push(round2(j.bpm));
  for (const m of [2, 0.5]) { const v = best.bpm * m; if (candidates.length < 3 && v >= MIN_BPM && v <= MAX_BPM && !candidates.some((c) => Math.abs(c - v) < 1.5)) candidates.push(round2(v)); }
  onProgress?.(1);
  return { bpm: round2(best.bpm), firstBeat: Math.round(firstBeat * 1000) / 1000, confidence, candidates: candidates.map(round2), lengthSec, env };
}
function round2(v) { return Math.round(v * 100) / 100; }
function isMultiple(a, b) { const r = a > b ? a / b : b / a; return [1, 1.5, 2, 3, 4].some((m) => Math.abs(r - m) < 0.03); }

/** 템포·위상 격자 탐색: bpm0 ±spanPct% 를 stepBpm 간격, 위상은 phaseStepSec 간격 */
export function refine(es, rate, bpm0, from, to, spanFrac = 0.02, stepBpm = 0.1, phaseStepMs = 0) {
  let best = { v: -1, bpm: bpm0, phi: 0 };
  const lo = bpm0 * (1 - spanFrac); const hi = bpm0 * (1 + spanFrac);
  const pstep = phaseStepMs ? (phaseStepMs / 1000) * rate : Math.max(1, rate * 0.004);
  for (let bpm = lo; bpm <= hi + 1e-9; bpm += stepBpm) {
    const P = (60 * rate) / bpm;
    const r = bestPhase(es, P, pstep, from, to);
    if (r.value > best.v) best = { v: r.value, bpm, phi: r.phi };
  }
  if (phaseStepMs) {
    // 위상 미세(0.2 프레임)
    const P = (60 * rate) / best.bpm; let bv = -1; let bp = best.phi;
    for (let d = -2; d <= 2; d += 0.2) { const v = combMean(es, P, best.phi + d, from, to); if (v > bv) { bv = v; bp = best.phi + d; } }
    best.phi = ((bp % P) + P) % P;
  }
  return best;
}

// ---------- 브라우저 쪽 ----------
const analysisCache = new WeakMap();
/** 내부용: analyzeFile 이 만든 엔벨로프(채보 생성에 씀) */
export function cachedEnvelope(file) { return analysisCache.get(file)?.env || null; }

function abortErr() { const e = new Error('취소했어요.'); e.code = 'aborted'; e.name = 'AbortError'; return e; }

export async function decodeToMono(file, { signal } = {}) {
  const buf = await file.arrayBuffer();
  if (signal?.aborted) throw abortErr();
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const sr = 22050;
  const ctx = new OAC(1, sr, sr);
  let audio;
  try { audio = await new Promise((res, rej) => { const p = ctx.decodeAudioData(buf, res, rej); if (p && p.then) p.then(res, rej); }); }
  catch (e) { const err = new Error('이 파일의 소리를 읽을 수 없어요.'); err.code = 'decode'; err.cause = e; throw err; }
  const n = audio.length; const mono = new Float32Array(n);
  for (let c = 0; c < audio.numberOfChannels; c++) { const d = audio.getChannelData(c); for (let i = 0; i < n; i++) mono[i] += d[i] / audio.numberOfChannels; }
  return { mono, sr: audio.sampleRate };
}

/** 파일 분석: {bpm, firstBeat, confidence, candidates, lengthSec} (+env 는 캐시에만) */
export async function analyzeFile(file, { onProgress, signal } = {}) {
  onProgress?.(0.02);
  const { mono, sr } = await decodeToMono(file, { signal });
  if (signal?.aborted) throw abortErr();
  onProgress?.(0.3);
  await new Promise((r) => setTimeout(r, 0));
  const r = analyzeSamples(mono, sr, { onProgress: (p) => onProgress?.(0.3 + p * 0.7) });
  if (signal?.aborted) throw abortErr();
  analysisCache.set(file, { env: r.env, bpm: r.bpm, firstBeat: r.firstBeat });
  return { bpm: r.bpm, firstBeat: r.firstBeat, confidence: r.confidence, candidates: r.candidates, lengthSec: Math.round(r.lengthSec * 100) / 100 };
}

/** 채보용 엔벨로프(분석을 안 거친 파일이면 여기서 계산) */
export async function envelopeForFile(file, opts) {
  const c = analysisCache.get(file); if (c) return c.env;
  const { mono, sr } = await decodeToMono(file, opts);
  const env = onsetEnvelope(mono, sr);
  analysisCache.set(file, { env });
  return env;
}

/**
 * 화면 소리 공유로 재생 중인 소리를 들어 BPM 측정.
 * opts: {onStage(stage, info), signal, seconds=12, getMediaTime?: () => 초}
 * stage: 'pick'(공유할 화면 고르기) → 'listening'({progress 0~1}) → 'analyzing' → 'done'
 * getMediaTime 을 주면 그 영상 시각 기준 첫 박(firstBeat)도 계산한다.
 * 오류: Error.code = 'unsupported' | 'denied' | 'noaudio' | 'silent' | 'aborted'
 */
export async function measureTabAudio({ onStage, signal, seconds = 12, getMediaTime } = {}) {
  const md = navigator.mediaDevices;
  if (!md || !md.getDisplayMedia) throw codeErr('unsupported', '이 브라우저는 화면 소리 공유를 지원하지 않아요. 두드리기로 재 주세요.');
  onStage?.('pick');
  let stream;
  try {
    stream = await md.getDisplayMedia({ video: true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, preferCurrentTab: true, selfBrowserSurface: 'include', systemAudio: 'include' });
  } catch (e) { throw codeErr('denied', '화면 소리 공유를 하지 않았어요.'); }
  const stopAll = () => stream.getTracks().forEach((t) => t.stop());
  try {
    stream.getVideoTracks().forEach((t) => t.stop());
    const at = stream.getAudioTracks()[0];
    if (!at) throw codeErr('noaudio', '소리가 공유되지 않았어요. 공유할 때 "탭 오디오 공유"를 켜 주세요.');
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC();
    await ctx.resume().catch(() => {});
    const src = ctx.createMediaStreamSource(new MediaStream([at]));
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    const sink = ctx.createGain(); sink.gain.value = 0;
    const chunks = []; let total = 0; const need = Math.round(seconds * ctx.sampleRate);
    const marks = []; // [샘플 위치, 영상 시각]
    await new Promise((resolve, reject) => {
      const onAbort = () => reject(codeErr('aborted', '취소했어요.'));
      signal?.addEventListener('abort', onAbort, { once: true });
      at.addEventListener('ended', () => reject(codeErr('aborted', '화면 공유가 끝났어요.')), { once: true });
      proc.onaudioprocess = (e) => {
        const d = e.inputBuffer.getChannelData(0);
        if (getMediaTime) { try { const mt = getMediaTime(); if (Number.isFinite(mt)) marks.push([total, mt, e.playbackTime]); } catch {} }
        chunks.push(new Float32Array(d)); total += d.length;
        onStage?.('listening', { progress: Math.min(1, total / need) });
        if (total >= need) resolve();
      };
      src.connect(proc); proc.connect(sink); sink.connect(ctx.destination);
    }).finally(() => { try { proc.disconnect(); src.disconnect(); } catch {} });
    onStage?.('analyzing');
    const mono = new Float32Array(total); let off = 0; for (const c of chunks) { mono.set(c, off); off += c.length; }
    let peak = 0; for (let i = 0; i < mono.length; i++) peak = Math.max(peak, Math.abs(mono[i]));
    const sr = ctx.sampleRate; ctx.close().catch(() => {});
    if (peak < 0.005) throw codeErr('silent', '소리가 들리지 않았어요. 노래를 재생한 채로 다시 해 주세요.');
    await new Promise((r) => setTimeout(r, 0));
    const r = analyzeSamples(mono, sr);
    const out = { bpm: r.bpm, confidence: r.confidence, candidates: r.candidates };
    if (marks.length > 4 && r.bpm) {
      // 캡처 샘플 위치 → 영상 시각 (직선 맞춤). 캡처 처리 지연은 정확히 알 수 없어 신뢰도를 조금 낮춘다.
      const fit = linfit(marks.map((m) => m[0] / sr), marks.map((m) => m[1]));
      if (fit && Math.abs(fit.a - 1) < 0.05) {
        const spb = 60 / r.bpm; const mt = fit.b + fit.a * r.firstBeat;
        out.firstBeat = Math.round((((mt % spb) + spb) % spb) * 1000) / 1000;
      }
    }
    onStage?.('done', out);
    return out;
  } finally { stopAll(); }
}
function codeErr(code, msg) { const e = new Error(msg); e.code = code; return e; }
function linfit(x, y) {
  const n = x.length; if (n < 2) return null;
  const mx = x.reduce((a, b) => a + b, 0) / n; const my = y.reduce((a, b) => a + b, 0) / n;
  let sxx = 0; let sxy = 0; for (let i = 0; i < n; i++) { sxx += (x[i] - mx) ** 2; sxy += (x[i] - mx) * (y[i] - my); }
  if (!sxx) return null; const a = sxy / sxx; return { a, b: my - a * mx };
}

/** 두드리기: tap(t ms) → {bpm, count, firstBeatMs} | null. 2초 넘게 쉬면 새로 시작 */
export class TapTempo {
  constructor({ resetMs = 2000, maxTaps = 32 } = {}) { this.resetMs = resetMs; this.maxTaps = maxTaps; this.taps = []; }
  tap(t) {
    if (t == null) t = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const last = this.taps[this.taps.length - 1];
    if (last != null && (t - last > this.resetMs || t <= last)) this.taps = [];
    this.taps.push(t); if (this.taps.length > this.maxTaps) this.taps.shift();
    const n = this.taps.length; if (n < 2) return null;
    // 직선 맞춤(탭 번호 → 시각): 한 번 삐끗해도 덜 흔들림
    const fit = linfit(this.taps.map((_, i) => i), this.taps);
    const period = fit && fit.a > 0 ? fit.a : (t - this.taps[0]) / (n - 1);
    const bpm = Math.round((60000 / period) * 10) / 10;
    if (!(bpm >= 30 && bpm <= 300)) return null;
    return { bpm, count: n, firstBeatMs: fit ? fit.b : this.taps[0] };
  }
  reset() { this.taps = []; }
}

/**
 * 유튜브 곡 전체를 빠르게(기본 2배속) 한 번 재생하면서 "화면 소리 공유"로 들어 분석한다.
 * 소리를 저장하거나 내려받지 않고, 박자·소리 세기·음높이 정보만 남긴다.
 * opts: {player(YT.Player), lengthSec, rate=2, onStage(stage, info), signal}
 * stage: 'pick' → 'listening'({progress, mediaTime}) → 'analyzing' → 'done'
 * 반환: {bpm, firstBeat, confidence, candidates, lengthSec, env}  — env 는 영상 시각 기준({data, rate, t0:0, pitch})
 */
export async function scanYouTubeAudio({ player, lengthSec = 0, rate = 2, onStage, signal } = {}) {
  const md = navigator.mediaDevices;
  if (!md || !md.getDisplayMedia) throw codeErr('unsupported', '이 브라우저는 화면 소리 공유를 지원하지 않아요. 두드리기로 재 주세요.');
  if (!player) throw codeErr('noplayer', '유튜브 플레이어가 아직 준비되지 않았어요.');
  const dur = lengthSec || Math.round(player.getDuration?.() || 0);
  if (!(dur > 5)) throw codeErr('nolength', '영상 길이를 아직 모르겠어요. 잠시 뒤 다시 해 주세요.');
  const rates = player.getAvailablePlaybackRates?.() || [1];
  const r = rates.includes(rate) ? rate : Math.max(...rates.filter((x) => x <= rate), 1);
  onStage?.('pick');
  let stream;
  try {
    stream = await md.getDisplayMedia({ video: true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, preferCurrentTab: true, selfBrowserSurface: 'include', systemAudio: 'include' });
  } catch (e) { throw codeErr('denied', '화면 소리 공유를 하지 않았어요.'); }
  const stopAll = () => stream.getTracks().forEach((t) => t.stop());
  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx = null;
  try {
    stream.getVideoTracks().forEach((t) => t.stop());
    const at = stream.getAudioTracks()[0];
    if (!at) throw codeErr('noaudio', '소리가 공유되지 않았어요. 공유할 때 "탭 오디오 공유"를 켜 주세요.');
    ctx = new AC(); await ctx.resume().catch(() => {});
    const sr = ctx.sampleRate;
    const src = ctx.createMediaStreamSource(new MediaStream([at]));
    const BUF = 1024;
    const proc = ctx.createScriptProcessor(BUF, 1, 1);
    const sink = ctx.createGain(); sink.gain.value = 0;
    const chunks = []; let total = 0;
    const marks = []; // [캡처 시각(초), 영상 시각(초)] — 영상 시각 값이 새로 바뀐 순간만(오래된 값 제외)
    let lastMt = -1; let maxMt = 0;
    try { player.seekTo(0, true); player.setPlaybackRate(r); player.playVideo(); } catch {}
    await new Promise((resolve, reject) => {
      const onAbort = () => reject(codeErr('aborted', '취소했어요.'));
      signal?.addEventListener('abort', onAbort, { once: true });
      at.addEventListener('ended', () => resolve('ended-share'), { once: true });
      let idle = 0;
      proc.onaudioprocess = (e) => {
        const d = e.inputBuffer.getChannelData(0);
        chunks.push(new Float32Array(d)); total += d.length;
        let mt = NaN; let st = -1;
        try { mt = player.getCurrentTime(); st = player.getPlayerState(); } catch {}
        if (Number.isFinite(mt) && mt !== lastMt && st === 1) { marks.push([total / sr, mt]); lastMt = mt; if (mt > maxMt) maxMt = mt; idle = 0; }
        else idle += d.length / sr;
        onStage?.('listening', { progress: Math.min(1, maxMt / dur), mediaTime: maxMt });
        if (st === 0 || maxMt >= dur - 0.4) resolve('ended');
        else if (idle > 25 && maxMt > 1) reject(codeErr('stalled', '영상이 멈춰 있어요. 재생한 채로 다시 해 주세요.'));
      };
      src.connect(proc); proc.connect(sink); sink.connect(ctx.destination);
    }).finally(() => { try { proc.disconnect(); src.disconnect(); } catch {} try { player.pauseVideo(); player.setPlaybackRate(1); player.seekTo(0, true); } catch {} });
    onStage?.('analyzing');
    const mono = new Float32Array(total); let off = 0; for (const c of chunks) { mono.set(c, off); off += c.length; }
    let peak = 0; for (let i = 0; i < mono.length; i += 7) peak = Math.max(peak, Math.abs(mono[i]));
    if (peak < 0.005) throw codeErr('silent', '소리가 들리지 않았어요. "탭 오디오 공유"를 켜고 다시 해 주세요.');
    if (marks.length < 8) throw codeErr('nomarks', '영상 재생을 따라가지 못했어요. 다시 해 주세요.');
    await new Promise((res) => setTimeout(res, 0));
    const capEnv = onsetEnvelope(mono, sr);
    const map = buildCaptureMap(marks, r);
    // 영상 시각 기준 엔벨로프로 다시 맞춤(200프레임/초)
    const R = 200; const n = Math.ceil(dur * R);
    const data = new Float32Array(n); const pitch = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const c = map(i / R); if (c == null) continue;
      const fx = (c - capEnv.t0) * capEnv.rate; const fi = Math.floor(fx);
      if (fi < 0 || fi + 1 >= capEnv.data.length) continue;
      data[i] = Math.max(capEnv.data[fi], capEnv.data[fi + 1]);
      pitch[i] = capEnv.pitch[Math.round(fx)] || 0;
    }
    // 캡처 처리 지연(시험에서 일정하게 +25ms 늦음)을 보정
    const env = { data, rate: R, t0: -0.025, pitch };
    const a = analyzeEnvelope(env, dur);
    const out = { bpm: a.bpm, firstBeat: a.firstBeat, confidence: a.confidence, candidates: a.candidates, lengthSec: dur, env, scanRate: r };
    onStage?.('done', out);
    return out;
  } finally { stopAll(); try { ctx?.close(); } catch {} }
}

// 영상 시각 → 캡처 시각 함수. 연속 재생 구간마다 직선 맞춤(영상 시각 보고가 늦게 오는 오차를 평균으로 줄임)
function buildCaptureMap(marks, rate) {
  const segs = []; let cur = [marks[0]];
  for (let i = 1; i < marks.length; i++) {
    const [c0, m0] = marks[i - 1]; const [c1, m1] = marks[i];
    const sl = (m1 - m0) / Math.max(1e-6, c1 - c0);
    if (m1 < m0 || (c1 - c0 > 1.5) || (c1 - c0 > 0.3 && (sl < rate * 0.4 || sl > rate * 2.5))) { segs.push(cur); cur = []; }
    cur.push(marks[i]);
  }
  segs.push(cur);
  const fits = segs.filter((s) => s.length >= 3).map((s) => {
    const f = linfit(s.map((m) => m[1]), s.map((m) => m[0])); // 캡처 = a*영상 + b
    return f ? { a: f.a, b: f.b, m0: s[0][1], m1: s[s.length - 1][1] } : null;
  }).filter(Boolean);
  return (m) => {
    let best = null; let bd = Infinity;
    for (const f of fits) { const d = m < f.m0 ? f.m0 - m : m > f.m1 ? m - f.m1 : 0; if (d < bd) { bd = d; best = f; } }
    if (!best || bd > 1.0) return null;
    return best.a * m + best.b;
  };
}
