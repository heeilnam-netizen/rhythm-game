#!/usr/bin/env python3
"""처리 결과 점검용 시트: 투명 이미지(회색 체크 배경) / 기준점 / 머리 마스크(빨강) / 염색 미리보기.
python3 tools/assets/preview_chars.py out.png [name ...] [--crop] [--color=#ff7eb6]
염색 방식은 src/char/hair.js 와 같은 '밝기 기반 그라디언트 맵'을 numpy로 재현한 것."""
import json, os, re, sys
import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(ROOT, 'assets', 'char', 'v5')


def meta():
    s = open(os.path.join(ROOT, 'src', 'char', 'charmeta.js')).read()
    return json.loads(re.search(r'CHAR_META = (\{.*\});', s).group(1))


def hexrgb(h):
    h = h.lstrip('#'); return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], np.float32)


def dye(rgba, mask, color, strength=1.0):
    """hair.js dyeHair()와 같은 수식: 밝기 L → 어두운 톤(색*0.22) ~ 밝은 톤(색과 흰색 사이) 그라디언트, 원래 밝기 대비 유지."""
    a = rgba.astype(np.float32)
    L = (0.299 * a[..., 0] + 0.587 * a[..., 1] + 0.114 * a[..., 2]) / 255.
    # 흑발도 보이도록 밝기 끌어올림(감마)
    Lb = np.clip(L, 0, 1) ** 0.55
    c = hexrgb(color) / 255.
    dark = c * 0.18
    light = c * 0.55 + 0.45
    mid = c
    t = Lb[..., None]
    col = np.where(t < 0.5, dark + (mid - dark) * (t / 0.5), mid + (light - mid) * ((t - 0.5) / 0.5))
    m = (mask.astype(np.float32) / 255.)[..., None] * strength
    out = a.copy()
    out[..., :3] = a[..., :3] * (1 - m) + col * 255 * m
    return out.clip(0, 255).astype(np.uint8)


def checker(w, h):
    y, x = np.mgrid[0:h, 0:w]
    c = (((x // 12) + (y // 12)) % 2) * 30 + 70
    return np.dstack([c, c, c + 10]).astype(np.uint8)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    crop = '--crop' in sys.argv
    color = next((a[8:] for a in sys.argv if a.startswith('--color=')), '#ff6fb5')
    out = args[0]
    M = meta()
    names = args[1:] or sorted(M)
    tiles = []
    for n in names:
        im = np.asarray(Image.open(os.path.join(OUT, n + '.webp')).convert('RGBA'))
        mk = np.asarray(Image.open(os.path.join(OUT, 'hair', n + '.webp')).convert('L'))
        H, W = mk.shape
        bg = checker(W, H)
        def comp(rgba):
            al = rgba[..., 3:4] / 255.
            return (rgba[..., :3] * al + bg * (1 - al)).astype(np.uint8)
        a = Image.fromarray(comp(im))
        d = ImageDraw.Draw(a)
        m = M[n]
        for k in ('eyeL', 'eyeR', 'mouth', 'earL', 'earR', 'handL', 'handR', 'headTop'):
            if k in m:
                x, y = m[k][0] * W, m[k][1] * H
                d.ellipse([x - 4, y - 4, x + 4, y + 4], outline=(0, 255, 0), width=2)
        b = comp(im).copy().astype(np.float32)
        b[..., 0] = b[..., 0] * (1 - mk / 255.) + 255 * (mk / 255.)
        b = Image.fromarray(b.astype(np.uint8))
        c = Image.fromarray(comp(dye(im, mk, color)))
        row = [a, b, c]
        if crop:
            f = m['face']; cx = (f[0] + f[2]) / 2 * W; cy = (f[1] + f[3]) / 2 * H
            box = (int(cx - 130), int(cy - 120), int(cx + 130), int(cy + 220))
            row = [r.crop(box).resize((390, 510)) for r in row]
        tiles.append(row)
    tw, th = tiles[0][0].size
    sheet = Image.new('RGB', (tw * 3 * min(2, len(tiles)), th * ((len(tiles) + 1) // 2)), (20, 20, 20))
    for i, row in enumerate(tiles):
        for j, t in enumerate(row):
            sheet.paste(t, (((i % 2) * 3 + j) * tw, (i // 2) * th))
    sheet.save(out)
    print(out, sheet.size)


if __name__ == '__main__':
    main()
