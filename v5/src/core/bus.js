// 전역 이벤트 버스. 이벤트 이름 목록은 CONTRACT.md 참고.
const map = new Map();
export const bus = {
  on(name, fn) { if (!map.has(name)) map.set(name, new Set()); map.get(name).add(fn); return () => bus.off(name, fn); },
  off(name, fn) { map.get(name)?.delete(fn); },
  emit(name, data) { for (const fn of [...(map.get(name) || [])]) { try { fn(data); } catch (e) { console.error('[bus]', name, e); } } },
};
