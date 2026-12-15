# 시험용 합성 WAV 만들기: python3 tests/engine/genwav.py out/engine/media
# 빠르기(BPM)·첫 박을 알고 있는 파일을 스타일 3가지로 만든다.
#  dance: 매 박 킥 + 2·4박 스네어 + 8분 하이햇
#  rock : 1·3박 킥(+엇박 킥) + 2·4박 스네어 + 8분 하이햇 + 가끔 16분
#  music: dance 에 패드·베이스·멜로디·잡음을 섞음
import numpy as np, wave, json, sys, os
out = sys.argv[1] if len(sys.argv) > 1 else 'out/engine/media'
os.makedirs(out, exist_ok=True)
sr = 44100
def make(bpm, first, dur, style, seed=0):
    rng = np.random.default_rng(seed)
    n = int(sr * dur); x = np.zeros(n); spb = 60 / bpm
    t = np.arange(int(sr * 0.3)) / sr
    kick = np.sin(2 * np.pi * (50 + 100 * np.exp(-t * 30)) * t) * np.exp(-t * 12)
    hat = rng.standard_normal(int(sr * 0.05)) * np.exp(-np.arange(int(sr * 0.05)) / sr * 80) * 0.25
    snare = rng.standard_normal(int(sr * 0.15)) * np.exp(-np.arange(int(sr * 0.15)) / sr * 25) * 0.5
    def add(sig, at, g=1.0):
        j = int(round(at * sr)); e = min(n, j + len(sig))
        if 0 <= j < n: x[j:e] += g * sig[:e - j]
    b = first; k = 0; beats = []
    while b < dur - 0.4:
        beats.append(b)
        if style == 'rock':
            if k % 4 in (0, 2): add(kick, b, 0.9)
            if k % 4 == 2 and rng.random() < 0.5: add(kick, b + spb * 0.5, 0.6)
            if rng.random() < 0.3: add(hat, b + spb * 0.25, 0.5)
        else:
            add(kick, b, 0.9)
        if k % 4 in (1, 3): add(snare, b, 0.8)
        add(hat, b + spb / 2); add(hat, b, 0.6)
        if style == 'music':
            f = [110, 87.3, 130.8, 98][(k // 4) % 4]
            tt = np.arange(int(sr * spb)) / sr
            add(0.18 * np.sign(np.sin(2 * np.pi * f * tt)) * np.exp(-tt * 3), b)
            if rng.random() < 0.5:
                m = int(sr * spb * 0.5)
                add(0.12 * np.sin(2 * np.pi * f * 4 * tt[:m]) * np.exp(-tt[:m] * 6), b + spb * 0.75)
        b += spb; k += 1
    if style == 'music': x += 0.02 * rng.standard_normal(n)
    x /= np.max(np.abs(x)) * 1.05
    return (np.stack([x, x], 1) * 32767).astype(np.int16), beats
cases = []
rng = np.random.default_rng(7)
for bpm in (90, 120, 128, 150, 174):
    for style in ('dance', 'rock', 'music'):
        cases.append((bpm, round(float(rng.uniform(0.05, 2.4)), 3), style))
meta = {}
for bpm, first, style in cases:
    d, beats = make(bpm, first, 45, style, seed=bpm + len(style))
    name = f"s_{bpm}_{style}.wav"
    w = wave.open(os.path.join(out, name), 'wb'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(sr); w.writeframes(d.tobytes()); w.close()
    meta[name] = {'bpm': bpm, 'first': first, 'style': style}
# 박자가 없는 소리(신뢰도가 낮아야 함)
noise = np.random.default_rng(1).standard_normal(sr * 30) * 0.2
w = wave.open(os.path.join(out, 'n_noise.wav'), 'wb'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(sr)
w.writeframes((np.stack([noise, noise], 1) * 32767).astype(np.int16).tobytes()); w.close()
meta['n_noise.wav'] = {'bpm': 0, 'first': 0, 'style': 'noise'}
# 불규칙한 타격(박자 없음)
irr = np.zeros(sr * 30); t = 0.3; r = np.random.default_rng(3)
tk = np.arange(int(sr * 0.2)) / sr; hit = np.sin(2 * np.pi * 180 * tk) * np.exp(-tk * 20)
while t < 29.5:
    j = int(t * sr); irr[j:j + len(hit)] += hit; t += r.uniform(0.15, 0.9)
irr /= np.max(np.abs(irr)) * 1.05
w = wave.open(os.path.join(out, 'n_random.wav'), 'wb'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(sr)
w.writeframes((np.stack([irr, irr], 1) * 32767).astype(np.int16).tobytes()); w.close()
meta['n_random.wav'] = {'bpm': 0, 'first': 0, 'style': 'random'}
json.dump(meta, open(os.path.join(out, 'meta.json'), 'w'), indent=1)
print(len(meta), 'files ->', out)
