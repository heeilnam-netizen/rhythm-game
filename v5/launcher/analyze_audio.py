# -*- coding: utf-8 -*-
"""Method B: 악기 분리 + 멜로디 시작·음높이 추출 → 200Hz JSON (리듬게임 채보용)
- Demucs 가 설치돼 있으면(pip install demucs) 진짜 보컬/드럼 분리: 보컬 트랙으로 음높이·노래 시작,
  드럼 트랙으로 킥·스네어·하이햇. (처음 한 번 모델을 내려받고, 곡당 1~3분 걸림)
- 없거나 실패하면 예전 HPSS(화음/타악 나누기)로 바로 분석.
"""
import sys
import json
import base64
import numpy as np
import av
from scipy.signal import stft
from scipy.ndimage import median_filter

def decode_mono(path, target_sr=22050):
    container = av.open(path)
    resampler = av.AudioResampler(format='fltp', layout='mono', rate=target_sr)
    chunks = []
    for frame in container.decode(audio=0):
        for rf in resampler.resample(frame):
            chunks.append(rf.to_ndarray().reshape(-1))
    if not chunks:
        return np.zeros(0, dtype=np.float32), target_sr
    return np.concatenate(chunks).astype(np.float32), target_sr

def decode_stereo(path, target_sr):
    container = av.open(path)
    resampler = av.AudioResampler(format='fltp', layout='stereo', rate=target_sr)
    chunks = []
    for frame in container.decode(audio=0):
        for rf in resampler.resample(frame):
            chunks.append(rf.to_ndarray().reshape(2, -1))
    if not chunks:
        return None
    return np.concatenate(chunks, axis=1).astype(np.float32)


def separate_demucs(path, sr_out):
    """Demucs 로 보컬·드럼 분리. 없으면 None (HPSS 로 대신)."""
    try:
        import torch
        from demucs.pretrained import get_model
        from demucs.apply import apply_model
    except Exception:
        return None
    try:
        model = get_model('htdemucs')
        model.eval()
        wav = decode_stereo(path, model.samplerate)
        if wav is None:
            return None
        wav = torch.from_numpy(wav)
        ref = wav.mean(0)
        mu, sd = ref.mean(), ref.std() + 1e-8
        with torch.no_grad():
            out = apply_model(model, ((wav - mu) / sd)[None], device='cpu', split=True, overlap=0.25, progress=False)[0]
        out = out * sd + mu
        stems = {}
        for name in ('vocals', 'drums'):
            if name not in model.sources:
                return None
            y = out[model.sources.index(name)].mean(0).numpy()
            # 22050Hz 로 줄이기(간단한 선형 보간; 분석용이라 충분)
            n = int(len(y) * sr_out / model.samplerate)
            stems[name] = np.interp(np.arange(n) * (model.samplerate / sr_out), np.arange(len(y)), y).astype(np.float32)
        return stems
    except Exception as e:  # 모델 내려받기 실패 등
        sys.stderr.write('demucs failed: %r\n' % (e,))
        return None


def analyze(path):
    x, sr = decode_mono(path, 22050)
    stems = separate_demucs(path, sr)
    length_sec = len(x) / sr
    if len(x) < sr * 4:
        raise ValueError("Audio too short")

    n_fft = 2048
    hop = 256
    f, t, Z = stft(x, fs=sr, nperseg=n_fft, noverlap=n_fft - hop, boundary=None)
    S = np.abs(Z)  # shape: (freq_bins, frames)

    # 1) 2D HPSS: Harmonic (sustained across time) vs Percussive (vertical across freq)
    H_med = median_filter(S, size=(1, 15))
    P_med = median_filter(S, size=(15, 1))
    mask_h = (H_med ** 2) / (H_med ** 2 + P_med ** 2 + 1e-12)
    H = S * mask_h
    P = S * (1.0 - mask_h)
    sep = 'hpss'
    if stems is not None:
        # 진짜 분리: 보컬 트랙(화음 성분만) → 음높이·노래 시작, 드럼 트랙 → 킥·스네어·하이햇
        def spec(y):
            m = min(len(y), len(x))
            y = np.pad(y[:m], (0, len(x) - m))
            _, _, Zy = stft(y, fs=sr, nperseg=n_fft, noverlap=n_fft - hop, boundary=None)
            return np.abs(Zy)[:, :S.shape[1]]
        V = spec(stems['vocals'])
        Dm = spec(stems['drums'])
        if V.shape == S.shape and Dm.shape == S.shape:
            Vh = median_filter(V, size=(1, 9))
            H = np.minimum(V, Vh * 1.5)  # 보컬의 이어지는 음 성분
            P = Dm
            sep = 'demucs'

    # 2) Percussive + broadband log-spectral flux (for BPM & beat grid) + kick/snare/hat bands
    log_P = np.log1p(1000.0 * P)
    diff_p = np.maximum(0.0, np.diff(log_P, axis=1, prepend=log_P[:, :1]))
    flux_p = diff_p.mean(axis=0)
    kick_mask = (f >= 30.0) & (f <= 140.0)
    snare_mask = (f >= 1500.0) & (f <= 6000.0)
    hat_mask = f >= 7000.0
    flux_kick = diff_p[kick_mask, :].mean(axis=0) if np.any(kick_mask) else flux_p
    flux_snare = diff_p[snare_mask, :].mean(axis=0) if np.any(snare_mask) else flux_p
    flux_hat = diff_p[hat_mask, :].mean(axis=0) if np.any(hat_mask) else flux_p

    # 3) Harmonic melody-band (200Hz - 4500Hz) flux
    mel_mask = (f >= 200.0) & (f <= 4500.0)
    log_H = np.log1p(1000.0 * H[mel_mask, :])
    flux_h = np.maximum(0.0, np.diff(log_H, axis=1, prepend=log_H[:, :1])).mean(axis=0)

    # Subtract local moving average (0.25s)
    rate_raw = sr / hop
    w = max(1, int(round(rate_raw * 0.25)))
    kernel = np.ones(2 * w + 1) / (2 * w + 1)
    bg_p = np.convolve(flux_p, kernel, mode='same')
    bg_h = np.convolve(flux_h, kernel, mode='same')
    env_p = np.maximum(0.0, flux_p - bg_p * 1.1)
    env_h = np.maximum(0.0, flux_h - bg_h * 1.05)
    env_kick = np.maximum(0.0, flux_kick - np.convolve(flux_kick, kernel, mode='same') * 1.1)
    env_snare = np.maximum(0.0, flux_snare - np.convolve(flux_snare, kernel, mode='same') * 1.1)
    env_hat = np.maximum(0.0, flux_hat - np.convolve(flux_hat, kernel, mode='same') * 1.1)

    # 4) Harmonic-Summation pitch on pure Harmonic spectrogram H (110Hz - 2800Hz)
    p_lo = int(np.searchsorted(f, 110.0))
    p_hi = int(np.searchsorted(f, 2800.0))
    h_max = min(H.shape[0] - 1, int(np.searchsorted(f, 5600.0)))
    freq_w = np.where(f[p_lo:p_hi+1] < 190.0, 0.55, np.where(f[p_lo:p_hi+1] <= 950.0, 1.15, 0.85))
    pitch = np.zeros(H.shape[1], dtype=np.float32)
    mean_h = H[p_lo:p_hi+1, :].mean(axis=0) + 1e-9

    idx = np.arange(p_lo, p_hi + 1)
    scores = H[idx, :] * freq_w[:, None]
    for mult, coef in [(2, 0.7), (3, 0.45), (4, 0.25)]:
        valid = (idx * mult) <= h_max
        scores[valid, :] += coef * H[idx[valid] * mult, :] * freq_w[valid, None]

    best_rel = np.argmax(scores, axis=0)
    best_bin = p_lo + best_rel
    best_mag = H[best_bin, np.arange(H.shape[1])]
    tonal = best_mag > (mean_h * 1.6)
    pitch[tonal] = np.log2(f[best_bin[tonal]])
    # 5-frame median filter on non-zero pitches
    pitch_smooth = median_filter(pitch, size=5)
    pitch = np.where(pitch > 0, pitch_smooth, 0.0).astype(np.float32)

    # Add pitch-transition salience to melody envelope
    dp = np.abs(np.diff(pitch, prepend=pitch[:1]))
    trans = (pitch > 0) & (np.roll(pitch, 1) > 0) & (dp >= 0.055)
    env_h[trans] += bg_h[trans] * 0.9 + 0.05

    # Resample to 200Hz to match JS analyzeEnvelope / buildCustomChart
    dst_rate = 200.0
    n_dst = int(np.ceil(length_sec * dst_rate))
    t_dst = np.arange(n_dst) / dst_rate
    t0 = (n_fft / 2.0 - hop) / sr + 0.014
    t_src = t0 + np.arange(len(env_p)) / rate_raw

    d200 = np.interp(t_dst, t_src, env_p, left=0.0, right=0.0).astype(np.float32)
    m200 = np.interp(t_dst, t_src, env_h, left=0.0, right=0.0).astype(np.float32)
    k200 = np.interp(t_dst, t_src, env_kick, left=0.0, right=0.0).astype(np.float32)
    s200 = np.interp(t_dst, t_src, env_snare, left=0.0, right=0.0).astype(np.float32)
    h200 = np.interp(t_dst, t_src, env_hat, left=0.0, right=0.0).astype(np.float32)
    src_idx = np.clip(np.round((t_dst - t0) * rate_raw).astype(int), 0, len(pitch) - 1)
    p200 = pitch[src_idx].astype(np.float32)

    return {
        "rate": dst_rate,
        "t0": 0.0,
        "lengthSec": round(length_sec, 2),
        "dataB64": base64.b64encode(d200.tobytes()).decode('ascii'),
        "melodyB64": base64.b64encode(m200.tobytes()).decode('ascii'),
        "pitchB64": base64.b64encode(p200.tobytes()).decode('ascii'),
        "kickB64": base64.b64encode(k200.tobytes()).decode('ascii'),
        "snareB64": base64.b64encode(s200.tobytes()).decode('ascii'),
        "hatB64": base64.b64encode(h200.tobytes()).decode('ascii'),
        "sep": sep,
    }

if __name__ == "__main__":
    res = analyze(sys.argv[1])
    out_json = json.dumps(res)
    if len(sys.argv) > 2:
        with open(sys.argv[2], "w", encoding="utf-8") as fp:
            fp.write(out_json)
    else:
        sys.stdout.write(out_json)
