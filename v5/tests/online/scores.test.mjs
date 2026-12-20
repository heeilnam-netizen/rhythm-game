// 점수판 모듈 시험: node tests/online/scores.test.mjs  (시험용 relay 를 스스로 띄움)
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const port = 9299;
const relay = spawn(process.execPath, [fileURLToPath(new URL('./nostr-relay.mjs', import.meta.url)), String(port)], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 400));
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.location = { search: `?relay=ws://localhost:${port}`, hostname: 'localhost', protocol: 'http:' };
const S = await import('../../src/online/scores.js');
let fail = 0; const ok = (name, c, info = '') => { console.log((c ? 'ok   ' : 'FAIL ') + name, c ? '' : info); if (!c) fail++; };
const R = (score, extra = {}) => ({ songKey: 'youtube:Kjw8Mggqyoc:hard:5k', chartSig: 'abc12', cleared: true, score, rank: 'A', accuracy: 90, maxCombo: 100, title: 'T', ...extra });
ok('점수판 이름', S.boardKey(R(1)) === 'youtube:Kjw8Mggqyoc:hard:5k:cabc12:v3');
ok('내 노래 파일은 점수판 없음', S.boardKey({ songKey: 'file:abc:easy:5k' }) === null);
const dad = { id: 'p_dad', name: '아빠' }; const kid = { id: 'p_kid', name: '딸' };
await S.submitScore(R(850000), dad);
await S.submitScore(R(910000), kid);
await S.submitScore(R(800000), dad); // 더 낮은 점수: 안 올라감
const fail1 = await S.submitScore(R(990000, { cleared: false }), dad); // 실패: 안 올라감
ok('실패한 판은 안 올림', !fail1.improved);
// 다른 기기(열쇠 새로)
const sk = mem.get('sb5:score-sk'); mem.delete('sb5:score-sk'); mem.delete('sb5:score-mine');
await S.submitScore(R(870000), { id: 'p_mom', name: '엄마' });
mem.delete('sb5:score-mine'); // 이 기기 기록 없이 relay 만으로
const rows = await S.loadBoard('youtube:Kjw8Mggqyoc:hard:5k:cabc12:v3');
ok('3명, 높은 순', rows.length === 3 && rows.map((e) => e.name).join(',') === '딸,엄마,아빠', JSON.stringify(rows.map((e) => [e.name, e.score])));
ok('아빠는 최고 점수만', rows.find((e) => e.name === '아빠')?.score === 850000);
const other = await S.loadBoard('youtube:Kjw8Mggqyoc:hard:7k:cabc12:v3');
ok('건반 수 다르면 다른 점수판', other.length === 0);
const t = await S.loadTops();
ok('1위 목록', t.tops.get('youtube:Kjw8Mggqyoc:hard:5k:cabc12:v3')?.name === '딸');
// 같은 사람의 다른 설정 점수도 기록 화면 자료에 들어 있음
const rank = { w: { easy: 1, normal: 1, hard: 1, k5: 1, k7: 1, pc: 1, tablet: 1, phone: 1, unknown: 1 }, mode: 'best' };
await S.submitScore(R(700000, { songKey: 'youtube:Kjw8Mggqyoc:easy:5k' }), { id: 'p_mom', name: '엄마' });
const rk = await S.loadSongRankings(rank, { force: true });
ok('다른 설정 점수도 포함', rk[0].rows.find((e) => e.name === '엄마')?.others[0]?.score === 700000);
{ // 쉬움 90만보다 보통 80만이 위
  const w = { easy: 0.8, normal: 1, hard: 1.25, k5: 1, k7: 1.1, pc: 1, tablet: 0.95, phone: 0.9, unknown: 1 };
  const ws = (diff, score, dev = 'pc') => S.weightedScore({ board: `youtube:Kjw8Mggqyoc:${diff}:5k:v3`, score, dev }, w);
  ok('쉬움 90만 < 보통 80만', ws('easy', 900000) === 720000 && ws('normal', 800000) === 800000);
  ok('배율 계산', Math.abs(S.scoreFactor({ diff: 'hard', keys: 7, dev: 'phone' }, w) - 1.2375) < 1e-9 && S.scoreFactor({ diff: 'normal', keys: 5 }, w) === 1);
  ok('곡 하나의 순위', (await S.loadSongRows('youtube:Kjw8Mggqyoc', { w, mode: 'best' })).length === 3 && (await S.loadSongRows('youtube:AAAAAAAAAAA', { w, mode: 'best' })).length === 0);
}
// 인터넷이 안 될 때: 전에 본 점수가 사라지지 않음 + 새 점수는 나중에 다시 올라감
const good = location.search; location.search = '?relay=ws://127.0.0.1:1'; S.clearBackupCache();
ok('못 받아도 전에 본 점수 유지', (await S.loadTops({ force: true })).all.length === 4);
ok('바로 보여 주는 순위', S.cachedSongRankings(rank)[0].rows.length === 3);
await S.submitScore(R(950000), { id: 'p_mom', name: '엄마' });
location.search = good;
ok('아직 안 올라감', !(await S.fetchRelayScores()).some((e) => e.score === 950000));
ok('다시 올림', (await S.resendPending({ again: true })) === 1);
ok('다시 올린 점수가 보임', (await S.fetchRelayScores()).some((e) => e.score === 950000));
ok('두 번은 안 올림', (await S.resendPending({ again: true })) === 0);
mem.set('sb5:score-sk', sk);
relay.kill();
console.log(fail ? `FAIL ${fail}` : '모두 통과');
process.exit(fail ? 1 : 0);
