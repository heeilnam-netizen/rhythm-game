#!/usr/bin/env python3
"""캐릭터 이미지 처리 (v5 캐릭터 팀).

원본(tools/assets/originals/idol-<id>-<variant>.webp, v4에서 가져온 42장)을
  1) 배경 제거(투명)  - 기본 3표정은 원래 투명, 의상 4종은 보라 커튼 배경 → rembg(isnet) + 커튼색 키
  2) 같은 캔버스(540x900)·같은 기준선(발끝 y=880, 머리끝~발끝 840px, 얼굴 중심 x=270)으로 정렬
  3) webp(q=82) 저장 → assets/char/v5/<id>-<variant>.webp
  4) 머리카락 마스크(mediapipe selfie multiclass, 얼굴 근처는 고해상도 크롭으로 다시 추론 후 합침)
     → assets/char/v5/hair/<id>-<variant>.webp (회색조, 흰색=머리)
  5) 얼굴·눈·입·귀·손·머리 기준점 → src/char/charmeta.js (캔버스 0~1 좌표)
사용: python3 tools/assets/build_chars.py [--only ari-cheer,...] [--sheet out.png]
필요: pip install rembg pillow numpy scipy mediapipe onnxruntime
모델: tools/assets/.models/ 에 selfie_multiclass_256x256.tflite, face_landmarker.task, pose_landmarker_full.task
      (없으면 storage.googleapis.com/mediapipe-models 에서 내려받음). rembg 모델은 ~/.u2net.
"""
import json, os, sys, urllib.request
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage as ndi

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
ORIG = os.path.join(HERE, 'originals')
OUT = os.path.join(ROOT, 'assets', 'char', 'v5')
CACHE = os.path.join(HERE, '.cache')
MODELS = os.path.join(HERE, '.models')
META_JS = os.path.join(ROOT, 'src', 'char', 'charmeta.js')

IDS = ['ari', 'miru', 'sera', 'haru', 'jun', 'teo']
BASE = ['neutral', 'happy', 'sad']
OUTFITS = ['cheer', 'dress', 'jacket', 'holo']
CW, CH = 540, 900          # 캔버스
FEET_Y, PERSON_H, CX = 880, 840, 270
# 커튼색 키를 쓰지 않을 이미지(옷 자체가 보라 계열이라 잘려 나감)
NO_KEY = {f'{i}-holo' for i in IDS}
# 정렬 후 캔버스 좌표로 지우는 영역(원본 생성 이미지의 합성 잔상). mode: 'all' | 'purple'(보라색 픽셀만)
CUTS = {
    'jun-holo': [(0, 120, 178, 620, 'all'), (178, 120, 226, 172, 'all')],
    'jun-cheer': [(0, 470, 196, 640, 'all')],
    'haru-holo': [(240, 600, 300, 880, 'purple'), (380, 120, 540, 900, 'purple')],
}

MODEL_URLS = {
    'selfie_multiclass_256x256.tflite': 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite',
    'face_landmarker.task': 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task',
    'pose_landmarker_full.task': 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task',
}


def model(name):
    p = os.path.join(MODELS, name)
    if not os.path.exists(p):
        os.makedirs(MODELS, exist_ok=True)
        print('download', name)
        urllib.request.urlretrieve(MODEL_URLS[name], p)
    return p


def hsv(a):
    r, g, b = [a[..., i] / 255. for i in range(3)]
    mx = np.max(a[..., :3], -1) / 255.
    mn = np.min(a[..., :3], -1) / 255.
    d = mx - mn + 1e-6
    h = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
    return h, d / (mx + 1e-6), mx


_rembg = None


def cutout(name):
    """원본 → RGBA float 배열(0~255, alpha 0~1)."""
    im = Image.open(os.path.join(ORIG, f'idol-{name}.webp'))
    if im.mode == 'RGBA':
        a = np.asarray(im).astype(np.float32)
        return a[..., :3], a[..., 3] / 255.
    global _rembg
    from rembg import remove, new_session
    if _rembg is None:
        _rembg = new_session('isnet-general-use')
    rgb = im.convert('RGB')
    a = np.asarray(rgb).astype(np.float32)
    al = np.asarray(remove(rgb, session=_rembg, only_mask=True)).astype(np.float32) / 255.
    if name not in NO_KEY:
        h, sa, va = hsv(a)
        cur = (h > 235) & (h < 300) & (sa > 0.22) & (va > 0.12)
        bg = al < 0.5
        lab, _ = ndi.label(cur | bg)
        touch = np.unique(lab[bg]); touch = touch[touch > 0]
        kill = np.isin(lab, touch) & cur
        # 다리 사이처럼 몸에 둘러싸인 커튼 조각: 아주 보라색이고 일정 크기 이상이면 제거
        strong = (h > 250) & (h < 290) & (sa > 0.5) & (va > 0.06) & (va < 0.6)
        lab2, n2 = ndi.label(strong)
        if n2:
            sz = ndi.sum(np.ones_like(al), lab2, range(1, n2 + 1))
            big = np.zeros(n2 + 1, bool); big[1:] = sz > 150
            kill |= big[lab2]
        kill = ndi.binary_dilation(kill, iterations=1) & (cur | strong | (al < 0.9))
        al = al * ~kill
    al = ndi.grey_erosion(al, size=(3, 3))
    al = ndi.gaussian_filter(al, 0.8)
    # 떨어진 작은 조각(커튼 잔여) 제거
    lab, n = ndi.label(al > 0.3)
    if n > 1:
        sizes = ndi.sum(np.ones_like(al), lab, range(1, n + 1))
        keep = np.zeros(n + 1, bool); keep[1 + np.argmax(sizes)] = True
        for k, s in enumerate(sizes):
            if s > 0.02 * sizes.max(): keep[k + 1] = True
        grow = ndi.binary_dilation(keep[lab], iterations=3)
        al = al * grow
    # 가장자리 색 번짐(보라) 줄이기: 반투명 가장자리 픽셀의 채도를 낮춤
    edge = (al > 0.02) & (al < 0.95)
    gray = a.mean(-1, keepdims=True)
    a = np.where(edge[..., None], a * 0.6 + gray * 0.4, a)
    return a, al


_face = _pose = None


def landmarks(rgb, al):
    """mediapipe로 얼굴·자세 기준점. 회색 배경 위에 합성해서 추론."""
    import mediapipe as mp
    from mediapipe.tasks.python import vision, BaseOptions
    global _face, _pose
    if _face is None:
        _face = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=BaseOptions(model_asset_path=model('face_landmarker.task')), num_faces=1))
        _pose = vision.PoseLandmarker.create_from_options(vision.PoseLandmarkerOptions(base_options=BaseOptions(model_asset_path=model('pose_landmarker_full.task'))))
    comp = (rgb * al[..., None] + 128 * (1 - al[..., None])).clip(0, 255).astype(np.uint8)
    H, W = al.shape
    out = {}
    fr = _face.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(comp)))
    if not fr.face_landmarks:
        # 얼굴이 작으면 위쪽을 잘라 키워서 다시
        top = comp[: H // 3]
        big = np.asarray(Image.fromarray(top).resize((W * 2, (H // 3) * 2), Image.LANCZOS))
        fr = _face.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(big)))
        sc = (0.5, 0.5 * (H // 3) / (H // 3))
        if not fr.face_landmarks:
            raise RuntimeError('no face')
        pts = np.array([[p.x * W * 2 * 0.5, p.y * (H // 3) * 2 * 0.5] for p in fr.face_landmarks[0]])
    else:
        pts = np.array([[p.x * W, p.y * H] for p in fr.face_landmarks[0]])
    P = lambda idx: pts[idx].mean(0)
    out['eyeL'] = P([33, 133, 159, 145])     # 화면 왼쪽 눈(인물의 오른쪽 눈)
    out['eyeR'] = P([362, 263, 386, 374])
    out['mouth'] = P([13, 14, 78, 308])
    out['earL'] = P([234, 93])
    out['earR'] = P([454, 323])
    out['chin'] = pts[152]
    out['brow'] = pts[9]
    xs, ys = pts[:, 0], pts[:, 1]
    out['face'] = [xs.min(), ys.min(), xs.max(), ys.max()]
    pr = _pose.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(comp)))
    if pr.pose_landmarks:
        L = pr.pose_landmarks[0]
        g = lambda i: np.array([L[i].x * W, L[i].y * H])
        out['handL'] = (g(15) * 0.4 + (g(17) + g(19)) / 2 * 0.6)   # 화면 왼쪽 손(인물 오른손)
        out['handR'] = (g(16) * 0.4 + (g(18) + g(20)) / 2 * 0.6)
        out['shoulderL'] = g(11 if L[11].x < L[12].x else 12)
        out['shoulderR'] = g(12 if L[11].x < L[12].x else 11)
        if out['handL'][0] > out['handR'][0]:
            out['handL'], out['handR'] = out['handR'], out['handL']
    # 머리 꼭대기 = 얼굴 중심 열 근처에서 alpha가 처음 나타나는 y
    cx = int((xs.min() + xs.max()) / 2)
    fw = xs.max() - xs.min()
    col = al[:, max(0, int(cx - fw * 0.3)):int(cx + fw * 0.3)].max(1)
    out['headTop'] = np.array([cx, float(np.argmax(col > 0.5))])
    rows = np.where(al.max(1) > 0.5)[0]
    out['feet'] = float(rows.max())
    return out


_seg = None


def seg_hair(rgb, al):
    """머리카락 확률(0~1). 전체 이미지 + 머리 주변 확대 크롭 두 번 추론해서 합침."""
    import mediapipe as mp
    from mediapipe.tasks.python import vision, BaseOptions
    global _seg
    if _seg is None:
        _seg = vision.ImageSegmenter.create_from_options(vision.ImageSegmenterOptions(base_options=BaseOptions(model_asset_path=model('selfie_multiclass_256x256.tflite')), output_confidence_masks=True))
    H, W = al.shape
    comp = (rgb * al[..., None] + 200 * (1 - al[..., None])).clip(0, 255).astype(np.uint8)

    def run(img):
        r = _seg.segment(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(img)))
        return np.squeeze(r.confidence_masks[1].numpy_view()).astype(np.float32).copy()   # 1 = hair

    # 크롭 여러 개(정사각형)를 슬라이딩해서 평균
    acc = np.zeros((H, W), np.float32); cnt = np.zeros((H, W), np.float32)
    for size in (W, int(W * 0.62)):
        step = size // 2
        for y0 in range(0, max(1, H - size) + step, step):
            for x0 in range(0, max(1, W - size) + step, step):
                y0c = min(y0, H - size); x0c = min(x0, W - size)
                crop = comp[y0c:y0c + size, x0c:x0c + size]
                big = np.asarray(Image.fromarray(crop).resize((512, 512), Image.LANCZOS))
                m = run(big)
                m = np.asarray(Image.fromarray(m).resize((size, size), Image.BILINEAR))
                acc[y0c:y0c + size, x0c:x0c + size] += m
                cnt[y0c:y0c + size, x0c:x0c + size] += 1
    return acc / np.maximum(cnt, 1)


def guided(I, p, r=4, eps=1e-3):
    """회색 안내 필터(가장자리를 원본 밝기 경계에 맞춤)."""
    f = lambda x: ndi.uniform_filter(x, 2 * r + 1)
    mI, mp_ = f(I), f(p)
    a = (f(I * p) - mI * mp_) / (f(I * I) - mI * mI + eps)
    b = mp_ - a * mI
    return f(a) * I + f(b)


def normalize(rgb, al, lm):
    """캔버스 정렬: 머리끝~발끝 = PERSON_H, 발끝 = FEET_Y, 얼굴 중심 x = CX."""
    top, feet = lm['headTop'][1], lm['feet']
    s = PERSON_H / (feet - top)
    fx = (lm['face'][0] + lm['face'][2]) / 2
    tx = CX - fx * s; ty = FEET_Y - feet * s
    rgba = Image.fromarray(np.dstack([rgb, al * 255]).clip(0, 255).astype(np.uint8), 'RGBA')
    # premultiplied 리사이즈로 가장자리 테두리 방지
    pre = Image.fromarray(np.dstack([rgb * al[..., None], al * 255]).clip(0, 255).astype(np.uint8), 'RGBa')
    nw, nh = round(al.shape[1] * s), round(al.shape[0] * s)
    pre = pre.resize((nw, nh), Image.LANCZOS)
    canvas = Image.new('RGBa', (CW, CH), (0, 0, 0, 0))
    canvas.paste(pre, (round(tx), round(ty)))
    out = canvas.convert('RGBA')

    def T(p):
        return [round((p[0] * s + round(tx)) / CW, 4), round((p[1] * s + round(ty)) / CH, 4)]
    meta = {}
    for k, v in lm.items():
        if k == 'face':
            a = T(v[:2]); b = T(v[2:]); meta[k] = [a[0], a[1], b[0], b[1]]
        elif k == 'feet':
            continue
        else:
            meta[k] = T(v)
    meta['scale'] = round(s, 4)
    return out, meta, (s, round(tx), round(ty))


def warp_mask(m, xf):
    s, tx, ty = xf
    im = Image.fromarray((m * 255).clip(0, 255).astype(np.uint8), 'L')
    im = im.resize((round(m.shape[1] * s), round(m.shape[0] * s)), Image.LANCZOS)
    c = Image.new('L', (CW, CH), 0); c.paste(im, (tx, ty)); return c


def main():
    only = None
    for a in sys.argv[1:]:
        if a.startswith('--only='): only = set(a[7:].split(','))
    os.makedirs(os.path.join(OUT, 'hair'), exist_ok=True)
    os.makedirs(CACHE, exist_ok=True)
    meta = {}
    if os.path.exists(os.path.join(CACHE, 'meta.json')):
        meta = json.load(open(os.path.join(CACHE, 'meta.json')))
    for cid in IDS:
        for v in BASE + OUTFITS:
            name = f'{cid}-{v}'
            if only and name not in only: continue
            rgb, al = cutout(name)
            lm = landmarks(rgb, al)
            hair = seg_hair(rgb, al)
            # 머리 영역: 확률 → 안내 필터로 가장자리 정리 → 알파와 곱하기 → 얼굴 랜드마크 안쪽(피부)은 강제로 0
            gray = (rgb.mean(-1) / 255.).astype(np.float32)
            h2 = guided(gray, hair.astype(np.float32), r=3, eps=2e-3).clip(0, 1)
            h2 = np.clip((h2 - 0.35) / 0.4, 0, 1) * al
            # 얼굴 피부 보호: 눈썹 아래~턱, 귀~귀 사이 타원 안쪽은 0 (앞머리는 눈썹 위라 유지)
            yy, xx = np.mgrid[0:al.shape[0], 0:al.shape[1]]
            fx0, fy0, fx1, fy1 = lm['face']
            cx, cy = (fx0 + fx1) / 2, (lm['brow'][1] + lm['chin'][1]) / 2 + (lm['chin'][1] - lm['brow'][1]) * 0.08
            rx, ry = (fx1 - fx0) * 0.40, (lm['chin'][1] - lm['brow'][1]) * 0.50
            inside = ((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2
            h2 = h2 * np.clip((inside - 0.75) / 0.35, 0, 1)
            # 마이크 헤드셋·인이어(검은 금속) 같은 아주 어두운 무채색 작은 덩어리는 그대로 둠(염색해도 티 안 남)
            img, m, xf = normalize(rgb, al, lm)
            if name in CUTS:
                arr = np.asarray(img).copy()
                for x0, y0, x1, y1, mode in CUTS[name]:
                    sub = arr[y0:y1, x0:x1]
                    if mode == 'all':
                        sub[..., 3] = 0
                    else:
                        hh, ss, vv = hsv(sub[..., :3].astype(np.float32))
                        k = (hh > 240) & (hh < 300) & (ss > 0.25)
                        k = ndi.binary_dilation(k, iterations=2)
                        sub[..., 3] = np.where(k, 0, sub[..., 3])
                img = Image.fromarray(arr, 'RGBA')
            img.save(os.path.join(OUT, f'{name}.webp'), 'WEBP', quality=82, method=6)
            hm = warp_mask(h2, xf).filter(ImageFilter.GaussianBlur(0.6))
            hm.save(os.path.join(OUT, 'hair', f'{name}.webp'), 'WEBP', quality=70, method=6)
            m['hairPx'] = int((np.asarray(hm) > 128).sum())
            meta[name] = m
            print(name, 'ok', m['face'])
            json.dump(meta, open(os.path.join(CACHE, 'meta.json'), 'w'))
    js = '// 자동 생성: tools/assets/build_chars.py. 손으로 고치지 말 것.\n'
    js += '// 캔버스 %dx%d 기준 0~1 좌표. eyeL/eyeR(눈), mouth, earL/earR, handL/handR, headTop, face[x0,y0,x1,y1]\n' % (CW, CH)
    js += 'export const CANVAS = { w: %d, h: %d };\n' % (CW, CH)
    js += 'export const CHAR_META = ' + json.dumps(meta, ensure_ascii=False, sort_keys=True) + ';\n'
    open(META_JS, 'w').write(js)
    print('wrote', META_JS)


if __name__ == '__main__':
    main()
