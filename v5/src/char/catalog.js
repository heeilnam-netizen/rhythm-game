// [소유: 캐릭터 팀] 캐릭터·아이템 카탈로그.
// 원칙: 설명은 실제로 보이는 것과 같게. 헤어는 '색'만 바뀜(모양 변경 이미지 없음).
// 가격 곡선: 처음 300별로 바로 하나 살 수 있고, 가장 비싼 것은 매일 몇 곡씩 3~5주. (tests/char/REPORT.md '경제' 참고)

export const CHARACTERS = [
  { id: 'ari', name: '아리', desc: '긴 웨이브 · 메인보컬', gender: 'f', hair: '#2a1f22' },
  { id: 'miru', name: '미루', desc: '긴 생머리 · 비주얼', gender: 'f', hair: '#b8a58c' },
  { id: 'sera', name: '세라', desc: '갈색 단발 · 시크 카리스마', gender: 'f', hair: '#4a2a22' },
  { id: 'haru', name: '하루', desc: '포니테일 · 댄서', gender: 'f', hair: '#4a2a1e' },
  { id: 'jun', name: '준', desc: '내린 머리 · 파워 보컬', gender: 'm', hair: '#4a3222' },
  { id: 'teo', name: '테오', desc: '가르마 · 감성 보컬', gender: 'm', hair: '#16141a' },
];

export const SLOTS = [
  { id: 'outfit', label: '무대 의상', short: '의상' },
  { id: 'inear', label: '인이어', short: '인이어' },
  { id: 'mic', label: '마이크', short: '마이크' },
  { id: 'acc', label: '액세서리', short: '액세서리' },
  { id: 'light', label: '조명', short: '조명' },
  { id: 'bg', label: '무대 배경', short: '무대 배경' },
  { id: 'lane', label: '건반 배경', short: '건반 배경' },
];
// 착용하지 않아도 되는 슬롯(빼기 가능). 나머지는 기본 아이템으로 되돌리기.
export const OPTIONAL_SLOTS = ['inear', 'mic', 'acc'];
export const DEFAULT_EQUIP = { outfit: 'outfit-basic', inear: null, mic: null, acc: null, light: 'light-basic', bg: 'bg-basic', lane: 'lane-basic' };
// 위치 조정이 되는 슬롯(그려 넣는 아이템)
export const ADJUSTABLE_SLOTS = ['inear', 'mic', 'acc'];

const O = (id, name, desc, price, extra = {}) => ({ id, slot: 'outfit', name, desc, price, ...extra });

export const ITEMS = [
  // ── 무대 의상: 실제로 입은 전신 사진. 의상마다 표정 4종(기본·웃음·걱정·울음)이 있어요.
  O('outfit-basic', '데뷔 의상', '처음부터 입고 있는 무대 의상이에요.', 0, { variant: 'basic' }),
  O('outfit-cheer', '치어 세트', '하늘색 치어 세트예요. 남자 캐릭터는 바시티 재킷이에요.', 600, { variant: 'cheer' }),
  O('outfit-dress', '반짝이 세트', '연보라 반짝이 옷이에요. 여자 캐릭터는 원피스, 남자 캐릭터는 재킷이에요.', 900, { variant: 'dress' }),
  O('outfit-jacket', '라이더 재킷', '검정·빨강 라이더 재킷 세트예요.', 1200, { variant: 'jacket' }),
  O('outfit-holo', '홀로그램 재킷', '빛에 따라 무지갯빛으로 반짝이는 재킷 세트예요.', 1800, { variant: 'holo' }),

  // ── 인이어 (양쪽 귀에 그려 넣음. 위치·크기 조정 가능)
  { id: 'inear-clear', slot: 'inear', name: '투명 인이어', desc: '투명한 셸 안에 크리스털 조각이 반짝이는 인이어예요.', price: 250, color: '#cfe8ff', shell: 'clear', shop: 'shop-inear-crystal', worn: 'worn-inear-crystal', ratio: 1.344, tip: 'left' },
  { id: 'inear-pink', slot: 'inear', name: '핑크 인이어', desc: '반짝이 펄 핑크 인이어예요.', price: 300, color: '#ff8cc6', shop: 'shop-inear-pink', worn: 'worn-inear-pink', ratio: 1.24, tip: 'left' },
  { id: 'inear-black', slot: 'inear', name: '블랙 골드 인이어', desc: '검은 셸에 금가루가 뿌려진 인이어예요.', price: 400, color: '#1a1a1f', shop: 'shop-inear-black', worn: 'worn-inear-black', ratio: 1.43, tip: 'right' },
  { id: 'inear-gold', slot: 'inear', name: '골드 인이어', desc: '금빛 페이스플레이트 인이어예요.', price: 450, color: '#f3c552' },
  { id: 'inear-galaxy', slot: 'inear', name: '은하수 인이어', desc: '보랏빛에 별이 박힌 인이어예요.', price: 600, color: '#6b4bff', stars: true },

  // ── 마이크
  { id: 'mic-headset-silver', slot: 'mic', name: '실버 헤드셋 마이크', desc: '귀에서 입으로 오는 얇은 헤드셋 마이크예요.', price: 300, kind: 'headset', color: '#d7dbe4', shop: 'shop-mic-headset' },
  { id: 'mic-headset-pink', slot: 'mic', name: '핑크 헤드셋 마이크', desc: '분홍색 헤드셋 마이크예요.', price: 400, kind: 'headset', color: '#ff7eb9' },
  { id: 'mic-hand-gold', slot: 'mic', name: '골드 스탠드 마이크', desc: '캐릭터 옆에 세우는 금색 마이크예요.', price: 600, kind: 'hand', color: '#f3c552', prop: 'stand', ratio: 2.909, shop: 'shop-mic-gold', worn: 'worn-mic-gold' },
  { id: 'mic-hand-crystal', slot: 'mic', name: '크리스털 스탠드 마이크', desc: '보석이 박힌 은빛 마이크를 캐릭터 옆에 세워요.', price: 900, kind: 'hand', color: '#d7dbe4', prop: 'stand', ratio: 2.926, shop: 'shop-mic-silver', worn: 'worn-mic-silver' },
  { id: 'mic-hand-holo', slot: 'mic', name: '홀로그램 스탠드 마이크', desc: '무지갯빛 마이크를 캐릭터 옆에 세워요.', price: 1100, kind: 'hand', color: '#b9c8ff', prop: 'stand', ratio: 2.909, shop: 'shop-mic-holo', worn: 'worn-mic-holo' },

  // ── 액세서리
  { id: 'acc-hairpin', slot: 'acc', name: '별 머리핀', desc: '머리 옆에 꽂는 금색 별 핀이에요.', price: 250, anchor: 'hairSide' },
  { id: 'acc-ribbon', slot: 'acc', name: '리본 핀', desc: '머리 위쪽에 다는 분홍 리본이에요.', price: 400, anchor: 'headTop' },
  { id: 'acc-earring', slot: 'acc', name: '진주 귀걸이', desc: '양쪽 귀에 다는 진주 귀걸이예요.', price: 450, anchor: 'ears' },
  { id: 'acc-choker', slot: 'acc', name: '하트 목걸이', desc: '목에 꼭 맞는 하트 목걸이예요.', price: 550, anchor: 'neck' },
  { id: 'acc-sticker', slot: 'acc', name: '반짝이 볼 스티커', desc: '볼에 붙이는 작은 별·하트 스티커예요.', price: 300, anchor: 'cheek' },
  { id: 'acc-tiara', slot: 'acc', name: '왕관 티아라', desc: '보석이 박힌 은빛 티아라예요.', price: 1500, anchor: 'headTop' },
  { id: 'acc-stick-heart', slot: 'acc', name: '하트 응원봉', desc: '캐릭터 옆에서 흔들리는 하트 응원봉이에요.', price: 500, prop: 'float', ratio: 1.977, shop: 'shop-lightstick-heart', worn: 'worn-lightstick-heart' },
  { id: 'acc-stick-star', slot: 'acc', name: '별 응원봉', desc: '캐릭터 옆에서 흔들리는 별 응원봉이에요.', price: 500, prop: 'float', ratio: 1.947, shop: 'shop-lightstick-star', worn: 'worn-lightstick-star' },

  // ── 조명
  { id: 'light-basic', slot: 'light', name: '하얀 스포트라이트', desc: '기본 하얀 조명이에요.', price: 0, colors: ['#ffffff', '#cfd8ff'] },
  { id: 'light-pink', slot: 'light', name: '핑크 조명', desc: '무대를 분홍빛으로 물들여요.', price: 300, colors: ['#ff6fb5', '#ffb3d9'], photo: 'light-pink' },
  { id: 'light-ocean', slot: 'light', name: '바다빛 조명', desc: '파랑·청록 빛이 물결처럼 흔들려요.', price: 450, colors: ['#35e0ff', '#3e7bff'] },
  { id: 'light-heart', slot: 'light', name: '하트 조명', desc: '하트 모양 빛이 무대 위에 떠올라요.', price: 700, colors: ['#ff4fa3', '#ffd1e8'], shape: 'heart', photo: 'light-heart' },
  { id: 'light-star', slot: 'light', name: '별빛 조명', desc: '별빛이 반짝이며 쏟아져요.', price: 900, colors: ['#ffd166', '#fff3c4'], shape: 'star', photo: 'light-star' },
  { id: 'light-laser', slot: 'light', name: '레이저 쇼', desc: '초록·보라 레이저가 무대를 가로질러요.', price: 1300, colors: ['#3ee8a1', '#8f5bff'], shape: 'laser' },
  { id: 'light-rainbow', slot: 'light', name: '무지개 조명', desc: '무지갯빛 조명. 콤보 때 꽃가루가 더 많이 터져요.', price: 2000, colors: ['#ff4fa3', '#ffd166', '#3ee8a1', '#35e0ff', '#8f5bff'], shape: 'rainbow', photo: 'light-rainbow' },

  // ── 무대 배경 (캐릭터 뒤에 그려지는 무대)
  { id: 'bg-basic', slot: 'bg', name: '보랏빛 무대', desc: '보랏빛 조명이 켜진 기본 무대예요.', price: 0, photo: 'bg-purple' },
  { id: 'bg-neon', slot: 'bg', name: '네온 거리', desc: '네온사인이 반짝이는 무대예요.', price: 400, photo: 'bg-neon' },
  { id: 'bg-sunset', slot: 'bg', name: '노을 바다', desc: '노을 지는 바다 앞 무대예요.', price: 600, photo: 'bg-sunset' },
  { id: 'bg-cherry', slot: 'bg', name: '벚꽃 길', desc: '벚꽃잎이 흩날리는 봄 무대예요.', price: 800 },
  { id: 'bg-galaxy', slot: 'bg', name: '은하수', desc: '별이 쏟아지는 우주 무대예요.', price: 1100, photo: 'bg-galaxy' },
  { id: 'bg-arena', slot: 'bg', name: '돔 콘서트장', desc: '응원봉이 물결치는 돔 공연장이에요.', price: 2400, photo: 'bg-arena' },

  // ── 건반 배경 (노트가 내려오는 길. 그림은 lanes.js)
  { id: 'lane-basic', slot: 'lane', name: '기본 건반', desc: '처음부터 쓰는 남색 건반 배경이에요.', price: 0, theme: null },
  { id: 'lane-ocean', slot: 'lane', name: '깊은 바다', desc: '물방울이 떠오르는 바닷속이에요.', price: 400, theme: 'ocean' },
  { id: 'lane-sakura', slot: 'lane', name: '벚꽃 밤', desc: '달빛 아래 벚꽃잎이 흩날려요.', price: 500, theme: 'sakura' },
  { id: 'lane-space', slot: 'lane', name: '우주 여행', desc: '성운과 고리 행성이 보이는 우주예요.', price: 700, theme: 'space' },
  { id: 'lane-city', slot: 'lane', name: '네온 도시', desc: '창문마다 불이 켜진 밤 도시예요.', price: 800, theme: 'city' },
  { id: 'lane-aurora', slot: 'lane', name: '오로라', desc: '초록·보라 오로라가 흐르는 밤하늘이에요.', price: 1000, theme: 'aurora' },
  { id: 'lane-gold', slot: 'lane', name: '골드 스테이지', desc: '금빛 조명과 금가루가 쏟아지는 무대예요.', price: 1500, theme: 'gold' },
];

export const ITEM_BY_ID = Object.fromEntries(ITEMS.map((i) => [i.id, i]));
export const itemsOf = (slot) => ITEMS.filter((i) => i.slot === slot);
export const charById = (id) => CHARACTERS.find((c) => c.id === id) || CHARACTERS[0];
export const DEFAULT_OWNED = ITEMS.filter((i) => i.price === 0).map((i) => i.id);
export const TOTAL_PRICE = ITEMS.reduce((s, i) => s + i.price, 0);

// ── 관리자 가격 설정: 기본 가격과 다른 것만 {아이템 id: 별} 로 공유. 처음부터 주는 아이템(0별)은 바꿀 수 없음.
export const PRICE_MIN = 10; export const PRICE_MAX = 99990;
export const BASE_PRICE = Object.fromEntries(ITEMS.map((i) => [i.id, i.price]));
export function cleanPrices(m) {
  const out = {};
  for (const it of ITEMS) {
    const base = BASE_PRICE[it.id]; const v = m && typeof m === 'object' && typeof m[it.id] === 'number' ? Math.round(m[it.id]) : NaN;
    if (!base || !Number.isFinite(v)) continue;
    const n = Math.min(PRICE_MAX, Math.max(PRICE_MIN, v)); if (n !== base) out[it.id] = n;
  }
  return out;
}
export function applyPrices(m) { const c = cleanPrices(m); for (const it of ITEMS) it.price = c[it.id] ?? BASE_PRICE[it.id]; }

// 2026-12-19 머리 색 판매 종료: 산 사람에게 돌려주는 별(산 가격 그대로)
export const RETIRED_REFUND = { 'hair-pink': 350, 'hair-lavender': 350, 'hair-mint': 400, 'hair-sky': 400, 'hair-ash': 500, 'hair-silver': 550, 'hair-red': 550, 'hair-ombre': 800 };

// 옛(v4) 아이템 id → v5 id. 없는 것은 null → 가격만큼 별로 돌려줌(refund).
export const V4_ITEM_MAP = {
  'hair-blonde': 'hair-ash', 'hair-pink': 'hair-pink', 'hair-lavender': 'hair-lavender',
  'hair-mint': 'hair-mint', 'hair-silver': 'hair-silver', 'hair-special': 'hair-ombre',
  'outfit-basic': 'outfit-basic', 'outfit-cheer': 'outfit-cheer', 'outfit-dress': 'outfit-dress', 'outfit-jacket': 'outfit-jacket', 'outfit-holo': 'outfit-holo',
  'light-basic': 'light-basic', 'light-pink': 'light-pink', 'light-heart': 'light-heart', 'light-star': 'light-star', 'light-rainbow': 'light-rainbow',
  'bg-basic': 'bg-basic', 'bg-neon': 'bg-neon', 'bg-sunset': 'bg-sunset', 'bg-galaxy': 'bg-galaxy', 'bg-arena': 'bg-arena',
  'inear-pink': 'inear-pink', 'mic-gold': 'mic-hand-gold',
};
// 매핑이 없는 옛 아이템 환불 별 수
export const V4_REFUND = { 'outfit-star': 600, 'outfit-suit': 600, 'outfit-gown': 900 };
export const V4_CHAR_MAP = { 'idol-ari': 'ari', 'idol-miru': 'miru', 'idol-sera': 'sera', 'idol-haru': 'haru', 'idol-jun': 'jun', 'idol-teo': 'teo' };
