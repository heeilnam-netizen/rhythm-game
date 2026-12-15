# -*- coding: utf-8 -*-
"""Method B: Python HPSS (Harmonic-Percussive Source Separation) + Melody Onset & Pitch Extractor.
Outputs compact 200Hz JSON for rhythm-game chart generation.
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

def analyze(path):
    x, sr = decode_mono(path, 22050)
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

    # 2) Percussive + broadband log-spectral flux (for BPM & beat grid)
    log_P = np.log1p(1000.0 * P)
    flux_p = np.maximum(0.0, np.diff(log_P, axis=1, prepend=log_P[:, :1])).mean(axis=0)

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
    src_idx = np.clip(np.round((t_dst - t0) * rate_raw).astype(int), 0, len(pitch) - 1)
    p200 = pitch[src_idx].astype(np.float32)

    return {
        "rate": dst_rate,
        "t0": 0.0,
        "lengthSec": round(length_sec, 2),
        "dataB64": base64.b64encode(d200.tobytes()).decode('ascii'),
        "melodyB64": base64.b64encode(m200.tobytes()).decode('ascii'),
        "pitchB64": base64.b64encode(p200.tobytes()).decode('ascii'),
    }

if __name__ == "__main__":
    res = analyze(sys.argv[1])
    sys.stdout.write(json.dumps(res))
