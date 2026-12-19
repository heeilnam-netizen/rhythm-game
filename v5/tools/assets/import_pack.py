#!/usr/bin/env python3
"""새 이미지 묶음(투명 webp, 6명x5의상x4표정 + 상점 그림)을 게임용으로 처리.
  python tools/assets/import_pack.py <묶음 폴더>
- 캐릭터: 540x900 캔버스에 정렬(머리끝~발끝 840px), 초록 테두리 제거 → assets/char/v6/<id>-<의상>-<표정>.webp
- 머리 영역(색·영역 기반 GrabCut)은 테두리 초록빛 제거에만 씀(머리 염색 판매는 2026-12-19 종료)
- 얼굴·손 기준점(mediapipe 내장 모델, 내려받기 없음) → src/char/charmeta.js
- 무대·조명·소품 → assets/char/item/
"""
import json, os, sys
os.environ['PROTOCOL_BUFFERS_PYTHON_IMPLEMENTATION'] = 'python'   # protobuf 7 과 mediapipe 0.10 맞춤(아래 mp_())
from concurrent.futures import ProcessPoolExecutor
import numpy as np
import cv2
from PIL import Image
from scipy import ndimage as ndi

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(ROOT, 'assets', 'char', 'v6')
ITEM = os.path.join(ROOT, 'assets', 'char', 'item')
META_JS = os.path.join(ROOT, 'src', 'char', 'charmeta.js')
IDS = {'ari': 'ari', 'miru': 'miru', 'sera': 'sera', 'haru': 'haru', 'jun': 'jun', 'teo': 'theo'}
OUTFITS = ['basic', 'cheer', 'dress', 'jacket', 'holo']
EXPR = {'neutral': 'neutral', 'happy': 'happy', 'sad': 'sad', 'cry': 'crying'}
CW, CH, FEET_Y, PERSON_H = 540, 900, 880, 840
# 머리카락이 내려올 수 있는 가장 아래(캔버스 y)
HAIR_Y = {'ari': 400, 'miru': 400, 'haru': 400, 'sera': 182, 'jun': 150, 'teo': 160}


def normalize(im):
    a = np.asarray(im.convert('RGBA')).astype(np.float32)
    al = a[..., 3] / 255
    rows = np.where(al.max(1) > .5)[0]; top, feet = rows[0], rows[-1]
    s = PERSON_H / (feet - top)
    # 가로는 발 중심과 머리 중심의 평균: 손을 흔드는 사진에서도 몸이 옆으로 튀지 않게
    def mid(y0, y1):
        xs = np.where(al[y0:y1].max(0) > .5)[0]; return (xs[0] + xs[-1]) / 2
    cx = (mid(feet - 60, feet) + mid(top, top + 25)) / 2
    tx, ty = round(CW / 2 - cx * s), round(FEET_Y - feet * s)
    pre = Image.fromarray(np.dstack([a[..., :3] * al[..., None], a[..., 3]]).clip(0, 255).astype(np.uint8), 'RGBa')
    pre = pre.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
    c = Image.new('RGBa', (CW, CH), (0, 0, 0, 0)); c.paste(pre, (tx, ty))
    return np.asarray(c.convert('RGBA')).copy()


def mp_():
    from google.protobuf import descriptor as D
    if not hasattr(D.FieldDescriptor, 'label'):
        D.FieldDescriptor.label = property(lambda f: 3 if f.is_repeated else 1)
    if not hasattr(D.FieldDescriptor, 'LABEL_REPEATED'): D.FieldDescriptor.LABEL_REPEATED = 3
    from google.protobuf import symbol_database as SD, message_factory as MF
    if not hasattr(SD.SymbolDatabase, 'GetPrototype'): SD.SymbolDatabase.GetPrototype = lambda self, d: MF.GetMessageClass(d)
    import mediapipe
    return mediapipe


def landmarks(rgba):
    mp = mp_()
    al = rgba[..., 3:4] / 255.
    comp = (rgba[..., :3] * al + 128 * (1 - al)).astype(np.uint8)
    x0, y0, S = 170, 20, 200
    big = cv2.resize(comp[y0:y0 + S, x0:x0 + S], (800, 800), interpolation=cv2.INTER_CUBIC)
    with mp.solutions.face_mesh.FaceMesh(static_image_mode=True, max_num_faces=1, refine_landmarks=False, min_detection_confidence=.3) as fm:
        r = fm.process(big)
    if not r.multi_face_landmarks: raise RuntimeError('no face')
    p = np.array([[q.x * S + x0, q.y * S + y0] for q in r.multi_face_landmarks[0].landmark])
    P = lambda ix: p[ix].mean(0)
    o = dict(eyeL=P([33, 133, 159, 145]), eyeR=P([362, 263, 386, 374]), mouth=P([13, 14, 78, 308]), earL=P([234, 93]), earR=P([454, 323]), chin=p[152], brow=p[9])
    o['face'] = [*p.min(0), *p.max(0)]
    with mp.solutions.pose.Pose(static_image_mode=True, model_complexity=1) as ps:
        r = ps.process(comp)
    if r.pose_landmarks:
        L = r.pose_landmarks.landmark; g = lambda i: np.array([L[i].x * CW, L[i].y * CH])
        h = [g(15) * .4 + (g(17) + g(19)) * .3, g(16) * .4 + (g(18) + g(20)) * .3]
        h.sort(key=lambda q: q[0]); o['handL'], o['handR'] = h
    cx = (o['face'][0] + o['face'][2]) / 2
    o['headTop'] = np.array([cx, np.argmax(rgba[:, int(cx - 20):int(cx + 20), 3].max(1) > 128)])
    oval = p[[10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]]
    return o, oval


def hair_mask(cid, rgba, lm, oval, outfit=''):
    al = rgba[..., 3]; H, W = al.shape
    yy, xx = np.mgrid[0:H, 0:W]
    fx0, fy0, fx1, fy1 = lm['face']; fw = fx1 - fx0
    face = np.zeros((H, W), np.uint8); cv2.fillPoly(face, [oval.round().astype(int)], 1)
    skinface = (face > 0) & (yy > lm['brow'][1] + 1)
    lab = cv2.cvtColor(rgba[..., :3], cv2.COLOR_RGB2LAB).astype(np.float32)
    inside = al > 60
    seed = inside & (yy < lm['headTop'][1] + (lm['brow'][1] - lm['headTop'][1]) * .62) & (yy > lm['headTop'][1] + 4) & (np.abs(xx - (fx0 + fx1) / 2) < fw * .55)
    c, sd = np.median(lab[seed], 0), np.maximum(lab[seed].std(0), [14, 5, 5])
    d = np.sqrt((((lab - c) / sd) ** 2).sum(-1))
    zone = inside & (yy < HAIR_Y[cid]) & (np.abs(xx - (fx0 + fx1) / 2) < fw * 1.6)
    if cid in ('jun', 'teo'): zone &= (yy < lm['mouth'][1]) & (np.abs(xx - (fx0 + fx1) / 2) < fw * .85)
    if cid == 'sera': zone &= np.abs(xx - (fx0 + fx1) / 2) < fw * .95
    soft = cv2.GaussianBlur(lab, (0, 0), 1.5)
    if cid == 'miru':                         # 금발과 살색 구분: 턱 아래의 붉은 기·아주 밝은 곳(목·팔)은 머리가 아님
        zone &= np.abs(xx - (fx0 + fx1) / 2) < fw * 1.05
        zone &= ~((yy > lm['chin'][1] - 6) & ((soft[..., 1] > c[1] + 1.8) | (soft[..., 0] > 168)))
    if cid == 'haru' and outfit == 'jacket':  # 갈색 머리와 검정 재킷 구분: 검정은 노란 기가 없음
        zone &= (soft[..., 2] > 128.6) | (yy < lm['chin'][1])
    y0, y1 = 20, HAIR_Y[cid] + 20
    m = np.full((H, W), cv2.GC_BGD, np.uint8)
    m[zone] = cv2.GC_PR_BGD; m[zone & (d < 2.6)] = cv2.GC_PR_FGD
    m[seed & (d < 3)] = cv2.GC_FGD; m[skinface | ~zone] = cv2.GC_BGD
    sub = m[y0:y1].copy(); img = cv2.cvtColor(rgba[..., :3], cv2.COLOR_RGB2BGR)[y0:y1].copy()
    cv2.grabCut(img, sub, None, np.zeros((1, 65)), np.zeros((1, 65)), 4, cv2.GC_INIT_WITH_MASK)
    f = np.zeros((H, W), bool); f[y0:y1] = (sub == 1) | (sub == 3)
    f &= d < 5
    if cid in ('sera', 'haru'):               # 어두운 갈색 머리: 어둡고 노란 기가 있으면 머리(옷은 밝거나 파랑·검정·빨강)
        wide = inside & (yy < HAIR_Y[cid]) & (np.abs(xx - (fx0 + fx1) / 2) < fw * (2.0 if cid == 'haru' else 1.0))
        f |= wide & ~skinface & (soft[..., 0] < 92) & (soft[..., 2] > 128.6) & (soft[..., 1] < 150) & ~((yy > lm['chin'][1] + 14) & (cid == 'sera'))
    if cid == 'miru': f = zone & ~skinface & (cv2.GaussianBlur(d.astype(np.float32), (0, 0), 1) < 3.6)
    f = ndi.binary_opening(f, iterations=1) | (f & seed)
    L, n = ndi.label(f)
    if n:
        sz = ndi.sum(f, L, range(1, n + 1)); keep = np.zeros(n + 1, bool); keep[1:] = sz > max(60, sz.max() * .02); f = keep[L]
    f = ndi.binary_fill_holes(f) & ~skinface if cid in ('jun', 'teo') else ndi.binary_closing(f, iterations=2) & ~skinface
    s = ndi.gaussian_filter(f.astype(np.float32), 1.1) * (al / 255.)
    return (s * 255).clip(0, 255).astype(np.uint8)


def despill(cid, outfit, rgba, hair):
    """합성용 초록 배경이 비친 테두리: 초록 성분을 빨강·파랑 중 큰 값까지 낮춤."""
    al = rgba[..., 3]
    inner = ndi.binary_erosion(al > 200, iterations=5)
    band = (al > 0) & ~inner
    if cid == 'haru' and outfit == 'basic':    # 초록 옷은 건드리지 않음
        yy = np.mgrid[0:CH, 0:CW][0]
        band &= ndi.binary_dilation(hair > 90, iterations=3) | (yy < 190) | (yy > 520)
    zone = band | (hair > 60)
    a = rgba.astype(np.float32); cap = np.maximum(a[..., 0], a[..., 2])
    a[..., 1] = np.where(zone & (a[..., 1] > cap), cap, a[..., 1])
    return a.astype(np.uint8)


def one(args):
    pack, cid, o, e = args
    name = f'{cid}-{o}-{e}'
    rgba = normalize(Image.open(f'{pack}/assets/characters/{IDS[cid]}/{o}-{EXPR[e]}.webp'))
    lm, oval = landmarks(rgba)
    hm = hair_mask(cid, rgba, lm, oval, o)
    if cid == 'ari' and o == 'jacket':        # 검은 머리 + 검은 재킷: 같은 표정 홀로그램 사진의 머리 모양을 얼굴 위치에 맞춰 빌려 씀
        r2 = normalize(Image.open(f'{pack}/assets/characters/ari/holo-{EXPR[e]}.webp')); l2, o2 = landmarks(r2)
        h2 = hair_mask(cid, r2, l2, o2, 'holo')
        dx, dy = (np.array(lm['face'][:2]) + lm['face'][2:] - l2['face'][:2] - l2['face'][2:]) / 2
        h2 = ndi.shift(h2.astype(np.float32), (dy, dx), order=1)
        lum = rgba[..., :3].max(-1)
        hm = (h2 * (rgba[..., 3] / 255.) * (lum < 120)).clip(0, 255).astype(np.uint8)
    rgba = despill(cid, o, rgba, hm)
    Image.fromarray(rgba, 'RGBA').save(f'{OUT}/{name}.webp', 'WEBP', quality=80, method=6)
    meta = {k: ([round(v[0] / CW, 4), round(v[1] / CH, 4), round(v[2] / CW, 4), round(v[3] / CH, 4)] if k == 'face' else [round(v[0] / CW, 4), round(v[1] / CH, 4)]) for k, v in ((k, [float(x) for x in v]) for k, v in lm.items())}
    return name, meta


def items(pack):
    os.makedirs(ITEM, exist_ok=True)
    S = f'{pack}/assets/'
    def put(src, dst, size, q):
        im = Image.open(S + src); im = im.convert('RGBA') if im.mode == 'RGBA' else im.convert('RGB')
        im.thumbnail(size, Image.LANCZOS); im.save(f'{ITEM}/{dst}.webp', 'WEBP', quality=q, alpha_quality=55 if dst.startswith('light-') else 100, method=6)
    for b in ('purple', 'neon', 'sunset', 'galaxy', 'arena'): put(f'store/bg-{b}.webp', f'bg-{b}', (1280, 720), 72)
    for b in ('pink', 'heart', 'star', 'rainbow'): put(f'store/light-{b}.webp', f'light-{b}', (533, 800), 62)
    for f in os.listdir(S + 'store'):
        if not f.startswith(('bg-', 'light-')): put('store/' + f, 'shop-' + f[:-5], (220, 220), 80)
    for f in os.listdir(S + 'worn'): put('worn/' + f, 'worn-' + f[:-5], (320, 320) if not f.startswith('inear') else (120, 120), 82)
    # 검정 인이어 착용 그림의 금색이 자홍색으로 바뀐 것을 금색으로 되돌림
    p = f'{ITEM}/worn-inear-black.webp'; a = np.asarray(Image.open(p).convert('RGBA')).astype(np.float32).copy()
    m = (a[..., 0] > a[..., 1] + 25) & (a[..., 2] > a[..., 1] * .8); r = a[..., 0]
    a[..., 1] = np.where(m, r * .74, a[..., 1]); a[..., 2] = np.where(m, r * .38, a[..., 2])
    Image.fromarray(a.astype(np.uint8), 'RGBA').save(p, 'WEBP', quality=85, method=6)


if __name__ == '__main__':
    pack = sys.argv[1].rstrip('/\\')
    os.makedirs(OUT, exist_ok=True)
    only = next((a[7:].split(',') for a in sys.argv if a.startswith('--only=')), None)   # 예: --only=miru,ari-jacket
    jobs = [(pack, c, o, e) for c in IDS for o in OUTFITS for e in EXPR]
    meta = {}
    if only:
        meta = json.loads(open(META_JS, encoding='utf-8').read().split('CHAR_META = ')[1].rstrip().rstrip(';'))
        jobs = [j for j in jobs if j[1] in only or f'{j[1]}-{j[2]}' in only]
    with ProcessPoolExecutor(4) as ex: meta.update(ex.map(one, jobs))
    items(pack)
    with open(META_JS, 'w', encoding='utf-8', newline='\n') as f:
        f.write('// 자동 생성: tools/assets/import_pack.py. 손으로 고치지 말 것.\n// 캔버스 %dx%d 기준 0~1 좌표. 이름: <캐릭터>-<의상>-<표정>\n' % (CW, CH))
        f.write('export const CANVAS = { w: %d, h: %d };\nexport const CHAR_META = %s;\n' % (CW, CH, json.dumps(meta, sort_keys=True)))
    print(len(meta), 'ok', 'no hands:', [k for k, v in meta.items() if 'handL' not in v])
