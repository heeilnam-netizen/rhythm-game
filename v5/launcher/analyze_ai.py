# -*- coding: utf-8 -*-
"""방법 C: AI 정밀 분석 → 200Hz JSON (리듬게임 채보용)
- Demucs(htdemucs): 노래·드럼·베이스·나머지를 나눔 → 드럼 노트는 드럼에서, 노래 노트는 목소리에서
- Beat This!: 박 하나하나의 시각과 마디 첫 박
사용: python analyze_ai.py <소리 파일> <결과.json>   /   설치 확인: python analyze_ai.py --check
설치는 프로젝트의 ai/venv (PyTorch·demucs·beat-this). 그래픽카드가 없으면 CPU 로 느리게 돔.
"""
import sys
import os
import json
import base64
import numpy as np

SR = 22050
RATE = 200.0


def decode(path, sr, layout):
    import av
    c = av.open(path)
    rs = av.AudioResampler(format='fltp', layout=layout, rate=sr)
    ch = 2 if layout == 'stereo' else 1
    out = [r.to_ndarray().reshape(ch, -1) for f in c.decode(audio=0) for r in rs.resample(f)]
    if not out:
        raise ValueError('no audio')
    return np.concatenate(out, axis=1).astype(np.float32)


def separate(path, device):
    import torch
    import torchaudio
    from demucs.pretrained import get_model
    from demucs.apply import apply_model
    model = get_model('htdemucs')
    model.eval()
    wav = torch.from_numpy(decode(path, model.samplerate, 'stereo'))
    ref = wav.mean(0)
    mu, sd = ref.mean(), ref.std() + 1e-8
    with torch.no_grad():
        # shifts=0: 무작위 밀기를 쓰지 않아 같은 곡이면 언제나 같은 결과
        out = apply_model(model, ((wav - mu) / sd)[None], device=device, shifts=0, split=True, overlap=0.25, progress=False)[0].cpu()
    out = out * sd
    mono = torchaudio.functional.resample(out.mean(1), model.samplerate, SR).numpy()
    del model
    if device == 'cuda':
        torch.cuda.empty_cache()
    return {n: mono[i] for i, n in enumerate(('drums', 'bass', 'other', 'vocals'))}


def track_beats(mono, device):
    from beat_this.inference import Audio2Beats
    a2b = Audio2Beats(checkpoint_path='final0', device=device, dbn=False)
    beats, downs = a2b(mono, SR)
    return np.asarray(beats, float), np.asarray(downs, float)


N_FFT, HOP = 1024, 128


def spec(y):
    from scipy.signal import stft
    f, _, z = stft(y, fs=SR, nperseg=N_FFT, noverlap=N_FFT - HOP, boundary=None)
    return f, np.abs(z)


def flux(mag, ref, lo=0, hi=None):
    """소리가 새로 시작되는 세기. ref: 곡 전체의 크기 기준(분리하고 남은 잡음이 커지지 않게)"""
    logm = np.log1p(200.0 * mag[lo:hi] / ref)
    d = np.zeros_like(logm)
    d[:, 3:] = np.maximum(0.0, logm[:, 3:] - logm[:, :-3])
    return d.mean(0)


def sharpen(x, k=1.1, sec=0.2):
    w = max(1, int(round(sec * SR / HOP)))
    bg = np.convolve(x, np.ones(2 * w + 1) / (2 * w + 1), mode='same')
    return np.maximum(0.0, x - bg * k)


def pitch_of(f, mag, ref):
    """화음 성분을 더해 음높이(log2 Hz). 소리가 작으면 0"""
    from scipy.ndimage import median_filter
    lo, hi = int(np.searchsorted(f, 110.0)), int(np.searchsorted(f, 1400.0))
    idx = np.arange(lo, hi + 1)
    s = mag[idx].copy()
    for m, c in ((2, 0.7), (3, 0.45), (4, 0.25)):
        ok = idx * m < mag.shape[0]
        s[ok] += c * mag[idx[ok] * m]
    b = s.argmax(0)
    top = mag[lo:hi + 1].max(0)
    p = np.where((top > mag[lo:hi + 1].mean(0) * 2.5) & (top > ref * 0.05), np.log2(f[idx[b]]), 0.0)
    return np.where(p > 0, median_filter(p, size=9), 0.0)


def analyze(path):
    import torch
    device = 'cuda' if torch.cuda.is_available() else 'cpu'
    x = decode(path, SR, 'mono')[0]
    length = len(x) / SR
    if length < 4:
        raise ValueError('Audio too short')
    st = separate(path, device)
    beats, downs = track_beats(x, device)
    n = min([len(x)] + [len(v) for v in st.values()])
    f, mix = spec(x[:n])
    ref = np.percentile(mix.max(0), 95) + 1e-9
    _, dr = spec(st['drums'][:n])
    _, vo = spec(st['vocals'][:n])
    _, ot = spec(st['other'][:n])
    b = lambda hz: int(np.searchsorted(f, hz))
    env = {
        'data': sharpen(flux(mix, ref)),
        'kick': sharpen(flux(dr, ref, b(30), b(150))),
        'snare': sharpen(flux(dr, ref, b(1500), b(6000))),
        'hat': sharpen(flux(dr, ref, b(7000))),
        'melody': sharpen(flux(vo, ref, b(150), b(5000))),
    }
    # 노래가 없는 곳(전주·간주)은 나머지 악기의 멜로디로
    win = int(1.0 * SR / HOP)
    box = np.ones(win) / win
    ev = np.convolve(vo.mean(0), box, mode='same')
    eo = np.convolve(ot.mean(0), box, mode='same')
    sung = ev > max(np.percentile(ev, 90) * 0.12, 1e-9)
    mo = sharpen(flux(ot, ref, b(200), b(5000)))
    env['melody'] = np.where(sung, env['melody'], mo)
    pv = pitch_of(f, vo, np.percentile(vo.max(0), 95) + 1e-9)
    po = pitch_of(f, ot, np.percentile(ot.max(0), 95) + 1e-9)
    pitch = np.where(sung, pv, np.where(eo > 0, po, 0.0))
    # 3칸 차이 플럭스의 시각: 창 중심에서 1.5칸 앞 (BIAS 는 원본 타격 시각과 맞춰 정함)
    t_src = (N_FFT / 2 + np.arange(mix.shape[1]) * HOP) / SR - 1.5 * HOP / SR + BIAS
    t_dst = np.arange(int(np.ceil(length * RATE))) / RATE
    enc = lambda a: base64.b64encode(np.asarray(a, np.float32).tobytes()).decode('ascii')
    res = {k + 'B64': enc(np.interp(t_dst, t_src, v, left=0, right=0)) for k, v in env.items()}
    near = np.clip(np.round((t_dst - t_src[0]) / (HOP / SR)).astype(int), 0, len(pitch) - 1)
    res['pitchB64'] = enc(pitch[near])
    res.update(rate=RATE, t0=0.0, lengthSec=round(length, 2), sep='demucs', device=device,
               beats=[round(float(v), 3) for v in beats], downbeats=[round(float(v), 3) for v in downs])
    return res


BIAS = 0.0

if __name__ == '__main__':
    if sys.argv[1] == '--check':
        import torch, demucs, beat_this  # noqa: F401,E401
        print('ok ' + ('cuda' if torch.cuda.is_available() else 'cpu'))
        sys.exit(0)
    r = json.dumps(analyze(sys.argv[1]))
    tmp = sys.argv[2] + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as fp:
        fp.write(r)
    os.replace(tmp, sys.argv[2])  # 다 쓴 뒤에만 결과로 인정(중간에 꺼져도 깨진 결과가 남지 않게)
