// [소유: 엔진 팀] 악보 비교 화면의 건반 소리(화면과 떼어 두어 따로 시험할 수 있음)
/** from 뒤부터 until 까지 소리 낼 노트(시간 순서로 정렬된 목록) */
export function dueNotes(notes, from, until) { const out = []; for (const n of notes) { if (n.time > until) break; if (n.time > from) out.push(n); } return out; }

/** 건반 소리: 노래에 묻히지 않게 모두 또렷한 높이로, 종류마다 다르게(노래=띵, 쿵=낮은 톡, 짝=치익, 하이햇=칙) */
export function keySound(bus, at, src) {
  const kind = String(src || 'vocal').replace('*', ''); const out = bus.master;
  if (kind === 'kick') { bus.tone(at, 440, 0.1, 0.75, 'triangle', out); bus.tone(at, 880, 0.05, 0.35, 'square', out); }
  else if (kind === 'snare') { bus.noise(at, 0.11, 0.8, 'bandpass', 2200, out); bus.tone(at, 740, 0.07, 0.45, 'triangle', out); }
  else if (kind === 'hat') { bus.noise(at, 0.06, 0.7, 'highpass', 6000, out); bus.tone(at, 2640, 0.03, 0.2, 'sine', out); }
  else bus.tone(at, 1320, 0.08, 0.4, 'sine', out);
}
