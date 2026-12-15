// [소유: 캐릭터 팀] 캐릭터·아이템 카탈로그.
// 원칙: 설명은 실제로 보이는 것과 같게. 헤어는 '색'만 바뀜(모양 변경 이미지 없음).
// 가격 곡선: 처음 300별로 바로 하나 살 수 있고, 가장 비싼 것은 매일 몇 곡씩 3~5주. (tests/char/REPORT.md '경제' 참고)

export const CHARACTERS = [
  { id: 'ari', name: '아리', desc: '긴 웨이브 · 메인보컬', gender: 'f', hair: '#2a1f22' },
  { id: 'miru', name: '미루', desc: '긴 생머리 · 비주얼', gender: 'f', hair: '#b8a58c' },
  { id: 'sera', name: '세라', desc: '단발 · 시크 카리스마', gender: 'f', hair: '#17141a' },
  { id: 'haru', name: '하루', desc: '포니테일 · 댄서', gender: 'f', hair: '#6b4532' },
  { id: 'jun', name: '준', desc: '투블럭 · 파워 보컬', gender: 'm', hair: '#16141a' },
  { id: 'teo', name: '테오', desc: '가르마 · 감성 보컬', gender: 'm', hair: '#7d6a5c' },
];

export const SLOTS = [
  { id: 'outfit', label: '무대 의상', short: '의상' },
  { id: 'hair', label: '머리 색', short: '머리 색' },
  { id: 'inear', label: '인이어', short: '인이어' },
  { id: 'mic', label: '마이크', short: '마이크' },
  { id: 'acc', label: '액세서리', short: '액세서리' },
  { id: 'light', label: '조명', short: '조명' },
  { id: 'bg', label: '무대 배경', short: '배경' },
];
// 착용하지 않아도 되는 슬롯(빼기 가능). 나머지는 기본 아이템으로 되돌리기.
export const OPTIONAL_SLOTS = ['inear', 'mic', 'acc'];
export const DEFAULT_EQUIP = { outfit: 'outfit-basic', hair: 'hair-natural', inear: null, mic: null, acc: null, light: 'light-basic', bg: 'bg-basic' };
// 위치 조정이 되는 슬롯(그려 넣는 아이템)
export const ADJUSTABLE_SLOTS = ['inear', 'mic', 'acc'];

const O = (id, name, desc, price, extra = {}) => ({ id, slot: 'outfit', name, desc, price, ...extra });
const HC = (id, name, color, price, extra = {}) => ({ id, slot: 'hair', name, desc: '머리카락 색만 바뀌어요. 머리 모양은 그대로예요.', price, color, ...extra });

export const ITEMS = [
  // ── 무대 의상: 실제로 입은 전신 사진. 의상 사진은 웃는 얼굴 1장뿐이라, 표정은 무대의 '표정 카메라'로 보여 줘요.
  O('outfit-basic', '데뷔 의상', '처음부터 입고 있는 무대 의상이에요. 몸 전체로 기쁨·슬픔을 보여 줘요.', 0, { variant: null }),
  O('outfit-cheer', '치어 세트', '하늘색 치어 세트예요. 남자 캐릭터는 바시티 재킷이에요.', 600, { variant: 'cheer' }),
  O('outfit-dress', '반짝이 세트', '분홍 반짝이 옷이에요. 여자 캐릭터는 원피스나 재킷, 남자 캐릭터는 재킷이에요.', 900, { variant: 'dress' }),
  O('outfit-jacket', '라이더 재킷', '검정·빨강 라이더 재킷 세트예요.', 1200, { variant: 'jacket' }),
  O('outfit-holo', '홀로그램 재킷', '빛에 따라 무지갯빛으로 반짝이는 재킷 세트예요.', 1800, { variant: 'holo' }),

  // ── 머리 색 (머리카락 영역 마스크 안만 염색)
  HC('hair-natural', '원래 머리 색', null, 0, { desc: '캐릭터 원래 머리 색이에요.' }),
  HC('hair-pink', '벚꽃 핑크', '#ff7eb9', 350),
  HC('hair-lavender', '라벤더', '#b49cff', 350),
  HC('hair-mint', '민트', '#5fe0c8', 400),
  HC('hair-sky', '하늘 파랑', '#7cc4ff', 400),
  HC('hair-ash', '애쉬 블론드', '#e3d3b4', 500),
  HC('hair-silver', '실버', '#d9dde6', 550),
  HC('hair-red', '와인 레드', '#c0304f', 550),
  HC('hair-ombre', '분홍 투톤', '#ff6fb5', 800, { desc: '머리 끝으로 갈수록 분홍색이 진해져요. 머리 모양은 그대로예요.', ombre: true }),

  // ── 인이어 (양쪽 귀에 그려 넣음. 위치·크기 조정 가능)
  { id: 'inear-clear', slot: 'inear', name: '투명 인이어', desc: '투명한 셸 안에 은색 부품이 보이는 인이어예요.', price: 250, color: '#cfe8ff', shell: 'clear' },
  { id: 'inear-pink', slot: 'inear', name: '핑크 인이어', desc: '반짝이 펄 핑크 인이어예요.', price: 300, color: '#ff8cc6' },
  { id: 'inear-gold', slot: 'inear', name: '골드 인이어', desc: '금빛 페이스플레이트 인이어예요.', price: 450, color: '#f3c552' },
  { id: 'inear-galaxy', slot: 'inear', name: '은하수 인이어', desc: '보랏빛에 별이 박힌 인이어예요.', price: 600, color: '#6b4bff', stars: true },

  // ── 마이크
  { id: 'mic-headset-silver', slot: 'mic', name: '실버 헤드셋 마이크', desc: '귀에서 입으로 오는 얇은 헤드셋 마이크예요.', price: 300, kind: 'headset', color: '#d7dbe4' },
  { id: 'mic-headset-pink', slot: 'mic', name: '핑크 헤드셋 마이크', desc: '분홍색 헤드셋 마이크예요.', price: 400, kind: 'headset', color: '#ff7eb9' },
  { id: 'mic-hand-gold', slot: 'mic', name: '골드 핸드 마이크', desc: '손에 드는 금색 마이크예요.', price: 600, kind: 'hand', color: '#f3c552' },
  { id: 'mic-hand-crystal', slot: 'mic', name: '크리스털 핸드 마이크', desc: '보석이 박힌 핸드 마이크예요.', price: 900, kind: 'hand', color: '#bfe6ff', gems: true },

  // ── 액세서리
  { id: 'acc-hairpin', slot: 'acc', name: '별 머리핀', desc: '머리 옆에 꽂는 금색 별 핀이에요.', price: 250, anchor: 'hairSide' },
  { id: 'acc-ribbon', slot: 'acc', name: '리본 핀', desc: '머리 위쪽에 다는 분홍 리본이에요.', price: 400, anchor: 'headTop' },
  { id: 'acc-earring', slot: 'acc', name: '진주 귀걸이', desc: '양쪽 귀에 다는 진주 귀걸이예요.', price: 450, anchor: 'ears' },
  { id: 'acc-choker', slot: 'acc', name: '하트 목걸이', desc: '목에 꼭 맞는 하트 목걸이예요.', price: 550, anchor: 'neck' },
  { id: 'acc-sticker', slot: 'acc', name: '반짝이 볼 스티커', desc: '볼에 붙이는 작은 별·하트 스티커예요.', price: 300, anchor: 'cheek' },
  { id: 'acc-tiara', slot: 'acc', name: '왕관 티아라', desc: '보석이 박힌 은빛 티아라예요.', price: 1500, anchor: 'headTop' },

  // ── 조명
  { id: 'light-basic', slot: 'light', name: '하얀 스포트라이트', desc: '기본 하얀 조명이에요.', price: 0, colors: ['#ffffff', '#cfd8ff'] },
  { id: 'light-pink', slot: 'light', name: '핑크 조명', desc: '무대를 분홍빛으로 물들여요.', price: 300, colors: ['#ff6fb5', '#ffb3d9'] },
  { id: 'light-ocean', slot: 'light', name: '바다빛 조명', desc: '파랑·청록 빛이 물결처럼 흔들려요.', price: 450, colors: ['#35e0ff', '#3e7bff'] },
  { id: 'light-heart', slot: 'light', name: '하트 조명', desc: '하트 모양 빛이 무대 위에 떠올라요.', price: 700, colors: ['#ff4fa3', '#ffd1e8'], shape: 'heart' },
  { id: 'light-star', slot: 'light', name: '별빛 조명', desc: '별빛이 반짝이며 쏟아져요.', price: 900, colors: ['#ffd166', '#fff3c4'], shape: 'star' },
  { id: 'light-laser', slot: 'light', name: '레이저 쇼', desc: '초록·보라 레이저가 무대를 가로질러요.', price: 1300, colors: ['#3ee8a1', '#8f5bff'], shape: 'laser' },
  { id: 'light-rainbow', slot: 'light', name: '무지개 조명', desc: '무지갯빛 조명. 콤보 때 꽃가루가 더 많이 터져요.', price: 2000, colors: ['#ff4fa3', '#ffd166', '#3ee8a1', '#35e0ff', '#8f5bff'], shape: 'rainbow' },

  // ── 무대 배경 (캐릭터 뒤에 그려지는 무대)
  { id: 'bg-basic', slot: 'bg', name: '연습 무대', desc: '커튼이 있는 기본 무대예요.', price: 0 },
  { id: 'bg-neon', slot: 'bg', name: '네온 거리', desc: '네온사인이 반짝이는 무대예요.', price: 400 },
  { id: 'bg-sunset', slot: 'bg', name: '노을 바다', desc: '노을 지는 바다 앞 무대예요.', price: 600 },
  { id: 'bg-cherry', slot: 'bg', name: '벚꽃 길', desc: '벚꽃잎이 흩날리는 봄 무대예요.', price: 800 },
  { id: 'bg-galaxy', slot: 'bg', name: '은하수', desc: '별이 쏟아지는 우주 무대예요.', price: 1100 },
  { id: 'bg-arena', slot: 'bg', name: '돔 콘서트장', desc: '응원봉이 물결치는 돔 공연장이에요.', price: 2400 },
];

export const ITEM_BY_ID = Object.fromEntries(ITEMS.map((i) => [i.id, i]));
export const itemsOf = (slot) => ITEMS.filter((i) => i.slot === slot);
export const charById = (id) => CHARACTERS.find((c) => c.id === id) || CHARACTERS[0];
export const DEFAULT_OWNED = ITEMS.filter((i) => i.price === 0).map((i) => i.id);
export const TOTAL_PRICE = ITEMS.reduce((s, i) => s + i.price, 0);

// 옛(v4) 아이템 id → v5 id. 없는 것은 null → 가격만큼 별로 돌려줌(refund).
export const V4_ITEM_MAP = {
  'hair-natural': 'hair-natural', 'hair-blonde': 'hair-ash', 'hair-pink': 'hair-pink', 'hair-lavender': 'hair-lavender',
  'hair-mint': 'hair-mint', 'hair-silver': 'hair-silver', 'hair-special': 'hair-ombre',
  'outfit-basic': 'outfit-basic', 'outfit-cheer': 'outfit-cheer', 'outfit-dress': 'outfit-dress', 'outfit-jacket': 'outfit-jacket', 'outfit-holo': 'outfit-holo',
  'light-basic': 'light-basic', 'light-pink': 'light-pink', 'light-heart': 'light-heart', 'light-star': 'light-star', 'light-rainbow': 'light-rainbow',
  'bg-basic': 'bg-basic', 'bg-neon': 'bg-neon', 'bg-sunset': 'bg-sunset', 'bg-galaxy': 'bg-galaxy', 'bg-arena': 'bg-arena',
  'inear-pink': 'inear-pink', 'mic-gold': 'mic-hand-gold',
};
// 매핑이 없는 옛 아이템 환불 별 수
export const V4_REFUND = { 'outfit-star': 600, 'outfit-suit': 600, 'outfit-gown': 900 };
export const V4_CHAR_MAP = { 'idol-ari': 'ari', 'idol-miru': 'miru', 'idol-sera': 'sera', 'idol-haru': 'haru', 'idol-jun': 'jun', 'idol-teo': 'teo' };
