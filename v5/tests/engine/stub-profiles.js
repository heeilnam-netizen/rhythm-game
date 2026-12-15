// 하네스 전용 Profiles 대역(캐릭터 팀 저장소와 분리해 엔진만 시험). 계약의 Profiles 모양만 흉내 낸다.
import { bus } from '../../src/core/bus.js';
export const DEFAULT_SETTINGS = { keys: 7, speed: 2.0, audioOffsetMs: 0, visualOffsetMs: 0, volume: 0.8, sfx: true, effects: true, laneCover: 0 };
let cur = null;
export const Profiles = {
  list: () => (cur ? [cur] : []), current: () => cur,
  create({ name, character }) { cur = { id: 'p1', name, character, settings: { ...DEFAULT_SETTINGS } }; bus.emit('profile:changed', cur); return cur; },
  select() {}, rename() {}, remove() {},
  update(fn) { if (cur) { fn(cur); window.__savedSettings = { ...cur.settings }; bus.emit('profile:changed', cur); } return cur; },
  exportJSON: () => '[]', importJSON: () => ({ added: 0, replaced: 0 }),
};
