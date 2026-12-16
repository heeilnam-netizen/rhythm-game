// 점수판 모듈 시험: node tests/online/scores.test.mjs  (시험용 relay 를 스스로 띄움)
import { spawn } from 'node:child_process';
const port = 9299;
const relay = spawn(process.execPath, [new URL('./nostr-relay.mjs', import.meta.url).pathname, String(port)], { stdio: 'ignore' });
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
mem.set('sb5:score-sk', sk);
relay.kill();
console.log(fail ? `FAIL ${fail}` : '모두 통과');
process.exit(fail ? 1 : 0);
