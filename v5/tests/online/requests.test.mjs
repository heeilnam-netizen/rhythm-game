// 분석 신청 시험: node tests/online/requests.test.mjs  (시험용 relay 를 스스로 띄움)
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const port = 9298;
const relay = spawn(process.execPath, [fileURLToPath(new URL('./nostr-relay.mjs', import.meta.url)), String(port)], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 400));
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.location = { search: `?relay=ws://localhost:${port}`, hostname: 'localhost', protocol: 'http:' };
let servedKey = '';
globalThis.fetch = async () => ({ ok: true, json: async () => ({ reqKey: servedKey, songs: [] }) });
const Req = await import('../../src/online/requests.js');
let fail = 0; const ok = (name, c, info = '') => { console.log((c ? 'ok   ' : 'FAIL ') + name, c ? '' : info); if (!c) fail++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await wait(100); } return false; };
const swapDevice = (to) => { const cur = { sk: mem.get('sb5:score-sk'), mine: mem.get('sb5:req-mine') }; if (to?.sk) mem.set('sb5:score-sk', to.sk); else mem.delete('sb5:score-sk'); if (to?.mine) mem.set('sb5:req-mine', to.mine); else mem.delete('sb5:req-mine'); return cur; };

// 휴대폰 A(딸)가 신청
const n = await Req.sendRequest({ videoId: 'AAAAAAAAAAA', title: '딸 노래', lengthSec: 200, name: '딸', dev: 'phone' });
ok('신청 보냄', n === 1);
ok('내 신청 목록', Req.myRequests()[0]?.videoId === 'AAAAAAAAAAA');
const phoneA = swapDevice(null);
// 휴대폰 B(모르는 사람)도 신청
await Req.sendRequest({ videoId: 'BBBBBBBBBBB', title: '남 노래', name: '누구', dev: 'phone' });
const phoneB = swapDevice(null);

// 집 PC
const analyzed = []; const saved = []; const newDev = []; let lib = ['CCCCCCCCCCC'];
swapDevice(null);
const srv = Req.startRequestServer({
  analyze: async (id) => { analyzed.push(id); if (id === 'FFFFFFFFFFF') throw new Error('못 받음'); return { bpm: 128, firstBeat: 0.5, lengthSec: 190, env: { x: 1 }, choices: [{ bpm: 128 }, { bpm: 96 }] }; },
  save: async (s) => { saved.push(s); lib.push(s.videoId); },
  has: async (id) => lib.includes(id),
  busy: () => false,
  onNewDevice: (job) => newDev.push(job),
  announce: (pk) => { servedKey = pk; },
});
ok('새 기기 2개를 물어봄', await until(() => newDev.length === 2), JSON.stringify(newDev.map((j) => j.name)));
ok('허락 전에는 분석 안 함', analyzed.length === 0);
const dA = newDev.find((j) => j.name === '딸').pubkey; const dB = newDev.find((j) => j.name === '누구').pubkey;
Req.setDevice(dA, 'allow'); Req.setDevice(dB, 'deny');
ok('허락한 기기만 분석', await until(() => saved.length === 1) && analyzed.join() === 'AAAAAAAAAAA', analyzed.join());
ok('저장 내용', saved[0]?.title === '딸 노래' && saved[0].bpm === 128 && saved[0].lengthSec === 200);
await wait(300);
// 딸 휴대폰에서 상태 보기
const pc = swapDevice(phoneA);
let st = {};
ok('딸: 완료로 보임', await until(async () => { st = await Req.loadMyStatus(); return st.AAAAAAAAAAA?.state === 'done'; }), JSON.stringify(st));
// 허락한 기기는 다음 신청부터 바로
await Req.sendRequest({ videoId: 'DDDDDDDDDDD', title: '두번째', name: '딸', dev: 'phone' });
await Req.sendRequest({ videoId: 'CCCCCCCCCCC', title: '이미 있음', name: '딸', dev: 'phone' });
await Req.sendRequest({ videoId: 'FFFFFFFFFFF', title: '실패곡', name: '딸', dev: 'phone' });
const phoneA2 = swapDevice(phoneB);
let stB = {};
ok('모르는 사람: 거절로 보임', await until(async () => { stB = await Req.loadMyStatus(); return stB.BBBBBBBBBBB?.state === 'denied'; }), JSON.stringify(stB));
swapDevice(pc);
srv.kick();
ok('두 번째 신청은 묻지 않고 분석', await until(() => saved.some((s) => s.videoId === 'DDDDDDDDDDD')) && newDev.length === 2);
ok('이미 목록에 있는 곡은 다시 분석 안 함', !analyzed.includes('CCCCCCCCCCC'));
await until(() => analyzed.includes('FFFFFFFFFFF'));
await wait(400);
swapDevice(phoneA2);
st = {}; await until(async () => { st = await Req.loadMyStatus(); return st.FFFFFFFFFFF?.state === 'failed'; });
ok('실패 소식', st.FFFFFFFFFFF?.state === 'failed' && /못 받음/.test(st.FFFFFFFFFFF.msg), JSON.stringify(st));
ok('이미 있음 → 완료', st.CCCCCCCCCCC?.state === 'done', JSON.stringify(st));
swapDevice(pc);
// PC 다시 켜도 이미 처리한 신청은 다시 분석 안 함
const before = analyzed.length;
Req._resetForTest();
Req.startRequestServer({ analyze: async (id) => { analyzed.push(id); return { bpm: 1 }; }, save: async () => {}, has: async (id) => lib.includes(id), busy: () => false, onNewDevice: () => {}, announce: () => {} });
await wait(2500);
ok('다시 켜도 중복 분석 없음', analyzed.length === before, analyzed.join());
Req._resetForTest();
relay.kill();
console.log(fail ? `\n${fail}개 실패` : '\n모두 통과');
process.exit(fail ? 1 : 0);
