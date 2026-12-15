// [소유: 온라인 팀] 방 코드: 혼동 문자(0/O/1/I) 뺀 32자 × 6자리 ≈ 10억 가지. 표시는 K7Q-2ZP
export const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export function newRoomCode() {
  const r = new Uint8Array(6); crypto.getRandomValues(r);
  return Array.from(r, (b) => CODE_ALPHABET[b & 31]).join('');
}
/** 입력 → 'K7Q2ZP' 또는 오류 {error} */
export function parseRoomCode(input) {
  const s = String(input || '').toUpperCase().replace(/[\s\-_.]/g, '');
  if (!s) return { error: 'empty' };
  if (s.length !== 6) return { error: 'length' };
  if (![...s].every((c) => CODE_ALPHABET.includes(c))) return { error: 'chars' };
  return { code: s };
}
export const formatCode = (c) => (c && c.length === 6 ? c.slice(0, 3) + '-' + c.slice(3) : c || '');
export function codeFromHash(hash = location.hash) {
  const m = /[#&]room=([A-Za-z0-9-]{6,8})/.exec(hash || '');
  if (!m) return null; const p = parseRoomCode(m[1]); return p.code || null;
}
// 공개 주소(빌드 때 deploy/public-url.txt 에서 넣음). 내 PC(file://, localhost, 집 IP)에서 열었을 때도
// QR·링크는 이 공개 주소를 가리켜야 다른 기기가 들어올 수 있다.
export const PUBLIC_URL = typeof __PUBLIC_URL__ !== 'undefined' ? __PUBLIC_URL__ : '';
export function isLocalPage() {
  if (location.protocol !== 'https:') return true;
  return /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(location.hostname);
}
export function roomLink(code) {
  if (isLocalPage() && PUBLIC_URL) return PUBLIC_URL.replace(/#.*$/, '') + '#room=' + code;
  return location.origin + location.pathname + location.search + '#room=' + code;
}
export function randomId(n = 16) {
  const r = new Uint8Array(n); crypto.getRandomValues(r);
  return Array.from(r, (b) => b.toString(16).padStart(2, '0')).join('');
}
