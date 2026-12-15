// [소유: 캐릭터 팀] 직접 그린 SVG: 인이어·마이크·액세서리, 무대 배경, 조명 모양.
// 아이템 좌표 단위: 얼굴 폭 = 100. 원점 = 기준점(귀·입·손·머리). avatar.js 가 캐릭터 이미지 좌표로 옮김.
let uid = 0;
const id = (p) => `${p}${++uid}`;

// ── 인이어(한쪽). side: -1 = 화면 왼쪽 귀, +1 = 화면 오른쪽 귀. 원점 = 귀 기준점(얼굴 윤곽의 귀 높이)
export function inearSVG(item, side = -1) {
  const c = item.color || '#cfe8ff';
  const g = id('ie'); const sh = id('is');
  const clear = item.shell === 'clear';
  const stars = item.stars ? `<circle cx="-2" cy="-3" r="0.9" fill="#fff"/><circle cx="3" cy="2" r="0.7" fill="#fff"/><circle cx="0" cy="5" r="0.6" fill="#ffe9a8"/>` : '';
  return `<g transform="scale(${side < 0 ? -1 : 1},1)">
  <defs>
    <radialGradient id="${g}" cx="35%" cy="30%" r="80%"><stop offset="0" stop-color="#fff" stop-opacity="${clear ? 0.9 : 0.85}"/><stop offset=".35" stop-color="${c}" stop-opacity="${clear ? 0.55 : 1}"/><stop offset="1" stop-color="${shade(c, -0.45)}" stop-opacity="${clear ? 0.7 : 1}"/></radialGradient>
    <linearGradient id="${sh}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
  </defs>
  <path d="M3 9 C 6 18, 4 30, -1 44" fill="none" stroke="${clear ? '#e9f2ff' : shade(c, -0.25)}" stroke-opacity="${clear ? 0.85 : 1}" stroke-width="1.6" stroke-linecap="round"/>
  <path d="M-6 -6 C -6 -12, 6 -13, 8 -5 C 10 2, 8 9, 2 10 C -4 11, -7 6, -7 1 Z" fill="url(#${g})" stroke="${shade(c, -0.55)}" stroke-width=".7"/>
  ${clear ? '<rect x="-3" y="-5" width="5" height="3" rx="1" fill="#9aa3b5"/><rect x="-2" y="0" width="4" height="4" rx="1" fill="#c2803a"/><circle cx="3" cy="4" r="1.3" fill="#5b6275"/>' : ''}
  ${stars}
  <path d="M-4 -6 C -1 -10, 4 -10, 6 -6" fill="none" stroke="url(#${sh})" stroke-width="1.4" stroke-linecap="round"/>
  <ellipse cx="-6" cy="1" rx="2.4" ry="3.2" fill="${shade(c, -0.3)}" opacity=".9"/>
</g>`;
}

// ── 헤드셋 마이크: 귀(ear) → 입 옆(tip) 까지 붐을 그림. 좌표는 '얼굴 폭=100' 단위, 원점=귀
export function headsetSVG(item, tip) {
  const c = item.color || '#d7dbe4';
  const g = id('hm');
  const tx = tip[0], ty = tip[1];
  const mx = tx * 0.55, my = ty * 0.95 + 6;
  return `<g>
  <defs><radialGradient id="${g}" cx="35%" cy="35%" r="70%"><stop offset="0" stop-color="#fff"/><stop offset=".5" stop-color="${c}"/><stop offset="1" stop-color="${shade(c, -0.5)}"/></radialGradient></defs>
  <path d="M0 0 Q ${mx} ${my} ${tx} ${ty}" fill="none" stroke="${shade(c, -0.35)}" stroke-width="2.6" stroke-linecap="round"/>
  <path d="M0 0 Q ${mx} ${my} ${tx} ${ty}" fill="none" stroke="${c}" stroke-width="1.4" stroke-linecap="round"/>
  <ellipse cx="0" cy="0" rx="6" ry="8" fill="url(#${g})" stroke="${shade(c, -0.5)}" stroke-width=".6"/>
  <g transform="translate(${tx} ${ty})"><ellipse rx="5.6" ry="4.6" fill="#2b2b33"/><ellipse rx="4.6" ry="3.6" fill="url(#${g})"/><path d="M-3 -1 h6 M-3 1 h6" stroke="#555" stroke-width=".5"/></g>
</g>`;
}

// ── 핸드 마이크. 원점 = 손(쥐는 곳)
export function handMicSVG(item) {
  const c = item.color || '#f3c552';
  const b = id('hb'); const gr = id('hg');
  const gems = item.gems ? [0, 1, 2, 3, 4].map((i) => `<circle cx="${-4 + i * 2}" cy="${-34 + (i % 2) * 2}" r="1.1" fill="${['#ff8cc6', '#7cc4ff', '#fff', '#b49cff', '#5fe0c8'][i]}"/>`).join('') : '';
  return `<g>
  <defs>
    <linearGradient id="${b}" x1="0" x2="1"><stop offset="0" stop-color="${shade(c, -0.45)}"/><stop offset=".35" stop-color="#fff"/><stop offset=".55" stop-color="${c}"/><stop offset="1" stop-color="${shade(c, -0.5)}"/></linearGradient>
    <radialGradient id="${gr}" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="#fff"/><stop offset=".45" stop-color="#c9ccd6"/><stop offset="1" stop-color="#5d6170"/></radialGradient>
  </defs>
  <path d="M-5 -30 L5 -30 L3.2 26 Q0 30 -3.2 26 Z" fill="url(#${b})" stroke="${shade(c, -0.6)}" stroke-width=".6"/>
  <rect x="-6.5" y="-33" width="13" height="5" rx="1.5" fill="${shade(c, -0.2)}" stroke="${shade(c, -0.6)}" stroke-width=".5"/>
  ${gems}
  <circle cx="0" cy="-44" r="11" fill="url(#${gr})" stroke="#4a4d58" stroke-width=".8"/>
  <path d="M-10 -44 h20 M-8 -50 h16 M-8 -38 h16 M0 -55 v22 M-6 -53 v18 M6 -53 v18" stroke="#6f7382" stroke-width=".45" opacity=".8"/>
  <ellipse cx="-4" cy="-49" rx="3.5" ry="2" fill="#fff" opacity=".7"/>
</g>`;
}

// ── 액세서리 (원점은 avatar.js 의 accAnchor 참고)
export function accSVG(item, side = 1) {
  const g = id('ac');
  switch (item.id) {
    case 'acc-hairpin': return `<g><defs><linearGradient id="${g}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff6c8"/><stop offset=".5" stop-color="#f3c552"/><stop offset="1" stop-color="#a86f12"/></linearGradient></defs>
      <path d="${starPath(0, 0, 11, 4.6, 5)}" fill="url(#${g})" stroke="#8a5a0c" stroke-width=".7"/><circle cx="-2.5" cy="-3" r="1.6" fill="#fff" opacity=".85"/>
      <path d="${starPath(13, 7, 5, 2.1, 5)}" fill="url(#${g})" stroke="#8a5a0c" stroke-width=".5"/></g>`;
    case 'acc-ribbon': return `<g><defs><linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffb3d9"/><stop offset="1" stop-color="#e2337f"/></linearGradient></defs>
      <path d="M0 0 C -10 -14, -26 -12, -24 0 C -26 12, -10 14, 0 0 Z" fill="url(#${g})" stroke="#a3185a" stroke-width=".8"/>
      <path d="M0 0 C 10 -14, 26 -12, 24 0 C 26 12, 10 14, 0 0 Z" fill="url(#${g})" stroke="#a3185a" stroke-width=".8"/>
      <path d="M-2 2 L -9 20 L -4 18 L -2 22 Z M2 2 L 9 20 L 4 18 L 2 22 Z" fill="#e2337f" stroke="#a3185a" stroke-width=".6"/>
      <ellipse cx="0" cy="0" rx="5" ry="6" fill="#ff8cc6" stroke="#a3185a" stroke-width=".8"/>
      <path d="M-18 -4 C -14 -8, -8 -7, -5 -3" stroke="#fff" stroke-opacity=".7" stroke-width="1.4" fill="none" stroke-linecap="round"/></g>`;
    case 'acc-tiara': return `<g><defs><linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".5" stop-color="#cfd6e6"/><stop offset="1" stop-color="#7b8499"/></linearGradient></defs>
      <path d="M-40 6 Q 0 -6 40 6 L 36 0 L 26 -6 L 18 -2 L 9 -12 L 0 -22 L -9 -12 L -18 -2 L -26 -6 L -36 0 Z" fill="url(#${g})" stroke="#5e6678" stroke-width=".8"/>
      <path d="M-40 6 Q 0 -6 40 6" fill="none" stroke="#5e6678" stroke-width="1.6"/>
      <circle cx="0" cy="-12" r="3.6" fill="#ff5fa8" stroke="#7a1b48" stroke-width=".6"/><circle cx="-1" cy="-13" r="1" fill="#fff"/>
      <circle cx="-18" cy="-4" r="2.2" fill="#7cc4ff" stroke="#24507a" stroke-width=".5"/><circle cx="18" cy="-4" r="2.2" fill="#7cc4ff" stroke="#24507a" stroke-width=".5"/>
      <circle cx="-30" cy="1" r="1.5" fill="#fff"/><circle cx="30" cy="1" r="1.5" fill="#fff"/></g>`;
    case 'acc-earring': return `<g transform="scale(${side < 0 ? -1 : 1},1)"><defs><radialGradient id="${g}" cx="35%" cy="30%" r="70%"><stop offset="0" stop-color="#fff"/><stop offset=".6" stop-color="#f4eee6"/><stop offset="1" stop-color="#b9ad9c"/></radialGradient></defs>
      <path d="M0 0 v8" stroke="#d9b55a" stroke-width="1.2"/><circle cx="0" cy="0" r="2" fill="#f3c552"/><circle cx="0" cy="13" r="5.4" fill="url(#${g})" stroke="#a89a85" stroke-width=".5"/></g>`;
    case 'acc-choker': return `<g><defs><linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff8cc6"/><stop offset="1" stop-color="#c2185b"/></linearGradient></defs>
      <path d="M-27 -6 Q 0 10 27 -6" fill="none" stroke="#1b1424" stroke-width="3.6" stroke-linecap="round"/>
      <path d="M-27 -6 Q 0 10 27 -6" fill="none" stroke="#3a2c4a" stroke-width="1.4" stroke-linecap="round"/>
      <path d="M0 4 v3" stroke="#d9b55a" stroke-width="1"/>
      <path d="M0 18 C -10 11, -8 4, -3.5 5 C -1.5 5.5, 0 7, 0 8.5 C 0 7, 1.5 5.5, 3.5 5 C 8 4, 10 11, 0 18 Z" fill="url(#${g})" stroke="#7a1b48" stroke-width=".6"/>
      <ellipse cx="-3" cy="8.5" rx="1.6" ry="1" fill="#fff" opacity=".8"/></g>`;
    case 'acc-sticker': return `<g opacity=".95"><path d="${starPath(0, 0, 4.6, 2, 5)}" fill="#ffd166" stroke="#c58a00" stroke-width=".4"/>
      <path d="M7 6 C 3 3, 4 0, 6 0.5 C 7 1, 7 2, 7 2.5 C 7 2, 7.5 1, 8.5 0.5 C 10.5 0, 11 3, 7 6 Z" fill="#ff6fb5" stroke="#b02a6c" stroke-width=".4"/>
      <circle cx="-5" cy="7" r="1.1" fill="#7cc4ff"/></g>`;
    default: return '';
  }
}

export function starPath(cx, cy, R, r, n) {
  let d = '';
  for (let i = 0; i < n * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / n; const rr = i % 2 ? r : R;
    d += (i ? 'L' : 'M') + (cx + Math.cos(a) * rr).toFixed(2) + ' ' + (cy + Math.sin(a) * rr).toFixed(2) + ' ';
  }
  return d + 'Z';
}
const HEART = 'M0 9 C -12 1, -9 -8, -3.5 -7 C -1.5 -6.6, 0 -5, 0 -3.5 C 0 -5, 1.5 -6.6, 3.5 -7 C 9 -8, 12 1, 0 9 Z';
export const heartPath = HEART;

export function shade(hex, amt) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const f = (v) => Math.round(amt < 0 ? v * (1 + amt) : v + (255 - v) * amt);
  r = f(r); g = f(g); b = f(b);
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}

// ── 무대 배경. 꽉 차는 SVG(preserveAspectRatio slice) + CSS 애니메이션 클래스
function rng(seed) { let s = seed; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }
export function stageSVG(bgId) {
  const R = rng(bgId.length * 977 + 13);
  const W = 1600, H = 900; const g = id('bg');
  const floor = (top, bot, glow) => `<defs><radialGradient id="${g}f" cx="50%" cy="0%" r="70%"><stop offset="0" stop-color="${glow}" stop-opacity=".55"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/></radialGradient><linearGradient id="${g}fl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bot}"/></linearGradient></defs>
    <path d="M0 690 L1600 690 L1600 900 L0 900 Z" fill="url(#${g}fl)"/><ellipse cx="800" cy="735" rx="560" ry="70" fill="url(#${g}f)"/>
    <path d="M0 690 H1600" stroke="${glow}" stroke-opacity=".5" stroke-width="3"/>`;
  let body = '';
  switch (bgId) {
    case 'bg-neon': {
      body = `<rect width="${W}" height="${H}" fill="#07081f"/>`;
      for (let i = 0; i < 14; i++) { const x = i * 120 + R() * 40 - 20, h = 180 + R() * 300; body += `<rect x="${x}" y="${690 - h}" width="${90 + R() * 40}" height="${h}" fill="#10123a" stroke="#1d2160"/>`; for (let k = 0; k < 10; k++) if (R() > 0.55) body += `<rect x="${x + 10 + (k % 3) * 26}" y="${690 - h + 16 + Math.floor(k / 3) * 34}" width="14" height="18" fill="${R() > 0.5 ? '#ffd166' : '#35e0ff'}" opacity="${0.25 + R() * 0.4}"/>`; }
      body += `<g class="ch-neon-sign" fill="none" stroke-linecap="round" stroke-linejoin="round">
        <path d="${HEART}" transform="translate(330 300) scale(9)" stroke="#ff4fa3" stroke-width=".55" filter="url(#${g}glow)"/>
        <path d="${starPath(1270, 280, 70, 30, 5)}" stroke="#35e0ff" stroke-width="5" filter="url(#${g}glow)"/>
        <path d="M640 210 h320 M640 250 h320" stroke="#b47bff" stroke-width="6" filter="url(#${g}glow)"/>
        <circle cx="800" cy="230" r="9" fill="#fff"/></g>
        <defs><filter id="${g}glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`;
      body += floor('#1a0f3d', '#05040f', '#ff4fa3');
      for (let i = -8; i <= 8; i++) body += `<path d="M800 690 L${800 + i * 140} 900" stroke="#ff4fa3" stroke-opacity=".35" stroke-width="2"/>`;
      for (let i = 0; i < 5; i++) body += `<path d="M0 ${700 + i * i * 9} H1600" stroke="#35e0ff" stroke-opacity=".25" stroke-width="1.5"/>`;
      break;
    }
    case 'bg-sunset': {
      body = `<defs><linearGradient id="${g}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b1b5e"/><stop offset=".45" stop-color="#ff6f91"/><stop offset=".7" stop-color="#ffb36b"/><stop offset="1" stop-color="#ffd59a"/></linearGradient>
        <linearGradient id="${g}w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff9a7a"/><stop offset="1" stop-color="#3b2a6a"/></linearGradient></defs>
        <rect width="${W}" height="560" fill="url(#${g}s)"/><circle cx="800" cy="520" r="120" fill="#fff1c1" opacity=".95"/>
        <rect y="540" width="${W}" height="150" fill="url(#${g}w)"/>`;
      for (let i = 0; i < 16; i++) body += `<path d="M${560 + R() * 480} ${555 + i * 9} h${40 + R() * 90}" stroke="#fff1c1" stroke-opacity="${0.6 - i * 0.03}" stroke-width="3" stroke-linecap="round"/>`;
      body += `<path d="M0 420 Q 120 380 260 430 T 520 450 L520 560 L0 560 Z" fill="#3d2a5c" opacity=".7"/><path d="M1600 430 Q 1450 370 1300 440 T 1060 460 L1060 560 L1600 560 Z" fill="#3d2a5c" opacity=".7"/>`;
      body += floor('#6b3f5a', '#21122d', '#ffd59a');
      break;
    }
    case 'bg-cherry': {
      body = `<defs><linearGradient id="${g}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd6ea"/><stop offset=".6" stop-color="#ffe9f3"/><stop offset="1" stop-color="#cdeaff"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#${g}s)"/>`;
      const tree = (x, s) => { let t = `<path d="M${x} 690 C ${x - 10} 560, ${x + 20} 470, ${x - 30} 360 M${x - 4} 520 C ${x + 60} 470, ${x + 110} 440, ${x + 160} 420 M${x - 10} 450 C ${x - 80} 410, ${x - 120} 380, ${x - 170} 370" stroke="#6b4a4f" stroke-width="${18 * s}" fill="none" stroke-linecap="round"/>`; for (let i = 0; i < 40; i++) t += `<circle cx="${x - 200 * s + R() * 400 * s}" cy="${300 + R() * 200}" r="${26 + R() * 36}" fill="${['#ffb7d5', '#ffc9e0', '#ff9cc6', '#fff0f6'][i % 4]}" opacity=".9"/>`; return t; };
      body += tree(170, 1) + tree(1430, 1);
      body += floor('#f3c7d9', '#b98aa6', '#ffffff');
      break;
    }
    case 'bg-galaxy': {
      body = `<defs><radialGradient id="${g}n" cx="30%" cy="35%" r="60%"><stop offset="0" stop-color="#7a3cff" stop-opacity=".55"/><stop offset="1" stop-color="#7a3cff" stop-opacity="0"/></radialGradient><radialGradient id="${g}m" cx="75%" cy="25%" r="45%"><stop offset="0" stop-color="#ff4fa3" stop-opacity=".45"/><stop offset="1" stop-color="#ff4fa3" stop-opacity="0"/></radialGradient></defs>
        <rect width="${W}" height="${H}" fill="#04031a"/><rect width="${W}" height="${H}" fill="url(#${g}n)"/><rect width="${W}" height="${H}" fill="url(#${g}m)"/>
        <path d="M-50 600 Q 600 300 1650 120" stroke="#d9c8ff" stroke-opacity=".18" stroke-width="140" fill="none"/>`;
      body += '<g class="ch-twinkle">'; for (let i = 0; i < 160; i++) body += `<circle cx="${R() * W}" cy="${R() * 680}" r="${R() < 0.1 ? 2.6 : 0.6 + R() * 1.3}" fill="#fff" opacity="${0.4 + R() * 0.6}"/>`; body += '</g>';
      body += `<circle cx="1320" cy="180" r="46" fill="#ffd8a8"/><circle cx="1335" cy="170" r="44" fill="#04031a" opacity=".55"/>`;
      body += floor('#1b1050', '#020110', '#b47bff');
      break;
    }
    case 'bg-arena': {
      body = `<defs><radialGradient id="${g}d" cx="50%" cy="0%" r="90%"><stop offset="0" stop-color="#2a1f6b"/><stop offset="1" stop-color="#05041a"/></radialGradient></defs><rect width="${W}" height="${H}" fill="url(#${g}d)"/>
        <path d="M0 260 Q 800 -60 1600 260" fill="none" stroke="#3b3290" stroke-width="5"/><path d="M0 330 Q 800 20 1600 330" fill="none" stroke="#2b2475" stroke-width="3"/>
        <rect x="80" y="170" width="300" height="170" rx="8" fill="#0f0b33" stroke="#4b3fb0" stroke-width="4"/><rect x="1220" y="170" width="300" height="170" rx="8" fill="#0f0b33" stroke="#4b3fb0" stroke-width="4"/>
        <rect x="96" y="186" width="268" height="138" fill="#ff4fa3" opacity=".25"/><rect x="1236" y="186" width="268" height="138" fill="#35e0ff" opacity=".25"/>`;
      body += '<g class="ch-crowd">';
      for (let row = 0; row < 7; row++) { const y = 420 + row * 38; const n = 40 + row * 6; for (let i = 0; i < n; i++) { const x = (i + R() * 0.6) * (W / n); const col = ['#ff4fa3', '#35e0ff', '#ffd166', '#b47bff'][(i + row) % 4]; body += `<g style="--d:${((i * 0.07 + row * 0.13) % 1.6).toFixed(2)}s"><path d="M${x} ${y + 20} v-14" stroke="#1a1540" stroke-width="3"/><circle cx="${x}" cy="${y}" r="${3 + row * 0.5}" fill="${col}"/></g>`; } }
      body += '</g>';
      body += floor('#211a5a', '#07051a', '#ffd166');
      break;
    }
    default: { // bg-basic: 커튼 무대
      body = `<defs><linearGradient id="${g}c" x1="0" x2="1"><stop offset="0" stop-color="#3a0c3f"/><stop offset=".5" stop-color="#7a1c5f"/><stop offset="1" stop-color="#3a0c3f"/></linearGradient><radialGradient id="${g}b" cx="50%" cy="40%" r="60%"><stop offset="0" stop-color="#3b2a80"/><stop offset="1" stop-color="#0d0b2b"/></radialGradient></defs>
        <rect width="${W}" height="${H}" fill="url(#${g}b)"/>`;
      for (let i = 0; i < 7; i++) body += `<rect x="${i * 46}" y="0" width="46" height="700" fill="url(#${g}c)"/><rect x="${W - (i + 1) * 46}" y="0" width="46" height="700" fill="url(#${g}c)"/>`;
      body += `<path d="M0 0 H1600 V70 Q 1200 120 800 80 Q 400 120 0 70 Z" fill="#6a1752"/><path d="M0 70 Q 400 120 800 80 Q 1200 120 1600 70" stroke="#ffd166" stroke-opacity=".5" stroke-width="4" fill="none"/>`;
      body += floor('#4a2c2a', '#160c10', '#ffe6b3');
    }
  }
  return `<svg class="ch-bg-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMax slice" aria-hidden="true">${body}</svg>`;
}

// 상점 썸네일용 작은 그림
export function itemIconSVG(item) {
  if (item.slot === 'inear') return `<svg viewBox="-16 -16 32 32">${inearSVG(item, 1)}</svg>`;
  if (item.slot === 'mic') return item.kind === 'hand' ? `<svg viewBox="-34 -60 68 92"><g transform="rotate(-25)">${handMicSVG(item)}</g></svg>` : `<svg viewBox="-12 -12 60 44">${headsetSVG(item, [40, 22])}</svg>`;
  if (item.slot === 'acc') {
    const vb = { 'acc-tiara': '-44 -26 88 40', 'acc-choker': '-32 -14 64 36', 'acc-earring': '-12 -6 24 28', 'acc-ribbon': '-28 -16 56 40', 'acc-sticker': '-8 -8 22 18', 'acc-hairpin': '-14 -14 34 30' }[item.id] || '-20 -20 40 40';
    return `<svg viewBox="${vb}">${accSVG(item)}</svg>`;
  }
  if (item.slot === 'light') {
    const cs = item.colors || ['#fff'];
    return `<svg viewBox="0 0 100 70">${cs.map((c, i) => `<path d="M${50 + (i - (cs.length - 1) / 2) * 16} 0 L${20 + i * 60 / Math.max(1, cs.length - 1)} 70 L${36 + i * 60 / Math.max(1, cs.length - 1)} 70 Z" fill="${c}" opacity=".55"/>`).join('')}${item.shape === 'heart' ? `<path d="${HEART}" transform="translate(50 40) scale(1.8)" fill="#ff4fa3"/>` : item.shape === 'star' ? `<path d="${starPath(50, 40, 14, 6, 5)}" fill="#ffd166"/>` : ''}<rect x="35" y="0" width="30" height="6" rx="2" fill="#333"/></svg>`;
  }
  if (item.slot === 'bg') return stageSVG(item.id);
  return '';
}
