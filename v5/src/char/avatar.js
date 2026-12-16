// [소유: 캐릭터 팀] 아바타: 무대 배경 + 조명 + 투명 캐릭터 + 그린 아이템 + 표정 카메라 + 효과.
// - DOM은 한 번만 만들고, 기분·장착 변화는 class/속성/이미지 src만 바꿈 → CSS transition 이 실제로 동작(P-18)
// - 의상 사진은 웃는 얼굴 1장뿐 → '표정 카메라'(얼굴 클로즈업 화면)에 기분별 얼굴(기본/기쁨/슬픔)을 보여 줌(P-01, P-14)
// - 머리 색: 머리카락 마스크 안만 밝기 기반 그라디언트로 염색(P-07). 얼굴·손은 마스크 밖이라 안 물듦
// - 인이어·마이크·액세서리: art.js 의 SVG를 캐릭터별 기준점(귀·입·손·머리)에 배치 + 사용자 조정값(x,y: 얼굴 폭 단위, s, r)
import { asset } from '../core/assets.js';
import { CHAR_META, CANVAS } from './charmeta.js';
import { ITEM_BY_ID, DEFAULT_EQUIP, CHARACTERS } from './catalog.js';
import { inearSVG, headsetSVG, handMicSVG, accSVG, stageSVG, heartPath, starPath } from './art.js';

const CW = CANVAS.w, CH = CANVAS.h;
const MOODS = ['hype', 'happy', 'basic', 'worry', 'cry'];
const EXPR = { hype: 'happy', happy: 'happy', basic: 'neutral', worry: 'sad', cry: 'sad' };
const SVGNS = 'http://www.w3.org/2000/svg';

// ── 이미지: data URI → Blob URL 한 번만(P-35: DOM에 수십 KB 문자열 복제 방지)
const urlCache = new Map();
export function charUrl(name) {
  const key = 'char/v5/' + name + '.webp';
  if (urlCache.has(key)) return urlCache.get(key);
  const d = asset(key);
  let url = d;
  if (d && d.startsWith('data:') && typeof Blob !== 'undefined' && typeof URL?.createObjectURL === 'function') {
    try {
      const b64 = d.slice(d.indexOf(',') + 1); const bin = atob(b64); const u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      url = URL.createObjectURL(new Blob([u], { type: 'image/webp' }));
    } catch { url = d; }
  }
  urlCache.set(key, url);
  return url;
}
function loadImg(url) {
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; });
}

// ── 머리 염색(캔버스). 결과는 Blob URL로 캐시
const dyeCache = new Map();
function hex(h) { const n = parseInt(h.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
export function dyedUrl(cid, variant, hairItem) {
  const base = charUrl(`${cid}-${variant}`);
  if (!hairItem || !hairItem.color) return Promise.resolve(base);
  const key = `${cid}-${variant}|${hairItem.id}`;
  if (dyeCache.has(key)) return dyeCache.get(key);
  const p = Promise.all([loadImg(base), loadImg(charUrl(`hair/${cid}-${variant}`))]).then(([im, mk]) => {
    const c = document.createElement('canvas'); c.width = CW; c.height = CH;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(mk, 0, 0, CW, CH); const M = x.getImageData(0, 0, CW, CH).data;
    x.clearRect(0, 0, CW, CH); x.drawImage(im, 0, 0, CW, CH);
    const img = x.getImageData(0, 0, CW, CH); const D = img.data;
    const [cr, cg, cb] = hex(hairItem.color).map((v) => v / 255);
    const dark = [cr * 0.18, cg * 0.18, cb * 0.18], light = [cr * 0.55 + 0.45, cg * 0.55 + 0.45, cb * 0.55 + 0.45];
    const mid = [cr, cg, cb];
    let y0 = CH, y1 = 0;
    if (hairItem.ombre) for (let y = 0; y < CH; y++) for (let xx = 0; xx < CW; xx += 3) if (M[(y * CW + xx) * 4] > 128) { if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const span = Math.max(1, y1 - y0);
    for (let i = 0, n = CW * CH; i < n; i++) {
      const m = M[i * 4] / 255; if (m < 0.02) continue;
      let s = m;
      if (hairItem.ombre) { const t = (Math.floor(i / CW) - y0) / span; s *= Math.min(1, Math.max(0, (t - 0.2) / 0.55)); if (s < 0.02) continue; }
      const j = i * 4; const L = (0.299 * D[j] + 0.587 * D[j + 1] + 0.114 * D[j + 2]) / 255;
      const t = Math.pow(L, 0.55);
      let r, g, b;
      if (t < 0.5) { const k = t / 0.5; r = dark[0] + (mid[0] - dark[0]) * k; g = dark[1] + (mid[1] - dark[1]) * k; b = dark[2] + (mid[2] - dark[2]) * k; }
      else { const k = (t - 0.5) / 0.5; r = mid[0] + (light[0] - mid[0]) * k; g = mid[1] + (light[1] - mid[1]) * k; b = mid[2] + (light[2] - mid[2]) * k; }
      D[j] = D[j] * (1 - s) + r * 255 * s; D[j + 1] = D[j + 1] * (1 - s) + g * 255 * s; D[j + 2] = D[j + 2] * (1 - s) + b * 255 * s;
    }
    x.putImageData(img, 0, 0);
    return new Promise((res) => c.toBlob((bl) => res(bl ? URL.createObjectURL(bl) : c.toDataURL()), 'image/webp', 0.9));
  }).catch((e) => { console.warn('[char] 염색 실패', e); return base; });
  dyeCache.set(key, p);
  return p;
}

// ── 기준점
export function metaOf(cid, variant) { return CHAR_META[`${cid}-${variant}`] || CHAR_META[`${cid}-neutral`] || Object.values(CHAR_META)[0]; }
const P = (m, k) => (m[k] ? [m[k][0] * CW, m[k][1] * CH] : null);
const faceW = (m) => (m.face[2] - m.face[0]) * CW;

// 아이템 배치 정보: [{x,y,rot,mirror,svg}] (캔버스 px)
export function placeItem(item, m) {
  const u = faceW(m) / 100; const out = [];
  const fx0 = m.face[0] * CW, fx1 = m.face[2] * CW; const fcx = (fx0 + fx1) / 2;
  const top = P(m, 'headTop'), chin = P(m, 'chin'), mouth = P(m, 'mouth');
  const earL = P(m, 'earL'), earR = P(m, 'earR');
  if (item.slot === 'inear') {
    out.push({ x: earL[0] - 3 * u, y: earL[1] + 5 * u, side: -1, svg: inearSVG(item, -1) });
    out.push({ x: earR[0] + 3 * u, y: earR[1] + 5 * u, side: 1, svg: inearSVG(item, 1) });
  } else if (item.slot === 'mic' && item.kind === 'headset') {
    const ex = earL[0] - 2 * u, ey = earL[1] + 8 * u;
    const tip = [(mouth[0] - ex) / u - 15, (mouth[1] - ey) / u + 4];
    out.push({ x: ex, y: ey, side: 1, svg: headsetSVG(item, tip) });
  } else if (item.slot === 'mic') {
    const hand = P(m, 'handR') || P(m, 'handL') || [fcx + 60 * u, top[1] + 400 * u];
    out.push({ x: hand[0], y: hand[1], side: 1, rot: -18, svg: handMicSVG(item) });
  } else if (item.slot === 'acc') {
    const a = item.anchor;
    if (a === 'ears') {
      out.push({ x: earL[0] - 1 * u, y: earL[1] + 16 * u, side: -1, svg: accSVG(item, -1) });
      out.push({ x: earR[0] + 1 * u, y: earR[1] + 16 * u, side: 1, svg: accSVG(item, 1) });
    } else if (a === 'neck') out.push({ x: chin[0], y: chin[1] + 30 * u, side: 1, svg: accSVG(item) });
    else if (a === 'cheek') { const eR = P(m, 'eyeR'); out.push({ x: eR[0] + 4 * u, y: (eR[1] + mouth[1]) / 2 + 2 * u, side: 1, svg: accSVG(item) }); }
    else if (a === 'hairSide') out.push({ x: fx1 - 2 * u, y: top[1] + 36 * u, side: 1, rot: 15, svg: accSVG(item) });
    else if (item.id === 'acc-tiara') out.push({ x: fcx, y: top[1] + 16 * u, side: 1, svg: accSVG(item) });
    else out.push({ x: fx1 - 10 * u, y: top[1] + 10 * u, side: 1, rot: 18, svg: accSVG(item) });
  }
  return out.map((o) => ({ ...o, u }));
}

function svgEl(tag, attrs) { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; }
function div(cls, parent) { const d = document.createElement('div'); d.className = cls; if (parent) parent.append(d); return d; }

// 한 장면(캐릭터 이미지 + 아이템 + 눈물). 메인 무대와 표정 카메라가 같은 구조를 씀
function makeFigure(parent, cls) {
  const pos = div('ch-figpos ' + cls, parent);
  const dance = div('ch-dance', pos);
  const imgs = [0, 1].map(() => { const im = document.createElement('img'); im.className = 'ch-img'; im.alt = ''; im.draggable = false; im.decoding = 'async'; dance.append(im); return im; });
  const svg = svgEl('svg', { class: 'ch-items', viewBox: `0 0 ${CW} ${CH}`, 'aria-hidden': 'true' }); dance.append(svg);
  const tears = div('ch-tears', dance);
  tears.innerHTML = '<i class="ch-tear"></i><i class="ch-tear"></i>';
  return { pos, dance, imgs, svg, tears, cur: 0, url: '', meta: null, k: 1, token: 0 };
}
function setFigureImage(f, url, meta) {
  f.meta = meta;
  if (f.url === url) return;
  f.url = url; const tk = ++f.token;
  const next = f.imgs[1 - f.cur];
  const show = () => { if (tk !== f.token || f.shown === tk) return; f.shown = tk; next.classList.add('on'); f.imgs[f.cur].classList.remove('on'); f.cur = 1 - f.cur; };
  next.onload = show; next.onerror = show;
  next.src = url;
  if (next.complete && next.naturalWidth) show();
}

export function createAvatar(el, opts = {}) {
  const st = {
    character: CHARACTERS.some((c) => c.id === opts.character) ? opts.character : 'ari',
    equip: { ...DEFAULT_EQUIP, ...(opts.equip || {}) }, adjust: { ...(opts.adjust || {}) },
    view: ['stage', 'card', 'mini', 'result'].includes(opts.view) ? opts.view : 'card',
    mood: MOODS.includes(opts.mood) ? opts.mood : (opts.view === 'mini' ? 'happy' : 'basic'),
    effects: opts.effects !== false, editing: null, onAdjust: null, label: opts.label || '',
  };
  const root = div('ch-av');
  root.setAttribute('role', 'img');
  const bg = div('ch-bg', root);
  const lights = div('ch-lights', root);
  const spot = div('ch-spot', root);
  const stage = div('ch-stagebox', root);
  const fig = makeFigure(stage, 'ch-main');
  const dim = div('ch-dim', root);
  const cam = div('ch-cam', root); cam.setAttribute('aria-hidden', 'true');
  const camInner = div('ch-cam-in', cam);
  const camFig = makeFigure(camInner, 'ch-camfig');
  div('ch-cam-rec', cam).textContent = 'LIVE';
  const fx = div('ch-fx', root);
  el.append(root);
  let bgId = '', lightId = '', alive = true, hypeTimer = 0, lastW = 0, lastH = 0;

  function applyAttrs() {
    root.dataset.view = st.view; root.dataset.mood = st.mood;
    root.dataset.outfit = st.equip.outfit || 'outfit-basic';
    root.classList.toggle('ch-has-cam', st.view === 'stage' || st.view === 'result' || (st.view === 'card' && st.equip.outfit !== 'outfit-basic'));
    root.classList.toggle('ch-editing', !!st.editing);
    const c = CHARACTERS.find((x) => x.id === st.character);
    root.setAttribute('aria-label', st.label || `${c?.name || ''} 캐릭터`);
  }
  function renderBg() {
    if (st.view === 'mini') { bg.replaceChildren(); lights.replaceChildren(); bgId = lightId = ''; return; }
    const b = st.equip.bg || 'bg-basic';
    if (b !== bgId) {
      bgId = b; root.dataset.bg = b;
      const layer = div('ch-bg-layer'); layer.innerHTML = stageSVG(b);
      if (b === 'bg-cherry') for (let i = 0; i < 14; i++) { const p = div('ch-petal', layer); p.style.left = (i * 7.3 % 100) + '%'; p.style.animationDelay = (-i * 0.9) + 's'; p.style.animationDuration = (6 + (i % 5)) + 's'; }
      const old = [...bg.children]; bg.append(layer);
      requestAnimationFrame(() => { layer.classList.add('on'); setTimeout(() => old.forEach((o) => o.remove()), 700); });
    }
    const l = st.equip.light || 'light-basic';
    if (l !== lightId) {
      lightId = l; root.dataset.light = l;
      const item = ITEM_BY_ID[l] || ITEM_BY_ID['light-basic'];
      const cs = item.colors || ['#fff'];
      const n = item.shape === 'rainbow' ? 5 : 4;
      const frag = document.createDocumentFragment();
      for (let i = 0; i < n; i++) {
        const b2 = div('ch-beam'); b2.style.setProperty('--c', cs[i % cs.length]);
        b2.style.left = (8 + i * (84 / (n - 1))) + '%'; b2.style.animationDelay = (-i * 1.3) + 's';
        b2.style.setProperty('--a0', (i < n / 2 ? 14 : -14) + 'deg'); frag.append(b2);
      }
      if (item.shape === 'laser') for (let i = 0; i < 6; i++) { const z = div('ch-laser'); z.style.setProperty('--c', cs[i % 2]); z.style.animationDelay = (-i * 0.7) + 's'; z.style.left = (i % 2 ? 100 : 0) + '%'; z.style.top = (10 + i * 7) + '%'; frag.append(z); }
      if (item.shape === 'heart' || item.shape === 'star') for (let i = 0; i < 7; i++) {
        const s = document.createElementNS(SVGNS, 'svg'); s.setAttribute('viewBox', '-12 -12 24 24'); s.setAttribute('class', 'ch-float');
        s.innerHTML = item.shape === 'heart' ? `<path d="${heartPath}" fill="${cs[0]}"/>` : `<path d="${starPath(0, 0, 11, 4.5, 5)}" fill="${cs[0]}"/>`;
        s.style.left = (6 + i * 14) + '%'; s.style.animationDelay = (-i * 1.1) + 's'; frag.append(s);
      }
      lights.replaceChildren(frag);
      spot.style.setProperty('--c', cs[0]);
    }
  }
  function figVariant() { const o = ITEM_BY_ID[st.equip.outfit]; return o?.variant || EXPR[st.mood]; }
  function renderItems(f) {
    const m = f.meta; if (!m) return;
    const parts = [];
    for (const slot of ['inear', 'mic', 'acc']) {
      const item = ITEM_BY_ID[st.equip[slot]]; if (!item) continue;
      const a = st.adjust[item.id] || { x: 0, y: 0, s: 1, r: 0 };
      const pl = placeItem(item, m);
      const g = [];
      for (const p of pl) {
        const fw = p.u * 100;
        const x = p.x + p.side * (a.x || 0) * fw, y = p.y + (a.y || 0) * fw;
        const rot = (p.rot || 0) + p.side * (a.r || 0);
        g.push(`<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${rot.toFixed(1)}) scale(${(p.u * (a.s || 1)).toFixed(4)})">${p.svg}</g>`);
      }
      parts.push(`<g class="ch-item${st.editing === item.id ? ' ch-item-edit' : ''}" data-item="${item.id}">${g.join('')}</g>`);
    }
    f.svg.innerHTML = parts.join('');
  }
  function placeTears(f, m) {
    const ts = f.tears.children;
    const eyes = [P(m, 'eyeL'), P(m, 'eyeR')]; const u = faceW(m) / 100;
    for (let i = 0; i < 2; i++) { if (!eyes[i]) continue; ts[i].style.left = (eyes[i][0] - 2 * u * (i ? -1 : 1)) + 'px'; ts[i].style.top = (eyes[i][1] + 4 * u) + 'px'; ts[i].style.setProperty('--u', u + 'px'); }
  }
  let renderTok = 0;
  function renderFigures() {
    const tk = ++renderTok;
    const hair = ITEM_BY_ID[st.equip.hair];
    const v = st.view === 'mini' ? EXPR[st.mood] : figVariant();
    const m = metaOf(st.character, v);
    // 아이템은 기준점만 있으면 바로 그림(염색 이미지는 비동기)
    fig.meta = m; renderItems(fig); placeTears(fig, m);
    dyedUrl(st.character, v, hair).then((url) => { if (tk === renderTok && alive) { setFigureImage(fig, url, m); } });
    fig.pos.dataset.variant = v;
    root.classList.toggle('ch-real-tears', st.view === 'mini' || !ITEM_BY_ID[st.equip.outfit]?.variant);
    // 표정 카메라: 항상 기본 의상의 표정 사진(기분별)
    if (root.classList.contains('ch-has-cam')) {
      const cv = EXPR[st.mood]; const cm = metaOf(st.character, cv);
      camFig.meta = cm; renderItems(camFig); placeTears(camFig, cm);
      dyedUrl(st.character, cv, hair).then((url) => { if (tk === renderTok && alive) setFigureImage(camFig, url, cm); });
    }
    layout(true);
  }
  function layout(force) {
    const W = el.clientWidth, H = el.clientHeight;
    if (!W || !H) return;
    if (!force && W === lastW && H === lastH) return;
    lastW = W; lastH = H;
    const m = fig.meta || metaOf(st.character, 'neutral');
    let k, x, y;
    if (st.view === 'mini') {
      const fw = faceW(m); k = (Math.min(W, H) * 0.6) / fw;
      const cx = (m.face[0] + m.face[2]) / 2 * CW, cy = (m.face[1] + m.face[3]) / 2 * CH;
      x = W / 2 - cx * k; y = H * 0.55 - cy * k;
    } else {
      const floorY = st.view === 'stage' ? 0.96 : 0.97;
      const room = st.view === 'stage' ? 0.86 : 0.9;
      k = Math.min((H * room) / 864, (W * 0.94) / 416);
      x = W / 2 - (CW / 2) * k; y = H * floorY - 898 * k;
    }
    fig.k = k;
    fig.pos.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${k.toFixed(4)})`;
    root.style.setProperty('--fig-k', k);
    if (root.classList.contains('ch-has-cam')) {
      const cwid = Math.round(Math.max(44, Math.min(st.view === 'result' ? 180 : 210, W * (st.view === 'card' ? 0.3 : 0.4), H * 0.34)));
      const chei = Math.round(cwid * 1.15);
      cam.style.width = cwid + 'px'; cam.style.height = chei + 'px';
      const cm = camFig.meta || metaOf(st.character, EXPR[st.mood]);
      const fw = faceW(cm); const ck = (cwid * 0.72) / fw; // 얼굴을 크게: 표정 사진(기본 의상)의 옷깃이 다른 의상 위에 보이지 않게
      const cx = (cm.face[0] + cm.face[2]) / 2 * CW, cy = (cm.face[1] + cm.face[3]) / 2 * CH;
      camFig.k = ck;
      camFig.pos.style.transform = `translate(${(cwid / 2 - cx * ck).toFixed(1)}px, ${(chei * 0.46 - cy * ck).toFixed(1)}px) scale(${ck.toFixed(4)})`;
    }
  }
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => layout(false)) : null;
  ro?.observe(el);

  // ── 효과
  function spawn(kind, n = 1) {
    if (!st.effects || st.view === 'mini' || !alive) return;
    if (fx.childElementCount > 40) return;
    for (let i = 0; i < n; i++) {
      const p = document.createElementNS(SVGNS, 'svg'); p.setAttribute('viewBox', '-12 -12 24 24');
      p.setAttribute('class', 'ch-p ch-p-' + kind);
      const colors = (ITEM_BY_ID[st.equip.light]?.colors) || ['#ff4fa3'];
      const col = kind === 'heart' ? ['#ff4fa3', '#ff7eb9', '#ff9ccc'][i % 3] : kind === 'spark' ? '#fff6c8' : colors[(i + Math.floor(Math.random() * 5)) % colors.length];
      p.innerHTML = kind === 'heart' ? `<path d="${heartPath}" fill="${col}"/>` : kind === 'spark' ? `<path d="${starPath(0, 0, 11, 3.5, 4)}" fill="${col}"/>` : `<rect x="-5" y="-3" width="10" height="6" rx="1" fill="${col}"/>`;
      const W = el.clientWidth;
      p.style.left = (kind === 'confetti' ? Math.random() * 100 : 35 + Math.random() * 30) + '%';
      p.style.top = (kind === 'confetti' ? -5 : 30 + Math.random() * 25) + '%';
      p.style.setProperty('--dx', ((Math.random() - 0.5) * W * 0.5).toFixed(0) + 'px');
      p.style.setProperty('--rot', ((Math.random() - 0.5) * 720).toFixed(0) + 'deg');
      p.style.animationDelay = (i * 0.05) + 's';
      p.addEventListener('animationend', () => p.remove());
      fx.append(p);
      setTimeout(() => p.remove(), 3500);
    }
  }
  function moodLoop() {
    clearInterval(hypeTimer); hypeTimer = 0;
    if (st.view === 'mini' || st.mood !== 'hype') return;
    hypeTimer = setInterval(() => { if (!document.hidden) { spawn('confetti', ITEM_BY_ID[st.equip.light]?.shape === 'rainbow' ? 6 : 3); spawn('heart', 1); } }, 1400);
  }
  // 흔들기 효과: 강제 레이아웃(offsetWidth) 없이 다음 프레임에 다시 붙임 (누를 때마다 버벅임 방지)
  const bumpT = {};
  function bump(cls, ms) {
    if (bumpT[cls]) return;               // 이미 흔드는 중이면 겹치지 않음
    root.classList.remove(cls);
    requestAnimationFrame(() => { root.classList.add(cls); bumpT[cls] = setTimeout(() => { root.classList.remove(cls); bumpT[cls] = 0; }, ms); });
  }

  // ── 위치 조정(상점). 드래그=이동, 두 손가락/휠=크기
  const ptrs = new Map(); let drag = null;
  function onDown(e) {
    if (!st.editing) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    root.setPointerCapture?.(e.pointerId);
    const a = { x: 0, y: 0, s: 1, r: 0, ...(st.adjust[st.editing] || {}) };
    drag = { a0: a, p0: [...ptrs.values()].map((p) => ({ ...p })) };
    e.preventDefault();
  }
  function onMove(e) {
    if (!st.editing || !ptrs.has(e.pointerId) || !drag) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...ptrs.values()]; const m = fig.meta; const fwPx = faceW(m) * fig.k;
    const a = { ...drag.a0 };
    if (pts.length >= 2 && drag.p0.length >= 2) {
      const d0 = Math.hypot(drag.p0[0].x - drag.p0[1].x, drag.p0[0].y - drag.p0[1].y);
      const d1 = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      a.s = clamp(drag.a0.s * (d1 / Math.max(10, d0)), 0.4, 2.5);
      const ang0 = Math.atan2(drag.p0[1].y - drag.p0[0].y, drag.p0[1].x - drag.p0[0].x), ang1 = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
      a.r = clamp(drag.a0.r + (ang1 - ang0) * 180 / Math.PI, -180, 180);
    } else {
      a.x = clamp(drag.a0.x + (pts[0].x - drag.p0[0].x) / fwPx, -3, 3);
      a.y = clamp(drag.a0.y + (pts[0].y - drag.p0[0].y) / fwPx, -3, 3);
    }
    setAdj(a);
  }
  function onUp(e) {
    ptrs.delete(e.pointerId);
    if (!ptrs.size) drag = null; else drag = { a0: { ...st.adjust[st.editing] }, p0: [...ptrs.values()].map((p) => ({ ...p })) };
  }
  function onWheel(e) {
    if (!st.editing) return; e.preventDefault();
    const a = { x: 0, y: 0, s: 1, r: 0, ...(st.adjust[st.editing] || {}) };
    a.s = clamp(a.s * (e.deltaY < 0 ? 1.06 : 1 / 1.06), 0.4, 2.5); setAdj(a);
  }
  function setAdj(a) {
    a = { x: +(+a.x).toFixed(3), y: +(+a.y).toFixed(3), s: +(+a.s).toFixed(3), r: Math.round(a.r) };
    st.adjust = { ...st.adjust, [st.editing]: a };
    renderItems(fig); if (root.classList.contains('ch-has-cam')) renderItems(camFig);
    st.onAdjust?.(a);
  }
  root.addEventListener('pointerdown', onDown);
  root.addEventListener('pointermove', onMove);
  root.addEventListener('pointerup', onUp); root.addEventListener('pointercancel', onUp);
  root.addEventListener('wheel', onWheel, { passive: false });

  applyAttrs(); renderBg(); renderFigures(); moodLoop();

  const api = {
    setMood(m) {
      if (!MOODS.includes(m) || m === st.mood) return;
      st.mood = m; applyAttrs(); renderFigures(); moodLoop();
    },
    get mood() { return st.mood; },
    pulse(kind) {
      if (!alive) return;
      if (kind === 'perfect') spawn('spark', 1);
      else if (kind === 'combo') { spawn('heart', 4); if (st.mood === 'hype' || ITEM_BY_ID[st.equip.light]?.shape === 'rainbow') spawn('confetti', 8); bump('ch-shake', 520); }
      else if (kind === 'miss') bump('ch-flinch', 320);
    },
    update(o = {}) {
      let figs = false;
      if (o.character && o.character !== st.character && CHARACTERS.some((c) => c.id === o.character)) { st.character = o.character; figs = true; }
      if (o.equip) { const ne = { ...DEFAULT_EQUIP, ...o.equip }; if (JSON.stringify(ne) !== JSON.stringify(st.equip)) { st.equip = ne; figs = true; } }
      if (o.adjust) { st.adjust = { ...o.adjust }; figs = true; }
      if (o.view && o.view !== st.view) { st.view = o.view; figs = true; }
      if (o.effects != null) st.effects = !!o.effects;
      if (o.label != null) st.label = o.label;
      if ('editing' in o) { st.editing = o.editing || null; st.onAdjust = o.onAdjust || null; figs = true; }
      if (o.mood && MOODS.includes(o.mood) && o.mood !== st.mood) { st.mood = o.mood; figs = true; moodLoop(); }
      applyAttrs(); renderBg(); if (figs) renderFigures();
    },
    // 상점: 위치 조정 대상 지정(선택 확장). onAdjust({x,y,s,r})
    edit(itemId, onAdjust) { api.update({ editing: itemId, onAdjust }); },
    destroy() {
      alive = false; clearInterval(hypeTimer); ro?.disconnect();
      root.removeEventListener('wheel', onWheel); root.remove();
    },
    el: root,
  };
  return api;
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
