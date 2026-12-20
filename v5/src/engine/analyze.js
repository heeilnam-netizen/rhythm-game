// [소유: 엔진 팀] 박자 분석: 파일 분석과 "화면 소리 공유" 측정이 같은 알고리즘(analyzeSamples)을 쓴다.
//  1) 온셋 엔벨로프: 로그 스펙트럼 플럭스(5ms 간격), 창 중심 시각 + 측정된 고정 지연 보정
//  2) 템포: 엔벨로프 자기상관에 배수 콤 필터 + 템포 사전 확률(로그 정규, 중심 115 BPM)
//  3) 반 배·두 배 후보는 "박 위치 − 박 사이" 대비(salience)로 다시 겨룸
//  4) 위상: 박 주기·위상을 격자 탐색으로 함께 미세 조정(0.01 BPM, 1ms)
//  5) 신뢰도: 박 대비, 후보 간 차이, 앞·뒤 절반 템포 일치도로 계산 — 낮으면 솔직하게 낮게
// DOM 이 없는 함수(analyzeSamples, TapTempo)는 node 에서도 돈다.

const MIN_BPM = 60; const MAX_BPM = 200;
const ONSET_BIAS = 0.012; // 엔벨로프 시각 보정(초). tests/beat/run.mjs 로 실제 타격 시각과 맞춰 정함(0.035 는 23ms 늦었음)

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
  const melFlux = new Float32Array(frames);
  // 악기별 온셋(분리): 킥(저역) · 스네어/박수(넓은 대역 잡음) · 하이햇(고역)
  const kickF = new Float32Array(frames); const snareF = new Float32Array(frames); const hatF = new Float32Array(frames);
  const hz = (bin) => (bin * sr) / N;
  const bandHz = bands.map(([a, z]) => hz((a + z) / 2));
  const rawPitch = new Float32Array(frames); // 프레임별 주된 멜로디 음높이(log2 Hz)
  const melLo = Math.max(1, Math.round((220 / sr) * N)); const melHi = Math.min(maxBin, Math.round((4500 / sr) * N));
  const pLo = Math.max(1, Math.round((110 / sr) * N)); const pHi = Math.min(N / 2 - 1, Math.round((2800 / sr) * N));
  const mag = new Float32Array(N / 2);
  for (let f = 0; f < frames; f++) {
    const off = f * hop;
    for (let i = 0; i < N; i++) { re[i] = x[off + i] * t.win[i]; im[i] = 0; }
    fft(re, im, t);
    const cur = hist[f % 3]; const prev = hist[(f + 1) % 3]; // 두 칸 전(10ms)과 비교
    let flux = 0; let mFlux = 0; let mCnt = 0;
    let kF = 0, kC = 0, sF = 0, sC = 0, hF = 0, hC = 0, wide = 0, wideC = 0;
    for (let k = 0; k < nb; k++) {
      let e = 0; for (let j = bands[k][0]; j < bands[k][1]; j++) e += re[j] * re[j] + im[j] * im[j];
      const v = Math.log(1 + 1000 * e / (bands[k][1] - bands[k][0]));
      cur[k] = v;
      if (f >= 2) {
        const d = v - prev[k];
        if (d > 0) {
          flux += d;
          if (bands[k][0] >= melLo && bands[k][0] <= melHi) { mFlux += d; mCnt++; }
        }
        const fz = bandHz[k]; const dp = d > 0 ? d : 0;
        if (fz < 140) { kF += dp; kC++; }
        else if (fz >= 1500 && fz < 6000) { sF += dp; sC++; }
        else if (fz >= 7000) { hF += dp; hC++; }
        if (fz >= 300) { wideC++; if (d > 0.25) wide++; }
      }
    }
    data[f] = flux / nb;
    melFlux[f] = mCnt ? mFlux / mCnt : data[f];
    kickF[f] = kC ? kF / kC : 0;
    // 스네어·박수는 대역 전체가 함께 올라감(넓은 잡음). 보컬 자음과 구별하려고 '넓게 오른 비율'을 곱함
    snareF[f] = sC ? (sF / sC) * Math.min(1, (wideC ? wide / wideC : 0) * 1.6) * (hC && hF / hC > (sF / sC) * 1.6 ? 0.35 : 1) : 0; // 고역만 크게 오르면 하이햇
    hatF[f] = hC ? hF / hC : 0;
    // 배음 합산(Harmonic Summation)으로 베이스가 아닌 주 멜로디/리드 기본음 추정
    let sumMag = 0;
    const hMax = Math.min(N / 2 - 1, Math.round((5600 / sr) * N));
    for (let j = pLo; j <= hMax; j++) { const m = Math.hypot(re[j], im[j]); mag[j] = m; if (j <= pHi) sumMag += m; }
    const meanMag = sumMag / Math.max(1, pHi - pLo + 1);
    let pb = 0; let pm = 0;
    for (let j = pLo; j <= pHi; j++) {
      const freq = (j * sr) / N;
      const w = freq < 190 ? 0.55 : freq <= 950 ? 1.15 : 0.85; // 보컬/리드 + 고음 호루라기/신스 음역
      let h = mag[j];
      if (j * 2 <= hMax) h += 0.7 * mag[j * 2];
      if (j * 3 <= hMax) h += 0.45 * mag[j * 3];
      if (j * 4 <= hMax) h += 0.25 * mag[j * 4];
      const score = h * w;
      if (score > pm) { pm = score; pb = j; }
    }
    rawPitch[f] = (pb && meanMag > 0 && mag[pb] > meanMag * 1.8) ? Math.log2((pb * sr) / N) : 0;
  }
  // 5프레임(약 25ms) 중앙값 필터로 옥타브/잡음 튐 제거
  const pitch = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    const win = [];
    for (let d = -2; d <= 2; d++) { const v = rawPitch[f + d]; if (v > 0) win.push(v); }
    if (win.length >= 2) { win.sort((a, b) => a - b); pitch[f] = win[win.length >> 1]; }
  }
  // 이동 평균을 빼고 반파 정류(지속음·잡음 바닥 제거)
  const rate = sr / hop; const W = Math.round(rate * 0.25);
  const out = new Float32Array(frames);
  const melodyData = new Float32Array(frames);
  const pre = new Float64Array(frames + 1); for (let i = 0; i < frames; i++) pre[i + 1] = pre[i] + data[i];
  const mPre = new Float64Array(frames + 1); for (let i = 0; i < frames; i++) mPre[i + 1] = mPre[i] + melFlux[i];
  for (let i = 0; i < frames; i++) {
    const a = Math.max(0, i - W); const z = Math.min(frames, i + W + 1);
    const acc = (pre[z] - pre[a]) / (z - a);
    out[i] = Math.max(0, data[i] - acc * 1.1);
    const mAcc = (mPre[z] - mPre[a]) / (z - a);
    let md = Math.max(0, melFlux[i] - mAcc * 1.05);
    // 음높이가 반음 이상 뚜렷하게 바뀐 순간 보너스(레가토 멜로디 포착)
    if (i >= 3 && pitch[i] > 0 && pitch[i - 3] > 0 && Math.abs(pitch[i] - pitch[i - 3]) >= 0.055) md += mAcc * 0.8 + 0.05;
    melodyData[i] = md;
  }
  const detrend = (src, k = 1.1) => {
    const P = new Float64Array(frames + 1); for (let i = 0; i < frames; i++) P[i + 1] = P[i] + src[i];
    const o = new Float32Array(frames);
    for (let i = 0; i < frames; i++) { const a = Math.max(0, i - W); const z = Math.min(frames, i + W + 1); o[i] = Math.max(0, src[i] - ((P[z] - P[a]) / (z - a)) * k); }
    return o;
  };
  // 시각: 두 프레임 차이의 중심 ≈ (f-1)*hop + N/2
  return { data: out, melodyData, rate, t0: (N / 2 - hop) / sr + ONSET_BIAS, pitch, kick: detrend(kickF), snare: detrend(snareF), hat: detrend(hatF) };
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
/** aiBeats·aiDownbeats(초): 방법 C 의 박자 AI 결과. 곡 대부분에서 맞을 때만 빠르기·마디 시작을 정하는 데 씀 */
export function analyzeEnvelope(env, lengthSec, { onProgress, aiBeats = null, aiDownbeats = null } = {}) {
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
  // 2-1) 3분의 2 착각 바로잡기(예: 128 을 85.33 으로): 박을 셋으로 나눈 자리가 박만큼 세고 가운데(½)가 비면, 진짜 박은 1.5배 빠른 쪽.
  //      셋잇단 곡(6/8·셔플)도 똑같이 보여서 둘 중 무엇인지는 사람이 고르게 함(choices)
  let swapped = null;
  if (looksTriple(es, (60 * rate) / best.bpm, best.phi, startF, endF) && best.bpm * 1.5 <= MAX_BPM) {
    const b = best.bpm * 1.5;
    let alt = judged.find((x) => Math.abs(x.bpm - b) < 1.5);
    if (!alt) { const r = refine(es, rate, b, startF, endF, 0.02, 0.1); const sal = salience(es, (60 * rate) / r.bpm, r.phi, startF, endF); alt = { bpm: r.bpm, phi: r.phi, sal, score: sal.s * (0.4 + 0.6 * prior(r.bpm)) }; judged.push(alt); }
    swapped = best; best = alt;
  }
  // 2-2) 박자 AI 가 짚은 박과 가장 잘 맞는 후보(뚜렷할 때만). 사람에게 물을 필요도 없어짐
  let aiSure = false;
  if (aiBeats?.length > 30) {
    const fit = (c) => { // 격자와 AI 박이 서로 35ms 안에서 만나는 비율(F1)
      const t = refine(es, rate, c.bpm, startF, endF, 0.004, 0.01, 1); const P = 60 / t.bpm; const f0 = env.t0 + t.phi / rate;
      let hit = 0; for (const b of aiBeats) { const q = (b - f0) / P; if (Math.abs(q - Math.round(q)) * P < 0.035) hit++; }
      return (2 * hit) / (aiBeats.length + (aiBeats[aiBeats.length - 1] - aiBeats[0]) / P + 1);
    };
    const top2 = judged.map((c) => ({ c, f: fit(c) })).sort((a, b) => b.f - a.f);
    if (top2[0].f >= 0.8 && top2[0].f - (top2[1]?.f ?? 0) > 0.1) { best = top2[0].c; swapped = null; aiSure = true; }
  }
  const bestRaw = best;
  // 3) 미세 조정 + 첫 박(소리가 시작된 곳 이후 첫 박, 약간의 여유)
  const tune = (c) => {
    const fine = refine(es, rate, c.bpm, startF, endF, 0.004, 0.01, 1);
    const P = (60 * rate) / fine.bpm;
    const k = Math.ceil((startF - fine.phi - P * 0.25) / P);
    let fb = env.t0 + (fine.phi + k * P) / rate;
    while (fb < 0) fb += 60 / fine.bpm; // 0 으로 자르면 노트 전체가 밀리므로 다음 박으로 옮김
    return { bpm: fine.bpm, phi: fine.phi, firstBeat: Math.round(fb * 1000) / 1000 };
  };
  const tuned = tune(best);
  best = { ...best, bpm: tuned.bpm, phi: tuned.phi };
  let firstBeat = tuned.firstBeat;
  if (aiSure && aiDownbeats?.length > 8) { // 첫 박을 '마디의 첫 박'으로 맞춤(마디 단위로 노트를 고르므로 강박이 살아남)
    const P = 60 / best.bpm; const votes = [0, 0, 0, 0];
    for (const d of aiDownbeats) { const k = Math.round((d - firstBeat) / P); votes[((k % 4) + 4) % 4]++; }
    const o = votes.indexOf(Math.max(...votes));
    if (votes[o] > aiDownbeats.length * 0.6) firstBeat = Math.round(((firstBeat + o * P) % (4 * P)) * 1000) / 1000;
  }
  // 4) 신뢰도
  const contrast = best.sal.on > 0 ? Math.max(0, best.sal.s) / best.sal.on : 0; // 0~1
  const second = judged.find((j) => !isMultiple(j.bpm, best.bpm));
  const margin = second ? Math.max(0, 1 - Math.max(0, second.score) / Math.max(1e-9, best.score)) : 1;
  const octave = judged.find((j) => j !== bestRaw && isMultiple(j.bpm, bestRaw.bpm) && Math.abs(j.bpm - bestRaw.bpm) > 1);
  const octMargin = octave ? Math.max(0, 1 - Math.max(0, octave.score) / Math.max(1e-9, bestRaw.score)) : 1;
  const half = Math.floor((startF + endF) / 2);
  let agree = 1;
  if (endF - startF > rate * 16) {
    const a = refine(es, rate, best.bpm, startF, half, 0.05, 0.1, 1.5); const b = refine(es, rate, best.bpm, half, endF, 0.05, 0.1, 1.5);
    agree = Math.max(0, 1 - Math.abs(a.bpm - b.bpm) / 1.5);
  }
  const lenFactor = Math.min(1, (endF - startF) / (rate * 20));
  let confidence = Math.max(0, Math.min(1, (0.15 + 0.85 * Math.min(1, contrast * 1.4)) * (0.5 + 0.5 * margin) * (0.4 + 0.6 * agree) * (0.6 + 0.4 * lenFactor) * Math.min(1, 0.55 + 3 * octMargin)));
  confidence = Math.round(confidence * 100) / 100;
  // 후보마다 그 빠르기에 맞는 첫 박을 같이 줌(빠르기만 바꾸고 첫 박을 그대로 두면 노트 전체가 어긋남)
  const picked = [{ bpm: round2(best.bpm), firstBeat, rel: 1 }];
  const add = (c, rel) => { if (picked.length < 3 && !picked.some((x) => Math.abs(x.bpm - c.bpm) < 1.5)) { const t = tune(c); picked.push({ bpm: round2(t.bpm), firstBeat: t.firstBeat, rel: Math.round(rel * 100) / 100 }); } };
  if (swapped) add(swapped, swapped.score / Math.max(1e-9, bestRaw.score));
  for (const j of judged) add(j, j.score / Math.max(1e-9, bestRaw.score));
  for (const m of [2, 0.5]) { const v = best.bpm * m; if (v >= MIN_BPM && v <= MAX_BPM) add({ bpm: v }, 0); }
  // 둘 중 어느 쪽인지 소리만으로 정하기 어려우면 두 개를 내어 사람이 고르게 함 (첫 번째가 추천)
  const rival = aiSure ? null : swapped ? picked[1] : picked.slice(1).find((c) => c.rel >= CLOSE_CALL);
  const choices = rival ? [picked[0], rival].map(({ bpm, firstBeat: fb }) => ({ bpm, firstBeat: fb })) : null;
  onProgress?.(1);
  return { bpm: round2(best.bpm), firstBeat, confidence, candidates: picked.map((c) => c.bpm), beats: picked, choices, lengthSec, env };
}
const CLOSE_CALL = 0.85; // 2등 점수가 1등의 이만큼이면 "헷갈림"
/** 박 사이를 셋으로 나눈 두 자리가 박만큼 세고, 한가운데는 비어 있나 */
function looksTriple(es, P, phi, from, to) {
  const on = combMean(es, P, phi, from, to); const half = combMean(es, P, phi + P / 2, from, to);
  const third = Math.min(combMean(es, P, phi + P / 3, from, to), combMean(es, P, phi + (2 * P) / 3, from, to));
  return on > 0 && third > on * 0.6 && half < third * 0.5;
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
const ytCache = new Map();
/** 내부용: analyzeFile 이 만든 엔벨로프(채보 생성에 씀) */
export function cachedEnvelope(file) { return analysisCache.get(file)?.env || null; }
export function cacheYouTubeAnalysis(videoId, res) { if (videoId && res) ytCache.set(videoId, res); }
export function cachedYouTubeAnalysis(videoId) { return videoId ? (ytCache.get(videoId) || null) : null; }

/** 온라인 공유용: 엔벨로프를 20Hz base64 문자열로 압축 */
export function packEnv(env) {
  if (!env || !env.data?.length) return null;
  const srcR = env.rate || 200; const dstR = 40; // 악기 타격 위치를 살리려고 40Hz
  const dur = env.data.length / srcR;
  const n = Math.min(16000, Math.ceil(dur * dstR));
  const step = srcR / dstR;
  const ch = ['data', 'melodyData', 'kick', 'snare', 'hat'];
  const mx = ch.map((k) => { let m = 1e-6; const a = env[k]; if (a) for (let i = 0; i < a.length; i++) if (a[i] > m) m = a[i]; return m; });
  const S = 7; const bytes = new Uint8Array(n * S);
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * step); const b = Math.min(env.data.length - 1, Math.ceil((i + 1) * step) - 1);
    let p = 0; const v = [0, 0, 0, 0, 0];
    for (let j = a; j <= b; j++) {
      ch.forEach((k, c) => { const arr = env[k]; if (arr && arr[j] > v[c]) v[c] = arr[j]; });
      if (env.pitch && env.pitch[j] > 0) p = env.pitch[j];
    }
    v.forEach((x, c) => { bytes[i * S + c] = Math.min(255, Math.round((x / mx[c]) * 255)); });
    const pEnc = p > 0 ? Math.max(1, Math.min(65535, Math.round(p * 4000))) : 0;
    bytes[i * S + 5] = pEnc & 255; bytes[i * S + 6] = (pEnc >> 8) & 255;
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return { v: 2, r: dstR, t0: env.t0 || 0, b: btoa(bin), ...(env.ai ? { ai: 1 } : {}) }; // ai: 방법 C(목소리·드럼을 나눈 소리)
}
/** 채보를 매번 똑같이: 저장·공유되는 압축본(40Hz)과 똑같은 데이터로 바꿔서 채보를 만든다 */
export function canonicalEnv(env) {
  if (!env || env._canon || !env.kick) return env;
  const u = unpackEnv(packEnv(env));
  return u || env;
}
export function unpackEnv(pk) {
  if (!pk || typeof pk.b !== 'string' || !pk.r) return null;
  try {
    const bin = atob(pk.b);
    if (pk.v === 2) {
      const S = 7; const n = Math.floor(bin.length / S);
      const o = { data: new Float32Array(n), melodyData: new Float32Array(n), kick: new Float32Array(n), snare: new Float32Array(n), hat: new Float32Array(n), pitch: new Float32Array(n), rate: pk.r, t0: +pk.t0 || 0 };
      ['data', 'melodyData', 'kick', 'snare', 'hat'].forEach((k, c) => { for (let i = 0; i < n; i++) o[k][i] = bin.charCodeAt(i * S + c) / 255; });
      for (let i = 0; i < n; i++) { const pEnc = bin.charCodeAt(i * S + 5) | (bin.charCodeAt(i * S + 6) << 8); o.pitch[i] = pEnc ? pEnc / 4000 : 0; }
      o._canon = true; if (pk.ai) o.ai = true;
      return o;
    }
    const n = Math.floor(bin.length / 4);
    const data = new Float32Array(n); const melodyData = new Float32Array(n); const pitch = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      data[i] = bin.charCodeAt(i * 4) / 255;
      melodyData[i] = bin.charCodeAt(i * 4 + 1) / 255;
      const pEnc = bin.charCodeAt(i * 4 + 2) | (bin.charCodeAt(i * 4 + 3) << 8);
      pitch[i] = pEnc ? pEnc / 4000 : 0;
    }
    return { data, melodyData, pitch, rate: pk.r, t0: +pk.t0 || 0 };
  } catch { return null; }
}

function abortErr() { const e = new Error('취소했어요.'); e.code = 'aborted'; e.name = 'AbortError'; return e; }

export async function decodeBufferToMono(buf, { signal } = {}) {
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

export async function decodeToMono(file, { signal } = {}) {
  const buf = await file.arrayBuffer();
  return decodeBufferToMono(buf, { signal });
}

function localApiBase() {
  if (/^(localhost|127\.0\.0\.1)$/i.test(location.hostname)) return '';
  return 'http://localhost:8765';
}

/** 로컬 런처(/__yt_audio)가 있을 때 유튜브 오디오를 직접 받아 멜로디·박자 분석 */
export async function analyzeYouTubeServer(videoId, { onStage, signal, keepAudio = false } = {}) {
  if (!/^https?:$/.test(location.protocol)) {
    throw codeErr('no-local-yt', '로컬 실행기에서만 직접 다운로드 분석이 돼요.');
  }
  onStage?.('downloading');
  let res;
  try {
    res = await fetch(`${localApiBase()}/__yt_audio?id=${encodeURIComponent(videoId)}`, { signal, headers: { 'X-KBRG': '1' } });
  } catch (e) {
    if (signal?.aborted) throw codeErr('aborted', '취소했어요.');
    throw codeErr('no-local-yt', '로컬 오디오 서버에 연결하지 못했어요.');
  }
  if (!res.ok) {
    if (res.status === 404 || res.status === 501) throw codeErr('no-local-yt', '로컬 다운로더가 없어요.');
    let msg = '유튜브 오디오를 가져오지 못했어요.';
    try { const j = await res.json(); if (j?.error) msg = j.error; } catch {}
    throw codeErr('yt-dl-fail', msg);
  }
  onStage?.('analyzing');
  const buf = await res.arrayBuffer();
  if (signal?.aborted) throw codeErr('aborted', '취소했어요.');
  const audioBuf = keepAudio ? buf.slice(0) : null; // 비교 화면에서 노래를 들려줄 때만
  const { mono, sr } = await decodeBufferToMono(buf, { signal });
  if (signal?.aborted) throw codeErr('aborted', '취소했어요.');
  await new Promise((r) => setTimeout(r, 0));
  const r = analyzeSamples(mono, sr);
  const out = { bpm: r.bpm, firstBeat: r.firstBeat, confidence: r.confidence, candidates: r.candidates, beats: r.beats, choices: r.choices, lengthSec: Math.round(r.lengthSec * 100) / 100, env: r.env, scanRate: 0, mode: 'browser', ...(audioBuf ? { audioBuf } : {}) };
  onStage?.('done', out);
  return out;
}

function b64ToF32(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Float32Array(bytes.buffer);
}

/** 방법 B: 로컬 Python HPSS(보컬·멜로디 분리) 정밀 분석. ai: true 면 방법 C(Demucs + Beat This!), 설치 안 된 PC 는 code 'no-ai' */
export async function analyzeYouTubePython(videoId, { onStage, signal, ai = false } = {}) {
  if (!/^https?:$/.test(location.protocol)) {
    throw codeErr('no-local-yt', 'Python 정밀 분석은 PC 로컬 실행기에서만 쓸 수 있어요.');
  }
  onStage?.('downloading');
  let res;
  try {
    res = await fetch(`${localApiBase()}/__yt_analyze?id=${encodeURIComponent(videoId)}${ai ? '&mode=ai' : ''}`, { signal, headers: { 'X-KBRG': '1' } });
  } catch (e) {
    if (signal?.aborted) throw codeErr('aborted', '취소했어요.');
    throw codeErr('no-local-yt', '로컬 Python 분석기에 연결하지 못했어요.');
  }
  if (!res.ok) {
    if (ai) throw codeErr('no-ai', 'AI 분석(C)을 쓸 수 없어요.');
    if (res.status === 404 || res.status === 501) throw codeErr('no-local-yt', 'Python 분석기를 사용할 수 없어요.');
    let msg = 'Python 분석에 실패했어요.';
    try { const j = await res.json(); if (j?.error) msg = j.error; } catch {}
    throw codeErr('yt-dl-fail', msg);
  }
  onStage?.('analyzing');
  const j = await res.json();
  if (signal?.aborted) throw codeErr('aborted', '취소했어요.');
  if (ai && !Array.isArray(j.beats)) throw codeErr('no-ai', 'AI 분석(C)을 쓸 수 없어요.'); // 예전 실행기는 mode 를 몰라 B 결과를 줌
  const env = {
    ...(ai ? { ai: true } : {}),
    rate: +j.rate || 200,
    t0: +j.t0 || 0,
    data: b64ToF32(j.dataB64),
    melodyData: b64ToF32(j.melodyB64),
    pitch: b64ToF32(j.pitchB64),
    ...(j.kickB64 ? { kick: b64ToF32(j.kickB64) } : {}),
    ...(j.snareB64 ? { snare: b64ToF32(j.snareB64) } : {}),
    ...(j.hatB64 ? { hat: b64ToF32(j.hatB64) } : {}),
  };
  const a = analyzeEnvelope(env, +j.lengthSec || (env.data.length / env.rate), ai ? { aiBeats: j.beats, aiDownbeats: j.downbeats } : {});
  const out = { bpm: a.bpm, firstBeat: a.firstBeat, confidence: a.confidence, candidates: a.candidates, beats: a.beats, choices: a.choices, lengthSec: +j.lengthSec || a.lengthSec, env, scanRate: 0, mode: ai ? 'ai' : 'python' };
  onStage?.('done', out);
  return out;
}

/** 설정한 방식으로 분석. C 를 못 쓰면 B 로 대신하고 onFallback 으로 알림 */
export async function analyzeYouTubeByMode(videoId, mode, { onStage, signal, onFallback } = {}) {
  if (mode === 'ai') {
    try { return await analyzeYouTubePython(videoId, { onStage, signal, ai: true }); }
    catch (e) { if (e?.code !== 'no-ai') throw e; onFallback?.(); }
  }
  return analyzeYouTubePython(videoId, { onStage, signal });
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
  return { bpm: r.bpm, firstBeat: r.firstBeat, confidence: r.confidence, candidates: r.candidates, beats: r.beats, choices: r.choices, lengthSec: Math.round(r.lengthSec * 100) / 100 };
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
async function requestDisplayAudioStream(md, { simple = false } = {}) {
  // 크롬은 getDisplayMedia 에 '방금 누른 클릭'이 필요하다. 한 번 실패한 뒤 자동으로 다시 부르면
  // 클릭 효력이 이미 없어 창도 안 뜨고 바로 거부된다 → 자동 재시도는 옵션 오류(TypeError 등)일 때만.
  const rich = { video: true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, preferCurrentTab: true, selfBrowserSurface: 'include', systemAudio: 'include' };
  const plain = { video: true, audio: true };
  const fail = (e, dt) => {
    console.warn('[analyze] getDisplayMedia', e?.name, e?.message || e, 'dt=', Math.round(dt));
    if (e?.name === 'NotAllowedError' || e?.name === 'AbortError') {
      if (dt < 300) throw codeErr('blocked', simple
        ? `브라우저(엣지·크롬)가 화면 공유 창을 열지 않았어요. 브라우저를 최신으로 업데이트하거나 새 창에서 해 보세요. 엣지 '키즈 모드'나 회사·학교 PC에서는 화면 공유가 막혀 있어요. PC에서는 게임실행.bat 으로 열면 공유 없이 분석해요. [${e?.name || '?'}: ${String(e?.message || '').slice(0, 60)}]`
        : '화면 공유 창이 열리지 않았어요. 아래 "다시 공유하기"를 눌러 주세요.');
      throw codeErr('denied', '화면 소리 공유를 하지 않았어요.');
    }
    if (e?.name === 'NotSupportedError') throw codeErr('unsupported', '이 브라우저는 화면 소리 공유를 지원하지 않아요. 두드리기로 재 주세요.');
    if (e?.name === 'NotFoundError') throw codeErr('noaudio', '공유할 수 있는 화면이나 소리를 찾지 못했어요.');
    throw codeErr('denied', `화면 소리 공유를 시작하지 못했어요. (${e?.name || '오류'})`);
  };
  const t0 = performance.now();
  try {
    return await md.getDisplayMedia(simple ? plain : rich);
  } catch (e) {
    const dt = performance.now() - t0;
    if (simple || e?.name === 'NotAllowedError' || e?.name === 'AbortError' || e?.name === 'NotFoundError') fail(e, dt);
    const t1 = performance.now(); // 옵션을 못 알아들은 경우(TypeError 등): 기본 옵션으로 한 번 더
    try { return await md.getDisplayMedia(plain); } catch (e2) { fail(e2, performance.now() - t1); }
  }
}

export async function measureTabAudio({ onStage, signal, seconds = 12, getMediaTime } = {}) {
  const md = navigator.mediaDevices;
  if (!md || !md.getDisplayMedia) throw codeErr('unsupported', '이 브라우저는 화면 소리 공유를 지원하지 않아요. 두드리기로 재 주세요.');
  const AC = window.AudioContext || window.webkitAudioContext;
  const ctx = AC ? new AC() : null;
  ctx?.resume().catch(() => {});
  onStage?.('pick');
  let stream;
  try {
    stream = await requestDisplayAudioStream(md);
  } catch (e) {
    try { ctx?.close(); } catch {}
    throw e;
  }
  const stopAll = () => stream.getTracks().forEach((t) => t.stop());
  try {
    const at = stream.getAudioTracks()[0];
    if (!at) throw codeErr('noaudio', '소리가 공유되지 않았어요. 공유할 때 "탭 오디오 공유"를 켜 주세요.');
    if (!ctx) throw codeErr('unsupported', '이 브라우저는 오디오 분석을 지원하지 않아요.');
    await ctx.resume().catch(() => {});
    const src = ctx.createMediaStreamSource(new MediaStream([at]));
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    const sink = ctx.createGain(); sink.gain.value = 0;
    const chunks = []; let total = 0; const need = Math.round(seconds * ctx.sampleRate);
    const marks = []; // [샘플 위치, 영상 시각]
    await new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(codeErr('aborted', '취소했어요.'));
      const onAbort = () => reject(codeErr('aborted', '취소했어요.'));
      const onEnd = () => reject(codeErr('aborted', '화면 공유가 끝났어요.'));
      signal?.addEventListener('abort', onAbort, { once: true });
      at.addEventListener('ended', onEnd, { once: true });
      const wd = setInterval(() => { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); }, 500);
      proc.onaudioprocess = (e) => {
        const d = e.inputBuffer.getChannelData(0);
        if (getMediaTime) { try { const mt = getMediaTime(); if (Number.isFinite(mt)) marks.push([total, mt, e.playbackTime]); } catch {} }
        chunks.push(new Float32Array(d)); total += d.length;
        onStage?.('listening', { progress: Math.min(1, total / need) });
        if (total >= need) resolve();
      };
      src.connect(proc); proc.connect(sink); sink.connect(ctx.destination);
      // cleanup registered via finally below
      ctx._cleanupMeasure = () => { clearInterval(wd); signal?.removeEventListener('abort', onAbort); at.removeEventListener('ended', onEnd); };
    }).finally(() => { try { ctx._cleanupMeasure?.(); delete ctx._cleanupMeasure; } catch {} try { proc.disconnect(); src.disconnect(); } catch {} });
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
        const toVideo = (c) => { const spb = 60 / c.bpm; const mt = fit.b + fit.a * c.firstBeat; return { ...c, firstBeat: Math.round((((mt % spb) + spb) % spb) * 1000) / 1000 }; };
        out.firstBeat = toVideo(r).firstBeat;
        out.beats = r.beats?.map(toVideo); out.choices = r.choices?.map(toVideo) || null;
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
export async function scanYouTubeAudio({ player, lengthSec = 0, rate = 2, onStage, signal, simpleShare = false } = {}) {
  const md = navigator.mediaDevices;
  if (!md || !md.getDisplayMedia) throw codeErr('unsupported', '이 브라우저는 화면 소리 공유를 지원하지 않아요. 두드리기로 재 주세요.');
  if (!player) throw codeErr('noplayer', '유튜브 플레이어가 아직 준비되지 않았어요.');
  const dur = lengthSec || Math.round(player.getDuration?.() || 0);
  if (!(dur > 5)) throw codeErr('nolength', '영상 길이를 아직 모르겠어요. 잠시 뒤 다시 해 주세요.');
  const pickRate = (rates, target) => {
    const list = Array.isArray(rates) && rates.length ? rates : [1];
    return list.includes(target) ? target : Math.max(...list.filter((x) => x <= target), 1);
  };
  let r = pickRate(player.getAvailablePlaybackRates?.(), rate);
  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx = AC ? new AC() : null;
  ctx?.resume().catch(() => {});
  onStage?.('pick');
  let stream;
  try {
    stream = await requestDisplayAudioStream(md, { simple: simpleShare });
  } catch (e) {
    try { ctx?.close(); } catch {}
    throw e;
  }
  const stopAll = () => stream.getTracks().forEach((t) => t.stop());
  try {
    const at = stream.getAudioTracks()[0];
    if (!at) throw codeErr('noaudio', '소리가 공유되지 않았어요. 공유할 때 "탭 오디오 공유"를 켜 주세요.');
    if (!ctx) throw codeErr('unsupported', '이 브라우저는 오디오 분석을 지원하지 않아요.');
    await ctx.resume().catch(() => {});
    const sr = ctx.sampleRate;
    const src = ctx.createMediaStreamSource(new MediaStream([at]));
    const BUF = 1024;
    const proc = ctx.createScriptProcessor(BUF, 1, 1);
    const sink = ctx.createGain(); sink.gain.value = 0;
    const chunks = []; let total = 0;
    const marks = []; // [캡처 시각(초), 영상 시각(초)] — 영상 시각 값이 새로 바뀐 순간만(오래된 값 제외)
    let lastMt = -1; let maxMt = 0; let sawPlaying = false; let rateApplied = false; let actualRate = r;
    let playingSec = 0; let livePeak = 0;
    try {
      if (player.isMuted?.()) player.unMute?.();
      if (player.getVolume?.() === 0) player.setVolume?.(100);
      player.seekTo(0, true);
      player.setPlaybackRate(r);
      player.playVideo();
    } catch {}
    onStage?.('starting', { duration: dur, rate: r });
    await new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(codeErr('aborted', '취소했어요.'));
      let settled = false;
      const doneRes = (v) => { if (!settled) { settled = true; resolve(v); } };
      const doneRej = (e) => { if (!settled) { settled = true; reject(e); } };
      const onAbort = () => doneRej(codeErr('aborted', '취소했어요.'));
      const onEnded = () => {
        if (sawPlaying && maxMt >= dur - 2) doneRes('ended-share');
        else doneRej(codeErr('ended-share', '화면 공유가 중간에 끝났어요. 끝까지 공유를 유지해 주세요.'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      at.addEventListener('ended', onEnded, { once: true });
      let lastProgressMs = performance.now();
      const wd = setInterval(() => {
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        let st = -1;
        try { st = player.getPlayerState(); } catch {}
        if (st === 1 && playingSec > 8 && livePeak < 0.0002) {
          doneRej(codeErr('silent', '소리가 들리지 않았어요. "탭 오디오 공유"를 켜고 유튜브 음소거를 해제해 주세요.'));
          return;
        }
        if (performance.now() - lastProgressMs > 25000) {
          doneRej(codeErr('stalled', '영상이 재생되지 않고 있어요. 유튜브 영상이 재생 중인지 확인한 뒤 다시 해 주세요.'));
        }
      }, 500);
      proc.onaudioprocess = (e) => {
        const d = e.inputBuffer.getChannelData(0);
        chunks.push(new Float32Array(d)); total += d.length;
        for (let i = 0; i < d.length; i += 16) { const v = Math.abs(d[i]); if (v > livePeak) livePeak = v; }
        let mt = NaN; let st = -1;
        try { mt = player.getCurrentTime(); st = player.getPlayerState(); } catch {}
        if (st === 1) {
          if (!sawPlaying) {
            sawPlaying = true;
            lastProgressMs = performance.now();
          }
          if (!rateApplied) {
            rateApplied = true;
            try {
              r = pickRate(player.getAvailablePlaybackRates?.(), rate);
              player.setPlaybackRate?.(r);
              actualRate = Number(player.getPlaybackRate?.()) || r;
            } catch {}
          }
          playingSec += d.length / sr;
          if (Number.isFinite(mt)) {
            if (mt < lastMt - 1) { marks.length = 0; maxMt = 0; lastMt = -1; }
            if (mt !== lastMt) {
              marks.push([total / sr, mt]);
              lastMt = mt;
              if (mt > maxMt) { maxMt = mt; lastProgressMs = performance.now(); }
            }
          }
          onStage?.('listening', { progress: Math.min(1, maxMt / dur), mediaTime: maxMt, duration: dur, rate: actualRate });
        }
        if (sawPlaying && maxMt > 1 && (st === 0 || maxMt >= dur - 0.4)) doneRes('ended');
      };
      src.connect(proc); proc.connect(sink); sink.connect(ctx.destination);
      ctx._cleanupScan = () => { clearInterval(wd); signal?.removeEventListener('abort', onAbort); at.removeEventListener('ended', onEnded); };
    }).finally(() => {
      try { ctx._cleanupScan?.(); delete ctx._cleanupScan; } catch {}
      try { proc.disconnect(); src.disconnect(); } catch {}
      try { player.pauseVideo(); player.setPlaybackRate(1); player.seekTo(0, true); } catch {}
    });
    onStage?.('analyzing');
    const mono = new Float32Array(total); let off = 0; for (const c of chunks) { mono.set(c, off); off += c.length; }
    let peak = 0; for (let i = 0; i < mono.length; i += 7) peak = Math.max(peak, Math.abs(mono[i]));
    if (peak < 0.005) throw codeErr('silent', '소리가 들리지 않았어요. "탭 오디오 공유"를 켜고 다시 해 주세요.');
    if (marks.length < 8) throw codeErr('nomarks', '영상 재생을 따라가지 못했어요. 다시 해 주세요.');
    await new Promise((res) => setTimeout(res, 0));
    const capEnv = onsetEnvelope(mono, sr);
    const map = buildCaptureMap(marks, actualRate || r);
    // 영상 시각 기준 엔벨로프로 다시 맞춤(200프레임/초)
    const R = 200; const n = Math.ceil(dur * R);
    const data = new Float32Array(n); const melodyData = new Float32Array(n); const pitch = new Float32Array(n);
    const kick = new Float32Array(n); const snare = new Float32Array(n); const hat = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const c = map(i / R); if (c == null) continue;
      const fx = (c - capEnv.t0) * capEnv.rate; const fi = Math.floor(fx);
      if (fi < 0 || fi + 1 >= capEnv.data.length) continue;
      data[i] = Math.max(capEnv.data[fi], capEnv.data[fi + 1]);
      if (capEnv.melodyData) melodyData[i] = Math.max(capEnv.melodyData[fi], capEnv.melodyData[fi + 1]);
      pitch[i] = capEnv.pitch[Math.round(fx)] || 0;
      kick[i] = Math.max(capEnv.kick[fi], capEnv.kick[fi + 1]); snare[i] = Math.max(capEnv.snare[fi], capEnv.snare[fi + 1]); hat[i] = Math.max(capEnv.hat[fi], capEnv.hat[fi + 1]);
    }
    // 캡처 처리 지연(시험에서 일정하게 +25ms 늦음)을 보정
    const env = { data, melodyData, rate: R, t0: -0.025, pitch, kick, snare, hat };
    const a = analyzeEnvelope(env, dur);
    const out = { bpm: a.bpm, firstBeat: a.firstBeat, confidence: a.confidence, candidates: a.candidates, beats: a.beats, choices: a.choices, lengthSec: dur, env, scanRate: actualRate || r };
    onStage?.('done', out);
    return out;
  } finally { stopAll(); try { ctx?.close(); } catch {} }
}

// 영상 시각 → 캡처 시각 함수. 연속 재생 구간마다 직선 맞춤(영상 시각 보고가 늦게 오는 오차를 평균으로 줄임)
function buildCaptureMap(marks, rate) {
  if (!marks || !marks.length) return () => null;
  const segs = []; let cur = [marks[0]];
  for (let i = 1; i < marks.length; i++) {
    const [c0, m0] = marks[i - 1]; const [c1, m1] = marks[i];
    const sl = (m1 - m0) / Math.max(1e-6, c1 - c0);
    if (m1 < m0 || (c1 - c0 > 1.5) || (c1 - c0 > 0.3 && (sl < rate * 0.3 || sl > rate * 3.0))) { segs.push(cur); cur = []; }
    cur.push(marks[i]);
  }
  segs.push(cur);
  let fits = segs.filter((s) => s.length >= 3).map((s) => {
    const f = linfit(s.map((m) => m[1]), s.map((m) => m[0])); // 캡처 = a*영상 + b
    return f ? { a: f.a, b: f.b, m0: s[0][1], m1: s[s.length - 1][1] } : null;
  }).filter(Boolean);
  if (!fits.length && marks.length >= 2) {
    const f = linfit(marks.map((m) => m[1]), marks.map((m) => m[0]));
    if (f && f.a > 0) fits = [{ a: f.a, b: f.b, m0: marks[0][1], m1: marks[marks.length - 1][1] }];
  }
  return (m) => {
    let best = null; let bd = Infinity;
    for (const f of fits) { const d = m < f.m0 ? f.m0 - m : m > f.m1 ? m - f.m1 : 0; if (d < bd) { bd = d; best = f; } }
    if (!best || bd > 1.0) return null;
    return best.a * m + best.b;
  };
}
