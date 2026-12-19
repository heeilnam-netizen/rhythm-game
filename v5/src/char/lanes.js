// [소유: 캐릭터 팀] 건반(노트가 내려오는 길) 배경 테마 그림. 움직이지 않는 SVG 한 장이라 휴대폰에서도 느려지지 않아요.
// 노트(흰·파랑·분홍)가 잘 보이도록 전부 어둡게, 무늬는 옅게 그릴 것.
const W = 400, H = 700;
function rng(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
const many = (n, seed, f) => { const r = rng(seed); let o = ''; for (let i = 0; i < n; i++) o += f(r, i); return o; };
const f1 = (v) => v.toFixed(1);
const grad = (id, stops) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`;
const glow = (id, c, a) => `<radialGradient id="${id}"><stop offset="0" stop-color="${c}" stop-opacity="${a}"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`;
const full = (fill) => `<rect width="${W}" height="${H}" fill="${fill}"/>`;

const ART = {
  ocean: () => `<defs>${grad('a', [[0, '#0a4a6e'], [0.45, '#06294f'], [1, '#03102b']])}${grad('r', [[0, 'rgba(160,240,255,.22)'], [1, 'rgba(160,240,255,0)']])}</defs>${full('url(#a)')}`
    + [[40, 30, -60], [130, 46, 10], [230, 34, 60], [320, 50, 130]].map(([x, w, d]) => `<path d="M${x} 0h${w}l${d + w} 520h${-w * 2.4}z" fill="url(#r)"/>`).join('')
    + many(34, 7, (r) => `<circle cx="${f1(r() * W)}" cy="${f1(r() * H)}" r="${f1(2 + r() * 8)}" fill="rgba(150,230,255,.05)" stroke="rgba(170,240,255,.28)"/>`)
    + `<path d="M0 700V640q50-34 100-8t110-14 90 10 100-16v88z" fill="#021a33"/>`
    + [30, 70, 300, 345, 372].map((x, i) => `<path d="M${x} 660q-12-30 0-56t0-${40 + i * 8}" fill="none" stroke="#0f6f74" stroke-opacity=".6" stroke-width="6" stroke-linecap="round"/>`).join(''),
  sakura: () => `<defs>${grad('a', [[0, '#2b1240'], [0.55, '#3a1440'], [1, '#190a26']])}${glow('m', '#ffe3ef', 0.5)}</defs>${full('url(#a)')}<circle cx="300" cy="110" r="130" fill="url(#m)"/><circle cx="300" cy="110" r="40" fill="#ffeaf2" fill-opacity=".5"/>`
    + `<path d="M-10 60Q90 70 150 130T270 190M60 74Q100 40 150 46M150 130Q150 180 190 210" fill="none" stroke="#1a0a1f" stroke-width="9" stroke-linecap="round"/>`
    + many(46, 11, (r) => { const t = r(); return `<circle cx="${f1(t * 280 - 5)}" cy="${f1(50 + t * 130 + (r() - 0.5) * 70)}" r="${f1(5 + r() * 9)}" fill="#ff9cc8" fill-opacity="${(0.2 + r() * 0.25).toFixed(2)}"/>`; })
    + many(38, 23, (r) => `<path transform="translate(${f1(r() * W)} ${f1(160 + r() * 530)}) rotate(${f1(r() * 360)}) scale(${(0.6 + r() * 0.8).toFixed(2)})" d="M0 0C7-9 16-6 16 0S7 9 0 0z" fill="#ffb3d4" fill-opacity="${(0.25 + r() * 0.25).toFixed(2)}"/>`),
  space: () => `<defs>${grad('a', [[0, '#0b0b2e'], [0.6, '#140a35'], [1, '#05040f']])}${glow('n', '#8f4bff', 0.42)}${glow('k', '#1fb6ff', 0.3)}${glow('q', '#ff4fa3', 0.24)}</defs>${full('url(#a)')}<ellipse cx="110" cy="220" rx="240" ry="170" fill="url(#n)"/><ellipse cx="330" cy="420" rx="210" ry="190" fill="url(#k)"/><ellipse cx="230" cy="330" rx="170" ry="110" fill="url(#q)"/>`
    + many(150, 5, (r) => `<circle cx="${f1(r() * W)}" cy="${f1(r() * H)}" r="${f1(0.5 + r() * r() * 2.2)}" fill="#fff" fill-opacity="${(0.25 + r() * 0.55).toFixed(2)}"/>`)
    + `<g transform="translate(316 130) rotate(-18)"><circle r="34" fill="#7a5bd6" fill-opacity=".75"/><path d="M-34 0A34 34 0 0 0 34 0" fill="#3c2a86" fill-opacity=".7"/><ellipse rx="58" ry="11" fill="none" stroke="#ffd9a0" stroke-opacity=".55" stroke-width="4"/></g>`,
  city: () => `<defs>${grad('a', [[0, '#0a0722'], [0.6, '#2a0f4d'], [1, '#4a1458']])}${glow('s', '#ff5fa8', 0.5)}</defs>${full('url(#a)')}<circle cx="200" cy="470" r="240" fill="url(#s)"/>`
    + [[0, 62, 250], [56, 48, 330], [100, 70, 210], [166, 46, 380], [208, 64, 270], [268, 50, 350], [314, 86, 230]].map(([x, w, h], i) => `<rect x="${x}" y="${H - h}" width="${w}" height="${h}" fill="${i % 2 ? '#120a33' : '#0c0726'}"/>` + many(Math.floor(h / 11), 31 + i, (r) => `<rect x="${f1(x + 6 + Math.floor(r() * (w - 14) / 10) * 10)}" y="${f1(H - h + 10 + Math.floor(r() * (h - 20) / 14) * 14)}" width="5" height="7" fill="${['#35e0ff', '#ff4fa3', '#ffd166'][Math.floor(r() * 3)]}" fill-opacity=".42"/>`)).join('')
    + many(40, 41, (r) => `<circle cx="${f1(r() * W)}" cy="${f1(r() * 300)}" r="1" fill="#fff" fill-opacity=".5"/>`),
  aurora: () => `<defs>${grad('a', [[0, '#04142b'], [0.7, '#08263a'], [1, '#040d1c']])}${grad('g', [[0, 'rgba(62,232,161,0)'], [0.6, 'rgba(62,232,161,.34)'], [1, 'rgba(62,232,161,0)']])}${grad('p', [[0, 'rgba(160,107,255,0)'], [0.6, 'rgba(160,107,255,.36)'], [1, 'rgba(160,107,255,0)']])}</defs>${full('url(#a)')}`
    + many(80, 3, (r) => `<circle cx="${f1(r() * W)}" cy="${f1(r() * 480)}" r="${f1(0.5 + r())}" fill="#fff" fill-opacity=".5"/>`)
    + `<path d="M-20 60Q90 160 190 70T420 90V420Q310 330 200 400T-20 380z" fill="url(#g)"/><path d="M-20 200Q80 110 210 210T420 190V520Q300 440 190 520T-20 480z" fill="url(#p)"/><path d="M0 700V590l70-70 56 58 70-96 84 108 50-46 70 62v94z" fill="#030a17"/><path d="M196 482l22 28-16-4-10 12-14-12z" fill="#b9e6ff" fill-opacity=".35"/>`,
  gold: () => `<defs>${grad('a', [[0, '#1c1408'], [0.5, '#120d08'], [1, '#2a1c08']])}${grad('b', [[0, 'rgba(255,220,130,.34)'], [1, 'rgba(255,220,130,0)']])}${glow('f', '#ffc857', 0.4)}</defs>${full('url(#a)')}<path d="M60 0h24l110 620h-190z" fill="url(#b)"/><path d="M188 0h24l70 620h-164z" fill="url(#b)"/><path d="M316 0h24l56 620h-190z" fill="url(#b)"/><ellipse cx="200" cy="640" rx="260" ry="90" fill="url(#f)"/>`
    + many(90, 13, (r) => `<rect x="${f1(r() * W)}" y="${f1(r() * H)}" width="3" height="${f1(3 + r() * 5)}" transform="rotate(${f1(r() * 20 - 10)})" fill="#ffd97a" fill-opacity="${(0.2 + r() * 0.4).toFixed(2)}"/>`),
};
// line: 판정선 색(r,g,b)
export const LANE_THEMES = {
  ocean: { line: '94,234,212' }, sakura: { line: '255,158,205' }, space: { line: '196,160,255' },
  city: { line: '255,95,190' }, aurora: { line: '110,245,180' }, gold: { line: '255,209,102' },
};
const cache = new Map();
/** 테마 그림 주소(data URI). 기본 테마·모르는 이름은 null */
export function laneArt(theme) {
  if (!Object.hasOwn(ART, theme || '')) return null;
  if (!cache.has(theme)) cache.set(theme, 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice">${ART[theme]()}</svg>`));
  return cache.get(theme);
}
export const LANE_BASE_BG = 'linear-gradient(180deg,#0c0a28,#120e34)';
