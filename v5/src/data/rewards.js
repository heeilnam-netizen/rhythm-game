// [소유: 캐릭터 팀] 보상(별·XP·업적) 계산과 지급.
// 설계(P-21~P-28):
// - 판정한 노트 수 × 판정 품질에 비례. 초당 6노트 넘는 밀도·1500노트 넘는 분량은 더 안 쳐줌
// - 곡 길이 하한: 20초 미만 0, 20~60초는 길이에 비례
// - 같은 곡(songKey: 엔진이 주는 파일 해시/유튜브 videoId/오리지널 id) 24시간 안 반복: 100/70/50/30%
//   + 최근 6판 안 반복도 같이 봄(시계를 앞으로 돌려도 감소가 풀리지 않게). 시계를 뒤로 돌리면 마지막 시각을 기준으로 씀
// - 빈 타격(empty) 비율이 25%를 넘으면 감액, 클리어 못 하면 절반, 그만두기(quit)는 0
// - 내 노래(파일·유튜브)는 24시간에 900별까지
// - result.playId 로 한 판에 한 번만 지급
import { bus } from '../core/bus.js';
import { Profiles, levelFromXp } from './profiles.js';

export const RULES = {
  perNote: 0.22, xpPerNote: 0.15, maxNotes: 1500, maxNotesPerSec: 6,
  rankBonus: { S: 25, A: 16, B: 10, C: 5, D: 2, F: 0 }, clearBonus: 8,
  diffMul: { easy: 0.85, normal: 1, hard: 1.2 },
  minSec: 20, fullSec: 60,
  decay: [100, 70, 50, 30], windowMs: 24 * 3600 * 1000, seqWindow: 6,
  emptyFree: 0.25, customDailyCap: 900, maxPerPlay: 250,
  levelBonus: (lv) => 40 * lv,
  battleWin: (s) => Math.round(s * 0.3) + 10, battleJoin: 5,
};

export const ACHIEVEMENTS = [
  { id: 'first-play', title: '첫 무대', desc: '곡을 한 번 끝까지 연주해요.', stars: 30, test: (p) => p.stats.plays >= 1 },
  { id: 'first-clear', title: '첫 클리어', desc: '곡을 처음 클리어해요.', stars: 50, test: (p, r) => r.cleared },
  { id: 'combo-50', title: '콤보 50', desc: '한 곡에서 50콤보를 해요.', stars: 80, test: (p, r) => r.maxCombo >= 50, prog: (p) => [p.stats.bestCombo, 50] },
  { id: 'combo-100', title: '콤보 100', desc: '한 곡에서 100콤보를 해요.', stars: 150, test: (p, r) => r.maxCombo >= 100, prog: (p) => [p.stats.bestCombo, 100] },
  { id: 'combo-300', title: '콤보 300', desc: '한 곡에서 300콤보를 해요.', stars: 300, test: (p, r) => r.maxCombo >= 300, prog: (p) => [p.stats.bestCombo, 300] },
  { id: 'rank-a', title: 'A랭크', desc: 'A랭크 이상을 받아요.', stars: 100, test: (p, r) => r.cleared && (r.rank === 'A' || r.rank === 'S') },
  { id: 'rank-s', title: 'S랭크', desc: 'S랭크를 받아요.', stars: 200, test: (p, r) => r.cleared && r.rank === 'S' },
  { id: 'acc-95', title: '정확도 95%', desc: '정확도 95% 이상으로 클리어해요.', stars: 150, test: (p, r) => r.cleared && r.accuracy >= 95 },
  { id: 'full-combo', title: '풀 콤보', desc: '하나도 놓치지 않고 클리어해요.', stars: 250, test: (p, r) => r.cleared && r.totalNotes >= 50 && (r.counts.miss + r.counts.break) === 0 },
  { id: 'hard-clear', title: '어려움 클리어', desc: '어려움 난이도를 클리어해요.', stars: 200, test: (p, r) => r.cleared && r.difficulty === 'hard' },
  { id: 'my-song', title: '내 노래 데뷔', desc: '내 노래(파일·유튜브)로 연주해요.', stars: 100, test: (p, r) => r.songType && r.songType !== 'original' },
  { id: 'plays-10', title: '열 곡 연주', desc: '모두 10번 연주해요.', stars: 100, test: (p) => p.stats.plays >= 10, prog: (p) => [p.stats.plays, 10] },
  { id: 'plays-30', title: '서른 곡 연주', desc: '모두 30번 연주해요.', stars: 250, test: (p) => p.stats.plays >= 30, prog: (p) => [p.stats.plays, 30] },
  { id: 'plays-100', title: '백 곡 연주', desc: '모두 100번 연주해요.', stars: 600, test: (p) => p.stats.plays >= 100, prog: (p) => [p.stats.plays, 100] },
  { id: 'score-500k', title: '누적 50만 점', desc: '점수를 모두 합쳐 50만 점을 넘겨요.', stars: 200, test: (p) => p.stats.totalScore >= 500000, prog: (p) => [p.stats.totalScore, 500000] },
  { id: 'score-5m', title: '누적 500만 점', desc: '점수를 모두 합쳐 500만 점을 넘겨요.', stars: 500, test: (p) => p.stats.totalScore >= 5000000, prog: (p) => [p.stats.totalScore, 5000000] },
  { id: 'battle-first', title: '첫 대결', desc: '온라인 대결을 한 번 해요.', stars: 80, test: (p) => p.stats.battles >= 1 },
  { id: 'battle-win', title: '첫 승리', desc: '온라인 대결에서 이겨요.', stars: 150, test: (p) => p.stats.wins >= 1 },
  { id: 'wins-10', title: '대결 10승', desc: '온라인 대결에서 10번 이겨요.', stars: 400, test: (p) => p.stats.wins >= 10, prog: (p) => [p.stats.wins, 10] },
  { id: 'level-5', title: '레벨 5', desc: '레벨 5가 돼요.', stars: 150, test: (p) => p.level >= 5, prog: (p) => [p.level, 5] },
  { id: 'level-10', title: '레벨 10', desc: '레벨 10이 돼요.', stars: 400, test: (p) => p.level >= 10, prog: (p) => [p.level, 10] },
];

const paidMem = new Set();
const zero = (why) => ({ stars: 0, xp: 0, levelUp: null, bonusStars: 0, achievements: [], decayPct: 100, breakdown: why ? [{ label: why, stars: 0 }] : [], note: why || '' });

function cnt(c, k) { return Math.max(0, Math.round(+c?.[k] || 0)); }
function playKey(r) {
  if (r.playId) return String(r.playId);
  const c = r.counts || {};
  return ['auto', r.songKey, r.score, r.durationSec, c.perfect, c.great, c.good, c.miss, c.break, c.empty].join('|');
}

// 순수 계산(프로필을 바꾸지 않음). 테스트와 미리보기용.
export function computeReward(p, r, { mode = 'solo', won = false, now = Date.now() } = {}) {
  const c = r.counts || {};
  const perfect = cnt(c, 'perfect'), great = cnt(c, 'great'), good = cnt(c, 'good'), miss = cnt(c, 'miss'), brk = cnt(c, 'break'), empty = cnt(c, 'empty');
  const judged = perfect + great + good + miss + brk;
  const dur = Math.max(0, +r.durationSec || 0);
  const out = { breakdown: [], stars: 0, xp: 0, decayPct: 100, bonusStars: 0, note: '' };
  if (r.quit) { out.note = '중간에 그만둔 곡은 보상이 없어요.'; return out; }
  if (judged === 0) { out.note = '연주한 노트가 없어요.'; return out; }
  if (!r.cleared) { out.note = r.gameOver ? '게임 오버! 클리어해야 별과 기록을 받아요.' : '클리어해야 별과 기록을 받아요.'; return out; }
  if (dur < RULES.minSec) { out.note = `${RULES.minSec}초보다 짧은 곡은 보상이 없어요.`; out.breakdown.push({ label: '곡이 너무 짧아요', stars: 0 }); return out; }

  const eff = Math.min(judged, RULES.maxNotes, Math.ceil(dur * RULES.maxNotesPerSec));
  const q = (perfect + 0.8 * great + 0.45 * good) / judged;
  const coverage = r.totalNotes > 0 ? Math.min(1, judged / r.totalNotes) : 1;
  const lenF = Math.min(1, dur / RULES.fullSec);
  const emptyRatio = empty / Math.max(1, judged + empty);
  const emptyF = emptyRatio > RULES.emptyFree ? Math.max(0.2, 1 - (emptyRatio - RULES.emptyFree) * 2) : 1;
  const diffF = RULES.diffMul[r.difficulty] ?? 1;
  const cleared = !!r.cleared;
  let base = eff * q * RULES.perNote * (cleared ? 1 : 0.5) * coverage;
  const rankB = cleared ? (RULES.rankBonus[r.rank] || 0) : 0;
  const clearB = cleared ? RULES.clearBonus : 0;
  const mul = diffF * lenF * emptyF;

  // 반복 감소
  const ts = trustedNow(p, now);
  const log = p.econ?.log || [];
  const inTime = log.filter((l) => l.k === r.songKey && l.ts > ts - RULES.windowMs && l.ts <= ts).length;
  const inSeq = log.slice(-RULES.seqWindow).filter((l) => l.k === r.songKey).length;
  const rep = Math.max(inTime, inSeq);
  const decayPct = RULES.decay[Math.min(rep, RULES.decay.length - 1)];
  out.decayPct = decayPct;

  const raw = (base + rankB + clearB) * mul;
  let stars = Math.round(raw * decayPct / 100);
  stars = Math.max(1, Math.min(RULES.maxPerPlay, stars));
  // 내 노래 하루 상한
  if (r.songType && r.songType !== 'original') {
    const used = log.filter((l) => l.c && l.ts > ts - RULES.windowMs).reduce((s, l) => s + l.st, 0);
    const left = Math.max(0, RULES.customDailyCap - used);
    if (stars > left) { out.capped = true; stars = left; }
  }
  const xp = Math.max(1, Math.round((eff * q * RULES.xpPerNote + rankB) * mul * decayPct / 100));

  const B = out.breakdown;
  B.push({ label: `연주한 노트 ${eff}개 × 정확도`, stars: Math.round(base * mul * decayPct / 100) });
  if (rankB) B.push({ label: `${r.rank}랭크 보너스`, stars: Math.round(rankB * mul * decayPct / 100) });
  if (clearB) B.push({ label: '클리어 보너스', stars: Math.round(clearB * mul * decayPct / 100) });
  if (lenF < 1) B.push({ label: `짧은 곡이라 ${Math.round(lenF * 100)}%`, stars: 0 });
  if (emptyF < 1) B.push({ label: `빈 건반을 많이 눌러서 ${Math.round(emptyF * 100)}%`, stars: 0 });
  if (decayPct < 100) B.push({ label: `같은 곡 반복이라 ${decayPct}%`, stars: 0 });
  if (out.capped) B.push({ label: '내 노래는 하루 900별까지예요', stars: 0 });
  // 합계 맞추기(반올림 차이는 첫 줄에)
  const sum = B.reduce((s, b) => s + b.stars, 0);
  if (B.length && sum !== stars) B[0].stars += stars - sum;

  if (mode === 'battle') {
    out.bonusStars = won ? RULES.battleWin(stars) : RULES.battleJoin;
    B.push({ label: won ? '대결 승리 보너스' : '대결 참가 보너스', stars: out.bonusStars });
  }
  out.stars = stars; out.xp = xp; out.trustedTs = ts; out.custom = r.songType && r.songType !== 'original';
  return out;
}

function trustedNow(p, now) {
  const last = p.econ?.lastTs || 0;
  return now < last ? last : now; // 시계를 되돌려도 시간이 거꾸로 가지 않게
}

export function grantRewards(result, { mode = 'solo', won = false, now = Date.now() } = {}) {
  const p = Profiles.current();
  if (!p || !result) return zero('아이디가 없어요.');
  const key = playKey(result);
  if (paidMem.has(p.id + '|' + key) || p.econ.paid.includes(key)) return { ...zero(), duplicate: true };
  const r = { counts: {}, ...result };
  const calc = computeReward(p, r, { mode, won, now });
  let reward = null;
  Profiles.update((P) => {
    P.econ.paid.push(key); paidMem.add(P.id + '|' + key);
    P.econ.seq += 1;
    if (r.quit) { reward = { ...zero(calc.note) }; return; }
    const judged = ['perfect', 'great', 'good', 'miss', 'break'].reduce((s, k) => s + cnt(r.counts, k), 0);
    // 통계
    if (judged > 0) {
      P.stats.plays += 1; P.stats.notes += judged; P.stats.perfects += cnt(r.counts, 'perfect');
      P.stats.totalScore += Math.max(0, Math.round(+r.score || 0));
      P.stats.bestCombo = Math.max(P.stats.bestCombo, +r.maxCombo || 0);
      if (r.cleared) P.stats.clears += 1;
      if (mode === 'battle') { P.stats.battles += 1; if (won) P.stats.wins += 1; }
    }
    // 기록 (songKey:난이도)
    if (r.songKey && judged > 0) {
      const rk = r.difficulty ? `${r.songKey}:${r.difficulty}` : r.songKey;
      const old = P.records[rk];
      const firstClear = r.cleared && !(old && old.clears > 0);
      if (firstClear) P.stats.songsCleared += 1;
      // 클리어한 점수만 기록. 순위 점수(배율 곱한 것)가 있으면 그것으로 비교(같은 곡이라도 기기에 따라 배율이 다름)
      const wNew = Math.round(+(r.wscore ?? r.score) || 0); const wOld = old ? +(old.bestW ?? old.best) || 0 : -1;
      const better = !!r.cleared && (!old || wNew > wOld);
      P.records[rk] = {
        best: better ? Math.round(+r.score || 0) : (old?.best ?? 0),
        ...(better ? (r.wscore != null ? { bestW: wNew } : {}) : (old?.bestW != null ? { bestW: old.bestW } : {})),
        ...(better ? (r.dev ? { dev: r.dev } : {}) : (old?.dev ? { dev: old.dev } : {})),
        rank: better ? (r.rank || 'F') : (old?.rank || 'F'),
        accuracy: better ? +r.accuracy || 0 : (old?.accuracy ?? 0),
        maxCombo: Math.max(old?.maxCombo || 0, +r.maxCombo || 0),
        plays: (old?.plays || 0) + 1, clears: (old?.clears || 0) + (r.cleared ? 1 : 0),
        title: r.title || old?.title || '', songType: r.songType || old?.songType || '', difficulty: r.difficulty || '', lastAt: calc.trustedTs || now,
      };
    }
    // 반복 감소 기록
    if (judged > 0) {
      P.econ.log.push({ k: String(r.songKey || 'unknown'), ts: calc.trustedTs || now, seq: P.econ.seq, st: calc.stars, c: calc.custom ? 1 : 0 });
      P.econ.log = P.econ.log.slice(-120);
      P.econ.lastTs = Math.max(P.econ.lastTs, calc.trustedTs || now);
    }
    // 별·XP·레벨
    const before = levelFromXp(P.xp).level;
    P.xp += calc.xp;
    const after = levelFromXp(P.xp).level;
    P.level = after;
    let lvBonus = 0; for (let lv = before + 1; lv <= after; lv++) lvBonus += RULES.levelBonus(lv);
    const breakdown = [...calc.breakdown];
    if (lvBonus) breakdown.push({ label: `레벨 업 보너스 (Lv.${before} → Lv.${after})`, stars: lvBonus });
    // 업적
    const got = [];
    if (judged > 0 && r.cleared) for (const a of ACHIEVEMENTS) { // 클리어한 판만 업적
      if (P.achievements.includes(a.id)) continue;
      let ok = false; try { ok = !!a.test(P, { ...r, counts: { perfect: 0, great: 0, good: 0, miss: 0, break: 0, empty: 0, ...r.counts } }); } catch {}
      if (ok) { P.achievements.push(a.id); got.push({ id: a.id, title: a.title, stars: a.stars }); }
    }
    for (const a of got) breakdown.push({ label: `업적: ${a.title}`, stars: a.stars });
    const achStars = got.reduce((s, a) => s + a.stars, 0);
    const total = calc.stars + calc.bonusStars + lvBonus + achStars;
    P.stars += total; P.stats.starsEarned += total;
    reward = {
      stars: total, xp: calc.xp, levelUp: after > before ? { from: before, to: after } : null,
      bonusStars: calc.bonusStars + lvBonus, achievements: got, decayPct: calc.decayPct, breakdown,
      baseStars: calc.stars, note: calc.note || '',
    };
  });
  if (!reward) reward = zero();
  bus.emit('reward:granted', reward);
  return reward;
}

export function achievementProgress(p) {
  return ACHIEVEMENTS.map((a) => {
    const done = p.achievements.includes(a.id);
    let prog = null; try { prog = a.prog ? a.prog(p) : null; } catch {}
    return { ...a, done, prog };
  });
}
