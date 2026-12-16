// 전체 흐름 시험: PC(방장) + iPhone 13(게스트, 시계 -45초)
// 만들기→입장 허락→채팅→노래 선택→준비→동시 시작 오차→대결 중 상대 상태→결과→다시 하기 2회→새로고침 재접속→이탈 기권
const L = require('./lib.cjs');
const fs = require('fs');
const out = { steps: [], checks: [], errors: {} };
const check = (name, ok, detail) => { out.checks.push({ name, ok: !!ok, detail }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined ? ' :: ' + JSON.stringify(detail) : '')); };
const ev = (c, fn, arg) => c.page.evaluate(fn, arg);

async function startRound(H, K, tag) {
  await K.page.waitForSelector('.on-ready:not([disabled])', { timeout: 10000 });
  await K.page.click('.on-ready');
  await H.page.waitForSelector('.on-start:not([disabled])', { timeout: 10000 });
  await H.page.click('.on-start');
  await Promise.all([H.page.waitForSelector('.on-battle-root', { timeout: 10000 }), K.page.waitForSelector('.on-battle-root', { timeout: 10000 })]);
  await Promise.all([H.page.waitForFunction(() => window.__engineMarks.length > 0 && window.__engineMarks.at(-1).playId?.endsWith(window.__online.S.clientId) && window.__engineMarks.at(-1).playId.includes(':' + window.__online.S.st.round + ':'), null, { timeout: 15000 }),
    K.page.waitForFunction(() => window.__engineMarks.length > 0 && window.__engineMarks.at(-1).playId.includes(':' + window.__online.S.st.round + ':'), null, { timeout: 15000 })]);
  const h = await ev(H, () => window.__engineMarks.at(-1).real), k = await ev(K, () => window.__engineMarks.at(-1).real);
  return +(k - h).toFixed(1);
}
async function waitResult(c, timeout = 30000) { try { await c.page.waitForSelector('.on-result', { timeout }); } catch (e) { console.log('STATE', c.label, JSON.stringify(await L.st(c)), await c.page.evaluate(() => JSON.stringify({ st: window.__online.S.st, lr: window.__online.S.lastResult, my: window.__online.S.myFinal }))); throw e; } }

(async () => {
  const H = await L.client('아빠', { character: 'ari' });
  const K = await L.client('딸', { phone: true, skewMs: -45000 });
  // ---- 1. 방 만들기
  await L.open(H); await L.ensureProfile(H); await L.toOnline(H);
  await L.shot(H, '01_pc_online');
  await H.page.click('.on-create-btn');
  await H.page.waitForSelector('.on-code');
  const code = (await H.page.textContent('.on-code')).replace('-', '');
  check('방 코드 6자, 혼동 문자 없음', /^[2-9A-HJ-NP-Z]{6}$/.test(code), code);
  await L.shot(H, '02_pc_lobby_empty');
  await H.page.click('.on-qr-btn'); await H.page.waitForSelector('.on-qr svg'); await L.shot(H, '03_pc_qr');
  await H.page.keyboard.press('Escape');

  // ---- 2. 링크로 입장 + 방장 허락
  await L.open(K, '#room=' + code); await L.ensureProfile(K); await L.toOnline(K, code);
  check('링크(#room=)로 열면 코드가 채워짐', (await K.page.inputValue('.on-code-input')).replace('-', '') === code);
  await L.shot(K, '04_phone_invited');
  const tJoin = Date.now();
  await K.page.click('.on-join-btn');
  await H.page.waitForSelector('.on-approve-modal', { timeout: 30000 });
  const approveMs = Date.now() - tJoin;
  await K.page.waitForSelector('.on-connecting:not([hidden])');
  await L.shot(K, '05_phone_waiting_approval');
  await L.shot(H, '06_pc_approval');
  check('P2P 연결 + 입장 요청 도착(ms)', approveMs < 10000, approveMs);
  await H.page.click('.on-approve-modal .btn-primary');
  await K.page.waitForFunction(() => window.__online.S.status === 'connected' && window.__online.S.synced, null, { timeout: 10000 });
  const ks = await L.st(K);
  check('게스트 시계 보정(참값 +45000ms)', Math.abs(ks.offset - 45000) < 20, { offset: ks.offset, rtt: ks.rtt });

  // ---- 3. 채팅
  await K.page.fill('.on-chat-input', '아빠 안녕 <b>x</b> 😀');
  await K.page.press('.on-chat-input', 'Enter');
  await L.W(150);
  await H.page.fill('.on-chat-input', '준비됐니?'); await H.page.click('.on-chat-send');
  await L.W(600);
  const hChat = await ev(H, () => [...document.querySelectorAll('.on-msg-text')].map((e) => e.textContent));
  const kChat = await ev(K, () => [...document.querySelectorAll('.on-msg-text')].map((e) => e.textContent));
  check('채팅 양방향(이스케이프 포함)', hChat.includes('아빠 안녕 <b>x</b> 😀') && kChat.includes('준비됐니?'), { hChat, kChat });
  check('채팅 HTML이 태그로 해석되지 않음', await ev(H, () => !document.querySelector('.on-msg-text b')));
  const tm = await ev(K, () => { const t = [...document.querySelectorAll('.on-msg-time')].at(-1).textContent; const d = new Date(Date.now()); return { t, exp: String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') }; });
  const mm = (x) => +x.slice(0, 2) * 60 + +x.slice(3); check('채팅 시각 표시(HH:MM, 게스트 기기 시계 기준, 분 경계 ±1)', Math.abs(mm(tm.t) - mm(tm.exp)) <= 1, tm);
  check('캐릭터 위 말풍선', await ev(H, () => [...document.querySelectorAll('.on-pcard .on-bubble')].some((b) => !b.hidden && b.textContent === '준비됐니?')));
  await L.shot(K, '07_phone_lobby_chat');
  // 연속 전송 제한
  await K.page.fill('.on-chat-input', '하나'); await K.page.press('.on-chat-input', 'Enter');
  await K.page.fill('.on-chat-input', '둘'); await K.page.press('.on-chat-input', 'Enter');
  check('연속 전송 제한 안내', (await K.page.textContent('.on-chat-err')).includes('천천히'));
  await L.W(900);
  const long = 'ㄱ'.repeat(250);
  await ev(K, (t) => window.__online.N.sendChat(t), long); await L.W(500);
  const lastLen = await ev(H, () => window.__online.S.chat.at(-1).text.length);
  check('채팅 200자 제한', lastLen === 200, lastLen);
  check('입력칸 maxlength=200', (await K.page.getAttribute('.on-chat-input', 'maxlength')) === '200');

  // ---- 4. 노래 선택 (오리지널 + 난이도)
  check('게스트는 노래 선택 불가', await ev(K, () => !document.querySelector('.on-songbtn')));
  await H.page.click('.on-songbtn');
  await H.page.click('.on-seg-btn:nth-child(3)');
  await L.W(400);
  const kSong = await K.page.textContent('.on-song');
  check('게스트 화면에 방장이 고른 곡·난이도 반영', kSong.includes('어려움'), kSong.slice(0, 80));
  await L.shot(H, '08_pc_lobby_song');
  await L.shot(K, '09_phone_lobby_song');

  // ---- 5. 준비 → 동시 시작 (라운드 1)
  await ev(H, () => { window.__fakeDur = 6000; window.__fakeSkill = 0.9; });
  await ev(K, () => { window.__fakeDur = 6000; window.__fakeSkill = 0.6; });
  const diff1 = await startRound(H, K);
  check('라운드1 동시 시작 오차(ms, 시계 -45초 기기)', Math.abs(diff1) < 50, diff1);
  await L.W(2500);
  const panelH = await ev(H, () => ({ score: document.querySelector('.on-opp-score')?.textContent, name: document.querySelector('.on-opp-name')?.textContent, gauge: document.querySelector('.on-gauge i')?.style.width, inSlot: !!document.querySelector('.fe-side .on-opp') }));
  const panelK = await ev(K, () => ({ score: document.querySelector('.on-opp-score')?.textContent, face: document.querySelector('.on-opp-face')?.textContent }));
  check('대결 중 상대 점수·게이지 표시(sideSlot)', panelH.inSlot && panelH.score !== '0' && panelK.score !== '0', { panelH, panelK });
  await K.page.click('.on-emote-btn'); await L.W(400);
  check('대결 중 이모트 → 상대 패널 말풍선', await ev(H, () => { const b = document.querySelector('.on-opp-bubble'); return b && !b.hidden && b.textContent === '👍'; }));
  await L.shot(H, '10_pc_battle'); await L.shot(K, '11_phone_battle');
  const liveRate = await ev(H, () => window.__online.S.liveSent);
  await waitResult(H); await waitResult(K);
  check('점수 전송 throttle(6초 대결 동안 ≤ 30건)', liveRate <= 30, liveRate);
  const r1 = { H: await H.page.textContent('.on-res-title'), K: await K.page.textContent('.on-res-title') };
  check('라운드1 결과 승패가 서로 반대', (r1.H.includes('이겼') && r1.K.includes('졌')) || (r1.H.includes('졌') && r1.K.includes('이겼')) || (r1.H.includes('비겼') && r1.K.includes('비겼')), r1);
  await L.shot(H, '12_pc_result'); await L.shot(K, '13_phone_result');

  // ---- 6. 다시 하기 #1 (방장이 먼저) → 유튜브 곡
  await H.page.click('.on-again');
  await H.page.waitForSelector('.on-lobby');
  await L.W(400);
  const why1 = await H.page.textContent('.on-why');
  check('상대가 결과 화면이면 시작 불가(v4 C-01 교착 방지)', (await H.page.isDisabled('.on-start')) && why1.includes('결과'), why1);
  await L.shot(H, '14_pc_lobby_wait_guest');
  await K.page.click('.on-again');
  await K.page.waitForSelector('.on-lobby');
  await H.page.click('.on-tab:nth-child(2)');
  await H.page.fill('.on-yt input[aria-label="유튜브 링크"]', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  await H.page.fill('.on-bpm', '113');
  await H.page.click('.on-yt .btn-primary');
  await K.page.waitForFunction(() => window.__online.S.st.song?.type === 'youtube', null, { timeout: 8000 });
  check('유튜브 곡 선택이 게스트에 반영', true);
  await L.shot(H, '15_pc_lobby_youtube'); await L.shot(K, '16_phone_lobby_youtube');
  await ev(H, () => { window.__fakeDur = 4000; window.__fakeSkill = 0.5; });
  await ev(K, () => { window.__fakeDur = 4000; window.__fakeSkill = 0.95; });
  await startRound(H, K).catch(() => null);
  await waitResult(H); await waitResult(K);
  const r2 = { H: await H.page.textContent('.on-res-title'), K: await K.page.textContent('.on-res-title') };
  check('라운드2(유튜브) 결과 도착', !!r2.H && !!r2.K, r2);

  // ---- 7. 다시 하기 #2 (게스트가 먼저)
  await K.page.click('.on-again'); await K.page.waitForSelector('.on-lobby');
  await H.page.click('.on-again'); await H.page.waitForSelector('.on-lobby');
  await H.page.click('.on-tab:nth-child(1)'); await H.page.click('.on-songbtn');
  await ev(H, () => { window.__fakeDur = 4000; });
  await ev(K, () => { window.__fakeDur = 4000; });
  const diff3 = await startRound(H, K);
  check('라운드3 동시 시작 오차(ms)', Math.abs(diff3) < 50, diff3);
  await waitResult(H); await waitResult(K);
  check('다시 하기 2회 후 라운드3 결과 정상', (await L.st(H)).round === 3);
  await H.page.click('.on-again'); await K.page.click('.on-again');
  await H.page.waitForSelector('.on-lobby'); await K.page.waitForSelector('.on-lobby');

  // ---- 8. 새로고침 재접속 (게스트 → 방장)
  const kIdBefore = await ev(K, () => window.__online.S.clientId);
  await K.page.reload(); await K.page.waitForFunction(() => window.__online, null, { timeout: 10000 });
  await K.page.waitForFunction(() => window.__online.S.status === 'connected', null, { timeout: 20000 });
  await K.page.waitForSelector('.on-lobby');
  check('게스트 새로고침 → 허락 없이 같은 자리로 복귀', (await ev(K, () => window.__online.S.clientId)) === kIdBefore && !(await H.page.$('.on-approve-modal')));
  check('복귀 후 채팅 기록 유지', (await ev(K, () => window.__online.S.chat.length)) >= 4);
  await H.page.reload(); await H.page.waitForFunction(() => window.__online, null, { timeout: 10000 });
  await H.page.waitForSelector('.on-lobby', { timeout: 10000 });
  await H.page.waitForFunction(() => window.__online.S.st.guest?.conn === 'ok', null, { timeout: 20000 });
  check('방장 새로고침 → 같은 방 코드로 복귀, 게스트 재연결', (await L.st(H)).code === code && (await L.st(K)).status === 'connected');
  await L.shot(H, '17_pc_lobby_after_reload'); await L.shot(K, '18_phone_lobby_after_reload');
  // 재접속 후 채팅
  await L.W(900);
  await ev(K, () => window.__online.N.sendChat('다시 왔어')); await L.W(500);
  check('재접속 후 채팅 동작', (await ev(H, () => window.__online.S.chat.at(-1).text)) === '다시 왔어');

  // ---- 9. 대결 중 새로고침 = 기권
  await ev(H, () => { window.__fakeDur = 8000; });
  await ev(K, () => { window.__fakeDur = 8000; });
  await startRound(H, K);
  await L.W(1000);
  await K.page.reload(); await K.page.waitForFunction(() => window.__online, null, { timeout: 10000 });
  await waitResult(H, 20000);
  const r4 = await H.page.textContent('.on-result');
  check('대결 중 게스트 새로고침 → 게스트 기권, 방장 승리', r4.includes('이겼') && r4.includes('새로고침'), r4.slice(0, 60));
  await K.page.waitForSelector('.on-result', { timeout: 15000 });
  check('새로고침한 게스트도 결과 화면(기권 패)', (await K.page.textContent('.on-res-title')).includes('졌'));
  await H.page.click('.on-again'); await K.page.click('.on-again');
  await H.page.waitForSelector('.on-lobby'); await K.page.waitForSelector('.on-lobby');

  // ---- 10. 대결 중 이탈(탭 강제 종료) → 6초 불안정, 15초 기권
  await ev(H, () => { window.__fakeDur = 30000; });
  await ev(K, () => { window.__fakeDur = 30000; });
  await startRound(H, K);
  await L.W(1000);
  const tKill = Date.now();
  await K.page.close({ runBeforeUnload: false });
  await H.page.waitForSelector('.on-battle-banner:not([hidden])', { timeout: 12000 });
  const unstableAt = Date.now() - tKill;
  await L.shot(H, '19_pc_battle_unstable');
  await H.page.waitForFunction(() => !window.__online.S.st.guest, null, { timeout: 25000 });
  const goneAt = Date.now() - tKill;
  check('상대 이탈: 연결 불안정 표시(≈6초 이내)', unstableAt <= 8000, unstableAt);
  check('상대 이탈: 15초 무응답 → 기권 처리', goneAt >= 1000 && goneAt <= 18000, goneAt);
  await ev(H, () => window.__fakeCtrl && null);
  await waitResult(H, 40000);
  const r5 = await H.page.textContent('.on-result');
  check('이탈 기권 → 남은 사람 승리 결과', r5.includes('이겼'), r5.slice(0, 60));
  await L.shot(H, '20_pc_result_forfeit');

  // ---- 11. 새 손님: 거절 → 다시 요청 → 허락, 3번째 사람 '꽉 참'
  await H.page.click('.on-again'); await H.page.waitForSelector('.on-lobby');
  const K2 = await L.client('엄마', { phone: true, landscape: true });
  await L.open(K2); await L.ensureProfile(K2); await L.toOnline(K2);
  await K2.page.fill('.on-code-input', code.slice(0, 3) + '-' + code.slice(3)); await K2.page.click('.on-join-btn');
  await H.page.waitForSelector('.on-approve-modal', { timeout: 30000 });
  await H.page.click('.on-approve-modal .btn:not(.btn-primary)');
  await K2.page.waitForSelector('.modal', { timeout: 10000 });
  check('방장 거절 → 손님에게 안내', (await K2.page.textContent('.modal')).includes('거절'));
  await L.shot(K2, '21_phone_land_denied');
  await K2.page.click('.modal .btn:not(.btn-primary)');
  await K2.page.waitForSelector('.on-join-btn');
  await K2.page.fill('.on-code-input', code); await K2.page.click('.on-join-btn');
  await H.page.waitForSelector('.on-approve-modal', { timeout: 30000 });
  await H.page.click('.on-approve-modal .btn-primary');
  await K2.page.waitForSelector('.on-lobby-grid:not([hidden])', { timeout: 10000 });
  await L.shot(K2, '22_phone_land_lobby');
  // ---- 11b. 최대 4명: 3·4번째 사람은 허락받아 들어오고, 5번째는 '가득 참'
  const K3 = await L.client('모르는사람');
  const K4 = await L.client('삼촌');
  const K5 = await L.client('다섯째');
  for (const c of [K3, K4]) {
    await L.open(c); await L.ensureProfile(c); await L.toOnline(c);
    await c.page.fill('.on-code-input', code); await c.page.click('.on-join-btn');
    await H.page.waitForSelector('.on-approve-modal', { timeout: 30000 });
    await H.page.click('.on-approve-modal .btn-primary');
    await c.page.waitForSelector('.on-lobby-grid:not([hidden])', { timeout: 15000 });
  }
  const slots4 = await ev(H, () => ['host', 'guest', 'g2', 'g3'].filter((k) => window.__online.S.st[k]).length);
  check('4명까지 입장(방장+3명)', slots4 === 4, slots4);
  check('대기실에 4명 카드', (await H.page.$$('.on-pcard:not(.on-pcard-empty)')).length === 4);
  await L.open(K5); await L.ensureProfile(K5); await L.toOnline(K5);
  await K5.page.fill('.on-code-input', code); await K5.page.click('.on-join-btn');
  await K5.page.waitForSelector('.modal', { timeout: 20000 });
  check('5번째 사람은 "가득 찬 방" 안내', (await K5.page.textContent('.modal')).includes('가득'));
  check('5번째 사람 입장 요청이 방장에게 뜨지 않음', !(await H.page.$('.on-approve-modal')));
  await L.shot(H, '22b_pc_lobby_4p');
  // 4명 대결 한 판
  await ev(H, () => { window.__fakeDur = 5000; window.__fakeSkill = 0.95; });
  for (const [c, sk] of [[K2, 0.3], [K3, 0.6], [K4, 0.1]]) { await ev(c, (x) => { window.__fakeDur = 5000; window.__fakeSkill = x; }, sk); }
  for (const c of [K2, K3, K4]) { await c.page.waitForSelector('.on-ready:not([disabled])', { timeout: 10000 }); await c.page.click('.on-ready'); }
  await H.page.waitForSelector('.on-start:not([disabled])', { timeout: 15000 });
  await H.page.click('.on-start');
  await H.page.waitForSelector('.on-battle-root', { timeout: 10000 });
  await L.W(2500);
  check('대결 중 상대 3명 표시', (await H.page.$$('.on-opp-row')).length === 3);
  await L.W(4000);
  const k4rows = await K4.page.$$eval('.on-opp-row .on-opp-score', (els) => els.map((e) => e.textContent));
  check('손님끼리도 점수가 보임(방장이 전달)', k4rows.length === 3 && k4rows.filter((t) => t !== '0').length >= 2, k4rows);
  await L.shot(H, '22c_pc_battle_4p');
  for (const c of [H, K2, K3, K4]) await waitResult(c, 40000);
  const t4 = await H.page.textContent('.on-res-title');
  check('4명 결과: 방장 1등', t4.includes('1등'), t4);
  check('4명 결과: 카드 4장 + 등수', (await H.page.$$('.on-res-side')).length === 4 && (await H.page.$$('.on-res-place')).length === 4);
  const t4k = await K4.page.textContent('.on-res-title');
  check('4명 결과: 손님도 등수 표시', /[234]등/.test(t4k), t4k);
  await L.shot(H, '22d_pc_result_4p');
  for (const c of [H, K2, K3, K4]) { await c.page.click('.on-again'); }
  await H.page.waitForSelector('.on-lobby');
  await K3.page.close({ runBeforeUnload: false }); await K4.page.close({ runBeforeUnload: false });
  // 잘못된 코드
  await K5.page.click('.modal .btn:not(.btn-primary)');
  await K5.page.waitForSelector('.on-join-btn');
  await K5.page.fill('.on-code-input', 'AB1'); await K5.page.click('.on-join-btn');
  check('잘못된 코드 → 버튼 옆 오류 문구', (await K5.page.textContent('.on-card-join .on-err')).length > 0, await K5.page.textContent('.on-card-join .on-err'));

  // ---- 12. 방장이 방 닫기 → 손님 안내
  await H.page.click('.on-leave'); await H.page.click('.modal .btn-primary');
  await K2.page.waitForSelector('.modal', { timeout: 10000 });
  check('방장이 나가면 손님에게 "방장이 방을 닫았어요" + 새 방 만들기', (await K2.page.textContent('.modal')).includes('방장이 방을 닫았어요'));
  await L.shot(K2, '23_phone_land_host_left');
  await K2.page.click('.modal .btn-primary');
  await K2.page.waitForSelector('.on-code', { timeout: 10000 });
  check('손님이 바로 새 방을 만들 수 있음', (await L.st(K2)).role === 'host');

  for (const c of [H, K2, K3, K4, K5]) out.errors[c.label] = c.logs;
  out.errors['딸'] = K.logs;
  const errCount = Object.values(out.errors).flat().filter((l) => !/favicon|Failed to load resource/.test(l)).length;
  check('콘솔 오류 0', errCount === 0, out.errors);
  out.sync = { round1: diff1, round3: diff3 };
  fs.writeFileSync(__dirname + '/flow-result.json', JSON.stringify(out, null, 1));
  console.log('PASSED', out.checks.filter((c) => c.ok).length, '/', out.checks.length);
  await L.close();
})().catch(async (e) => { console.error(e); fs.writeFileSync(__dirname + '/flow-result.json', JSON.stringify({ ...out, fatal: String(e) }, null, 1)); await L.close(); process.exit(1); });
