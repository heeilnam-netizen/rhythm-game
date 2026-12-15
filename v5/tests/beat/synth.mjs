// 라이브 영상 흉내 음원 합성: [관객 함성 intro] [음악(드럼·베이스·보컬 멜로디)] [환호·비명·박수·MC 말소리 outro]
export function synthLive({ sr = 44100, bpm = 146, intro = 6, music = 50, outro = 18, seed = 7, firstBeatInMusic = 0.12, crowdUnder = 0.04, breakdown = null, structured = false } = {}) {
  let s = seed >>> 0; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const total = intro + music + outro; const n = Math.round(total * sr); const x = new Float32Array(n);
  const spb = 60 / bpm; const m0 = intro + firstBeatInMusic; const m1 = intro + music;
  const add = (t, dur, fn) => { const a = Math.round(t * sr), b = Math.min(n, a + Math.round(dur * sr)); for (let i = a; i < b; i++) x[i] += fn((i - a) / sr); };
  const truth = { kicks: [], snares: [], hats: [], melody: [], bars: [], musicStart: m0, musicEnd: m1, bpm, firstBeat: m0 };
  // 관객 소리(배경): 분홍 비슷한 잡음 + 느린 크기 변화
  let b0 = 0, b1 = 0, b2 = 0;
  const crowdLevel = (t) => (t < intro ? 0.22 : t < m1 ? crowdUnder : 0.30) * (0.7 + 0.3 * Math.sin(t * 1.3 + Math.sin(t * 0.37) * 2));
  for (let i = 0; i < n; i++) { const w = rnd() * 2 - 1; b0 = 0.997 * b0 + w * 0.03; b1 = 0.96 * b1 + w * 0.1; b2 = 0.5 * b2 + w * 0.4; x[i] += (b0 + b1 + b2) * crowdLevel(i / sr); }
  // 비명(높은 음 미끄러짐) — intro·outro 에 무작위
  const scream = (t) => { const f0 = 900 + rnd() * 700, f1 = f0 * (1.1 + rnd() * 0.4), d = 0.5 + rnd() * 1.2, a = 0.08 + rnd() * 0.1; let ph = 0; add(t, d, (u) => { const f = f0 + (f1 - f0) * (u / d) + 25 * Math.sin(u * 38); ph += 2 * Math.PI * f / sr; const env = Math.min(1, u / 0.08) * Math.min(1, (d - u) / 0.2); return a * env * (Math.sin(ph) + 0.4 * Math.sin(2 * ph)); }); };
  for (let t = 0.3; t < intro - 0.5; t += 0.4 + rnd() * 1.2) scream(t);
  for (let t = m1 + 0.4; t < total - 1; t += 0.25 + rnd() * 0.8) scream(t);
  // 박수(무작위, 박자 없음) — outro
  for (let t = m1 + 0.2; t < total - 0.5; t += 0.03 + rnd() * 0.09) add(t, 0.02, (u) => (rnd() * 2 - 1) * 0.05 * Math.exp(-u * 300));
  // MC 말소리(포먼트 흉내) — outro 뒤쪽
  for (let t = m1 + 7; t < total - 1.5; t += 0.18 + rnd() * 0.12) { const f = 120 + rnd() * 60, d = 0.12 + rnd() * 0.1; let ph = 0; add(t, d, (u) => { ph += 2 * Math.PI * f / sr; return 0.12 * Math.sin(Math.PI * u / d) * (Math.sin(ph) + 0.5 * Math.sin(3 * ph) + 0.3 * Math.sin(5 * ph)); }); }
  // 음악
  const kick = (t) => { truth.kicks.push(t); let ph = 0; add(t, 0.25, (u) => { const f = 50 + 110 * Math.exp(-u * 30); ph += 2 * Math.PI * f / sr; return 0.9 * Math.exp(-u * 12) * Math.sin(ph); }); };
  const snare = (t) => { truth.snares.push(t); add(t, 0.2, (u) => 0.45 * Math.exp(-u * 22) * ((rnd() * 2 - 1) * 0.8 + 0.4 * Math.sin(2 * Math.PI * 190 * u))); };
  let hp1 = 0, hp2 = 0; const hat = (t) => truth.hats.push(t) && add(t, 0.05, (u) => { const w = rnd() * 2 - 1; const d1 = w - hp1; hp1 = w; const d2 = d1 - hp2; hp2 = d1; return 0.1 * Math.exp(-u * 90) * d2; }); // 고역 잡음(실제 하이햇처럼 5kHz 위)
  const tone = (t, f, d, a, harm) => { let ph = 0; add(t, d, (u) => { ph += 2 * Math.PI * f * (1 + 0.006 * Math.sin(u * 33)) / sr; const e = Math.min(1, u / 0.015) * Math.min(1, (d - u) / 0.05); let v = 0; harm.forEach((h, k) => v += h * Math.sin((k + 1) * ph)); return a * e * v; }); };
  const scale = [0, 2, 4, 5, 7, 9, 11, 12, 14]; const midi = (m) => 440 * 2 ** ((m - 69) / 12);
  // structured: 4마디 악절 A/B 가 반복(A A B B A B …). 악절마다 정해진 멜로디(긴 음 포함)·드럼 변형
  const phrases = {};
  const phraseOf = (beat) => { const ph = Math.floor(beat / 16); return 'AABBAB'[ph % 6]; };
  const mkPhrase = (id) => { const out = []; for (let b = 0; b < 16; b++) { const evs = []; const r = () => rnd();
    if (b % 4 === 3 && r() < 0.6) evs.push({ off: 0, m: 64 + scale[Math.floor(r() * scale.length)], dur: 1.6 });
    else for (const off of [0, 0.5, 0.75]) if (r() < 0.6) evs.push({ off, m: 64 + scale[Math.floor(r() * scale.length)] + (id === 'B' ? 5 : 0), dur: off === 0 && r() < 0.25 ? 0.95 : 0.4 });
    out.push(evs); } return out; };
  let beat = 0;
  for (let t = m0; t < m1 - 0.05; t += spb, beat++) {
    if (beat % 4 === 0) truth.bars.push({ t, id: structured ? phraseOf(beat) + ((beat >> 2) % 4) : null });
    const bar = beat % 4;
    const bd = breakdown && t >= intro + breakdown[0] && t < intro + breakdown[1];
    if (!bd) { if (bar === 0 || bar === 2) kick(t);
    if (bar === 1 || bar === 3) snare(t);
    if (bar === 3 && rnd() < 0.5) kick(t + spb / 2);
    hat(t); hat(t + spb / 2); }
    tone(t, midi(36 + [0, 0, 5, 7][(beat >> 2) % 4]), spb * 0.9, 0.25, [1, 0.5, 0.2]);
    // 보컬 멜로디: 8분/16분 위치, 쉼 포함
    if (structured) { const id = phraseOf(beat); phrases[id] = phrases[id] || mkPhrase(id);
      for (const e of phrases[id][beat % 16]) { const tt = t + e.off * spb; truth.melody.push({ t: tt, m: e.m, dur: e.dur * spb }); tone(tt, midi(e.m), e.dur * spb, 0.16, [1, 0.6, 0.35, 0.2, 0.1]); }
      continue; }
    for (const off of [0, 0.5, 0.75]) { if (rnd() < 0.62) { const m = 64 + scale[Math.floor(rnd() * scale.length)]; const tt = t + off * spb; truth.melody.push({ t: tt, m }); tone(tt, midi(m), spb * 0.45, 0.16, [1, 0.6, 0.35, 0.2, 0.1]); } }
  }
  let pk = 0; for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(x[i])); for (let i = 0; i < n; i++) x[i] /= pk * 1.05;
  return { x, sr, truth, total };
}
