// [소유: UI 팀] 'settings' — 건반·노트 속도·소리·오디오 보정·아이디 관리 링크.
import { h } from '../core/dom.js';
import { go, toast } from '../core/router.js';
import { profile, getSettings, saveSettings, seg, stepper, toggle, page, setPref } from './common.js';
import * as YtLib from '../engine/ytlibrary.js';
import { diffConfig, DIFF_FIELDS, DIFF_PRESETS, CHORD_LEVELS, rankConfig, priceConfig, RANK_WEIGHTS, RANK_PRESETS, RANK_MODES, RANK_W_MIN, RANK_W_MAX, RANK_W_STEP } from '../engine/chartconfig.js';
import { ITEMS, SLOTS, BASE_PRICE, PRICE_MIN, PRICE_MAX, cleanPrices } from '../char/catalog.js';
import { buildCustomChart } from '../engine/chart.js';
import { ORIGINAL_SONGS, buildOriginalChart } from '../engine/songs.js';
import { icon } from './icons.js';
import { bus } from '../core/bus.js';
import * as Req from '../online/requests.js';
import { DEVICE_LABEL } from '../online/scores.js';
import { maybeStartRequestServer } from './reqserve.js';

function row(ico, title, desc, ctrl, cls = '') {
  return h('div', { class: 'ui-set-row ' + cls },
    h('span', { class: 'ui-set-ico' }, icon(ico)),
    h('div', { class: 'ui-set-text' }, h('b', null, title), desc ? h('small', null, desc) : null),
    h('div', { class: 'ui-set-ctrl' }, ctrl));
}

export const settingsScreen = {
  mount(el) {
    const p = profile();
    if (!p) { go('profiles', {}, { replace: true }); return; }
    const s = getSettings(p);
    const fmtOffset = (ms) => (ms > 0 ? '+' : '') + Math.round(ms) + 'ms';

    const vol = h('input', { type: 'range', class: 'ui-range', min: '0', max: '100', step: '5', value: String(Math.round((s.volume ?? 0.8) * 100)), 'aria-label': '소리 크기' });
    const volOut = h('output', { class: 'ui-range-val' }, Math.round((s.volume ?? 0.8) * 100) + '%');
    vol.addEventListener('input', () => { volOut.textContent = vol.value + '%'; });
    vol.addEventListener('change', () => saveSettings({ volume: +vol.value / 100 }));

    const ghGroup = h('section', { class: 'card ui-set-group', id: 'ghAuthGroup' });
    function renderGhGroup() {
      const auth = YtLib.getGhAuth();
      const loggedIn = YtLib.isAdmin();
      const days = YtLib.tokenDaysLeft();
      if (loggedIn) {
        const syncBtn = h('button', { type: 'button', class: 'btn btn-sm btn-primary' }, '게임+악보 올리기');
        syncBtn.addEventListener('click', async () => {
          syncBtn.disabled = true; syncBtn.textContent = '올리는 중…';
          try {
            const res = await YtLib.pushGhDeploy((st) => { syncBtn.textContent = st; });
            const htmlMsg = { uploaded: ' + 게임 파일', 'skip-older': ' (게임 파일은 온라인이 더 최신이라 건너뜀)' }[res.html] || '';
            toast(`악보 ${res.count}곡을 올렸어요${htmlMsg}!`, { kind: 'good' });
          } catch (e) {
            toast(e?.message || '깃허브 업로드에 실패했어요.', { kind: 'warn' });
          } finally { syncBtn.disabled = false; syncBtn.textContent = '게임+악보 올리기'; }
        });
        const outBtn = h('button', { type: 'button', class: 'btn btn-sm btn-ghost' }, '로그아웃');
        const bkBtn = h('button', { type: 'button', class: 'btn btn-sm' }, '점수판 백업');
        bkBtn.addEventListener('click', async () => {
          bkBtn.disabled = true; bkBtn.textContent = '백업 중…';
          try { const r = await YtLib.pushScoresBackup(); toast(`점수 기록 ${r.count}개를 GitHub에 백업했어요.`, { kind: 'good' }); }
          catch (e) { toast(e?.message || '백업하지 못했어요.', { kind: 'warn' }); }
          finally { bkBtn.disabled = false; bkBtn.textContent = '점수판 백업'; }
        });
        outBtn.addEventListener('click', () => { YtLib.logoutGh(); toast('GitHub 로그아웃했어요.'); renderGhGroup(); });
        // 보통·어려움 난이도 자세히 정하기(모두에게 적용) + 곡별 미리보기 표
        const styleBox = h('div');
        // 관리자 칸이 너무 길어서 접어 둠: 제목 옆에 저장 안 된 변경이 있는지 표시
        const fold = (title, body) => {
          const note = h('span', { class: 'ui-admfold-note' });
          const d = h('details', { class: 'ui-adv ui-admfold' }, h('summary', null, h('span', null, title), note), body);
          d.note = (dirty) => { note.textContent = dirty ? '저장 안 됨' : ''; };
          return d;
        };
        const styleFold = fold('난이도 자세히 정하기', styleBox);
        const openDiff = new Set();
        const preview = h('div', { class: 'ui-hint', style: 'margin-top:8px;overflow-x:auto' });
        const songSel = h('select', { class: 'ui-input', style: 'max-width:100%;margin-top:6px', 'aria-label': '미리볼 곡' });
        let libSongs = [];
        let draft = JSON.parse(JSON.stringify(diffConfig()));
        const same = () => JSON.stringify(draft) === JSON.stringify(diffConfig());
        const rate = (ns) => { const dur = ns.length > 1 ? ns.at(-1).time - ns[0].time : 1; return `${ns.length}개 · 초당 ${(ns.length / Math.max(1, dur)).toFixed(1)}`; };
        const renderPreview = () => {
          const keys = s.keys || 7;
          const th = (x) => h('th', { style: 'text-align:left;padding:2px 8px 2px 0' }, x); const td = (x) => h('td', { style: 'padding:2px 8px 2px 0' }, x);
          const rows = [];
          const it = libSongs.find((x) => x.videoId === songSel.value);
          const env = it && YtLib.unpackYtSongEnv(it);
          if (env) rows.push(h('tr', null, th('이 유튜브 곡'), ...['easy', 'normal', 'hard'].map((d) => td(rate(buildCustomChart({ bpm: it.bpm, firstBeat: it.firstBeat, lengthSec: it.lengthSec, difficulty: d, keys, env, seed: 7, diffCfg: draft[d] || null }).notes)))));
          for (const sg of ORIGINAL_SONGS) rows.push(h('tr', null, th(sg.title), ...['easy', 'normal', 'hard'].map((d) => td(rate(buildOriginalChart(sg.id, d, keys, { origPct: draft[d]?.origPct }).notes)))));
          preview.replaceChildren(h('table', null, h('tr', null, th(''), th('쉬움'), th('보통'), th('어려움')), ...rows),
            h('p', { style: 'margin:4px 0 0' }, `${keys}건반 기준 노트 수. 저장 전에도 바로 바뀌어 보여요. 참고: 초당 2개 쉬움 · 3~4개 보통 · 5~8개 어려움`));
        };
        songSel.addEventListener('change', renderPreview);
        YtLib.loadYtLibrary().then((list) => {
          libSongs = (list || []).filter((x) => x.packedEnv);
          songSel.replaceChildren(...libSongs.map((x) => h('option', { value: x.videoId }, x.title)));
          renderPreview();
        }).catch(() => {});
        const saveBtn = h('button', { type: 'button', class: 'btn btn-sm btn-primary' }, '모두에게 저장');
        const resetBtn = h('button', { type: 'button', class: 'btn btn-sm btn-ghost' }, '저장된 값으로 되돌리기');
        const dirty = h('span', { class: 'ui-hint', style: 'margin:0' });
        const updDirty = () => { const d = !same(); saveBtn.disabled = !d; resetBtn.disabled = !d; dirty.textContent = d ? '바꾼 내용이 아직 저장되지 않았어요.' : '저장된 설정이에요.'; styleFold.note(d); };
        saveBtn.addEventListener('click', async () => {
          saveBtn.disabled = true; saveBtn.textContent = '저장 중…';
          try { await YtLib.setSharedDiffConfig(draft); toast('보통·어려움 난이도를 저장했어요. 다른 기기는 새로고침하면 적용돼요.', { kind: 'good' }); }
          catch (e) { toast(e?.message || '저장하지 못했어요.', { kind: 'warn' }); }
          saveBtn.textContent = '모두에게 저장'; draft = JSON.parse(JSON.stringify(diffConfig())); renderStyle();
        });
        resetBtn.addEventListener('click', () => { draft = JSON.parse(JSON.stringify(diffConfig())); renderStyle(); });
        const diffPanel = (d) => {
          const box = h('div', { class: 'ui-diffcfg', 'data-diff': d });
          const presets = h('div', { class: 'ui-btn-row', style: 'margin:4px 0 8px;flex-wrap:wrap' },
            h('span', { class: 'ui-hint', style: 'margin:0 4px 0 0' }, '빠른 선택:'),
            ...Object.entries(DIFF_PRESETS).map(([id, p]) => h('button', { type: 'button', class: 'btn btn-sm btn-ghost', 'data-preset': id, onclick: () => { draft[d] = { ...p.v }; renderStyle(); } }, p.name)));
          const fields = DIFF_FIELDS.map((f) => {
            const ctrl = f.bool ? toggle({ label: f.label, checked: !!draft[d][f.k], onChange: (v) => { draft[d][f.k] = v; updDirty(); renderPreview(); } })
              : stepper({ label: f.label, value: draft[d][f.k], min: f.min, max: f.max, step: f.step, format: f.fmt, onChange: (v) => { draft[d][f.k] = v; updDirty(); renderPreview(); } });
            return h('div', { class: 'ui-set-row ui-diffcfg-row', 'data-field': f.k }, h('div', { class: 'ui-set-text' }, h('b', null, f.label), h('small', null, f.hint)), ctrl);
          });
          box.append(presets, ...fields);
          const det = h('details', { class: 'ui-adv ui-admfold-sub', open: openDiff.has(d) || null }, h('summary', null, d === 'normal' ? '보통' : '어려움'), box);
          det.addEventListener('toggle', () => { if (det.open) openDiff.add(d); else openDiff.delete(d); });
          return det;
        };
        const renderStyle = () => {
          styleBox.replaceChildren(
            h('p', { class: 'ui-hint', style: 'margin:0 0 6px' }, '쉬움은 고정이에요. 보통·어려움을 항목별로 정한 뒤 "모두에게 저장"을 눌러요. 설정을 바꾸면 그 난이도의 점수판은 새로 시작돼요.'),
            diffPanel('normal'), diffPanel('hard'),
            h('div', { class: 'ui-btn-row', style: 'margin:8px 0;flex-wrap:wrap;align-items:center' }, saveBtn, resetBtn, dirty),
            h('label', { class: 'ui-label-sm', style: 'display:block;margin-top:10px' }, '미리보기 (노트 수)'), songSel, preview);
          updDirty(); renderPreview();
        };
        renderStyle();
        // 곡별 통합 순위: 가중치·목록 방식(모두에게 적용, 예전 기록도 바로 다시 줄 세움)
        const rankBox = h('div');
        const rankFold = fold('곡별 순위 가중치', rankBox);
        let rDraft = rankConfig();
        const rSaveBtn = h('button', { type: 'button', class: 'btn btn-sm btn-primary' }, '모두에게 저장');
        const rResetBtn = h('button', { type: 'button', class: 'btn btn-sm btn-ghost' }, '저장된 값으로 되돌리기');
        const rDirty = h('span', { class: 'ui-hint', style: 'margin:0' });
        const rSame = () => JSON.stringify(rDraft) === JSON.stringify(rankConfig());
        const rUpd = () => { const d = !rSame(); rSaveBtn.disabled = !d; rResetBtn.disabled = !d; rDirty.textContent = d ? '바꾼 내용이 아직 저장되지 않았어요.' : '저장된 설정이에요.'; rankFold.note(d); };
        rSaveBtn.addEventListener('click', async () => {
          rSaveBtn.disabled = true; rSaveBtn.textContent = '저장 중…';
          try { await YtLib.setSharedRankConfig(rDraft); toast('순위 가중치를 저장했어요. 다른 기기는 새로고침하면 적용돼요.', { kind: 'good' }); }
          catch (e) { toast(e?.message || '저장하지 못했어요.', { kind: 'warn' }); }
          rSaveBtn.textContent = '모두에게 저장'; rDraft = rankConfig(); renderRank();
        });
        rResetBtn.addEventListener('click', () => { rDraft = rankConfig(); renderRank(); });
        const renderRank = () => {
          const groups = {};
          for (const f of RANK_WEIGHTS) (groups[f.group] = groups[f.group] || []).push(f);
          rankBox.replaceChildren(
            h('p', { class: 'ui-hint', style: 'margin:0 0 6px' }, '기록 → 곡별 순위에서는 난이도·건반 수·기기가 달라도 한 곡에서 함께 겨뤄요. 환산 점수 = 점수 × 난이도 × 건반 수 × 기기 가중치. 저장하면 예전 기록도 바로 다시 줄을 세워요.'),
            h('div', { class: 'ui-diffcfg card' },
              h('div', { class: 'ui-set-row ui-diffcfg-row' }, h('div', { class: 'ui-set-text' }, h('b', null, '목록 방식'), h('small', null, '한 사람이 여러 설정으로 기록했을 때')),
                seg({ label: '목록 방식', value: rDraft.mode, options: Object.entries(RANK_MODES).map(([value, label]) => ({ value, label })), onChange: (v) => { rDraft.mode = v; rUpd(); } })),
              h('div', { class: 'ui-btn-row', style: 'margin:8px 0;flex-wrap:wrap' },
                h('span', { class: 'ui-hint', style: 'margin:0 4px 0 0' }, '가중치 빠른 선택:'),
                ...Object.entries(RANK_PRESETS).map(([id, pr]) => h('button', { type: 'button', class: 'btn btn-sm btn-ghost', 'data-rank-preset': id, onclick: () => { rDraft = { ...rDraft, w: { ...pr.w } }; renderRank(); } }, pr.name))),
              ...Object.entries(groups).flatMap(([g, fs]) => [
                h('h4', { class: 'ui-label-sm', style: 'margin:8px 0 0' }, g),
                ...fs.map((f) => h('div', { class: 'ui-set-row ui-diffcfg-row', 'data-weight': f.k },
                  h('div', { class: 'ui-set-text' }, h('b', null, f.label), f.hint ? h('small', null, f.hint) : null),
                  stepper({ label: f.label + ' 가중치', value: rDraft.w[f.k], min: RANK_W_MIN, max: RANK_W_MAX, step: RANK_W_STEP, format: (v) => '×' + v.toFixed(2), onChange: (v) => { rDraft.w[f.k] = +v.toFixed(2); rUpd(); } }))),
              ])),
            h('div', { class: 'ui-btn-row', style: 'margin:8px 0;flex-wrap:wrap;align-items:center' }, rSaveBtn, rResetBtn, rDirty));
          rUpd();
        };
        renderRank();
        // 상점 가격: 아이템마다 별 가격(모두에게 적용, 이미 산 아이템은 그대로)
        const priceBox = h('div');
        const priceFold = fold('상점 가격 정하기', priceBox);
        let pDraft = priceConfig(); let pSlot = 'lane';
        const pSaveBtn = h('button', { type: 'button', class: 'btn btn-sm btn-primary' }, '모두에게 저장');
        const pResetBtn = h('button', { type: 'button', class: 'btn btn-sm btn-ghost' }, '저장된 값으로 되돌리기');
        const pBaseBtn = h('button', { type: 'button', class: 'btn btn-sm btn-ghost' }, '이 종류를 처음 가격으로');
        const pDirty = h('span', { class: 'ui-hint', style: 'margin:0' });
        const pUpd = () => { const d = JSON.stringify(cleanPrices(pDraft)) !== JSON.stringify(priceConfig()); pSaveBtn.disabled = !d; pResetBtn.disabled = !d; pDirty.textContent = d ? '바꾼 내용이 아직 저장되지 않았어요.' : '저장된 가격이에요.'; priceFold.note(d); };
        const pItems = () => ITEMS.filter((i) => i.slot === pSlot && BASE_PRICE[i.id] > 0);
        pSaveBtn.addEventListener('click', async () => {
          pSaveBtn.disabled = true; pSaveBtn.textContent = '저장 중…';
          try { await YtLib.setSharedPrices(cleanPrices(pDraft)); toast('상점 가격을 저장했어요. 다른 기기는 새로고침하면 적용돼요.', { kind: 'good' }); }
          catch (e) { toast(e?.message || '저장하지 못했어요.', { kind: 'warn' }); }
          pSaveBtn.textContent = '모두에게 저장'; pDraft = priceConfig(); renderPrices();
        });
        pResetBtn.addEventListener('click', () => { pDraft = priceConfig(); renderPrices(); });
        pBaseBtn.addEventListener('click', () => { for (const i of pItems()) delete pDraft[i.id]; renderPrices(); });
        const slotSel = h('select', { class: 'ui-input', style: 'max-width:180px', 'aria-label': '상점 종류', id: 'admPriceSlot' }, ...SLOTS.map((x) => h('option', { value: x.id }, x.label)));
        slotSel.value = pSlot; slotSel.addEventListener('change', () => { pSlot = slotSel.value; renderPrices(); });
        const pList = h('div');
        const renderPrices = () => {
          pList.replaceChildren(...pItems().map((i) => {
            const inp = h('input', { class: 'ui-input', type: 'number', inputmode: 'numeric', min: PRICE_MIN, max: PRICE_MAX, step: 10, value: pDraft[i.id] ?? BASE_PRICE[i.id], 'aria-label': `${i.name} 가격(별)`, 'data-price': i.id, style: 'width:110px;text-align:right' });
            inp.addEventListener('input', () => { const v = parseInt(inp.value, 10); if (Number.isFinite(v)) pDraft[i.id] = v; else delete pDraft[i.id]; pUpd(); });
            inp.addEventListener('change', () => { pDraft = cleanPrices(pDraft); inp.value = pDraft[i.id] ?? BASE_PRICE[i.id]; pUpd(); });
            return h('div', { class: 'ui-set-row ui-diffcfg-row' }, h('div', { class: 'ui-set-text' }, h('b', null, i.name), h('small', null, `처음 가격 ★${BASE_PRICE[i.id]}`)), h('span', { style: 'display:inline-flex;align-items:center;gap:6px;flex:none' }, '★', inp));
          }));
          pUpd();
        };
        priceBox.replaceChildren(
          h('p', { class: 'ui-hint', style: 'margin:0 0 6px' }, `저장하면 모든 사람의 상점 가격이 바뀌어요. 이미 산 아이템은 그대로예요. (★${PRICE_MIN}~${PRICE_MAX})`),
          h('div', { class: 'ui-diffcfg card' }, h('div', { class: 'ui-btn-row', style: 'margin:0 0 8px;flex-wrap:wrap;align-items:center' }, slotSel, pBaseBtn), pList),
          h('div', { class: 'ui-btn-row', style: 'margin:8px 0;flex-wrap:wrap;align-items:center' }, pSaveBtn, pResetBtn, pDirty));
        renderPrices();
        // 휴대폰 분석 신청: 허락한 기기의 신청을 이 PC(실행기)가 C 방식으로 분석해 올림
        const reqBox = h('div');
        const reqFold = fold('휴대폰 분석 신청', reqBox);
        const renderReq = () => {
          const dv = Object.entries(Req.devices()).sort((a, b) => b[1].at - a[1].at);
          const waitN = dv.filter(([, d]) => d.state === 'wait').length; reqFold.note(false);
          reqFold.querySelector('.ui-admfold-note').textContent = waitN ? `허락 기다림 ${waitN}` : '';
          const devRow = ([pk, d]) => {
            const btn = (label, st, kind = 'btn-ghost') => h('button', { type: 'button', class: 'btn btn-sm ' + kind, onclick: () => Req.setDevice(pk, st) }, label);
            return h('div', { class: 'ui-set-row ui-diffcfg-row' },
              h('div', { class: 'ui-set-text' }, h('b', null, `${d.name || '이름 모름'} · ${DEVICE_LABEL[d.dev] || '기기 모름'}`), h('small', null, { allow: '허락함', deny: '거절함', wait: '허락을 기다려요' }[d.state] + ' · 기기 번호 ' + pk.slice(0, 8))),
              h('span', { class: 'ui-btn-row', style: 'margin:0;flex:none' },
                d.state !== 'allow' ? btn('허락', 'allow', 'btn-primary') : null,
                d.state !== 'deny' ? btn(d.state === 'allow' ? '허락 취소' : '거절', 'deny') : null,
                h('button', { type: 'button', class: 'btn btn-sm btn-ghost', title: '목록에서 지우기(다시 신청하면 다시 물어요)', onclick: () => Req.forgetDevice(pk) }, '지우기')));
          };
          const jobs = Req.recentJobs();
          reqBox.replaceChildren(
            h('p', { class: 'ui-hint', style: 'margin:0 0 6px' }, '가족이 휴대폰에서 유튜브 링크로 분석을 신청하면, 이 PC에서 게임실행.bat이 켜져 있는 동안 C(AI) 방식으로 분석해서 모두의 목록에 올려요. 처음 보는 기기는 한 번 허락해야 해요. 게임하는 동안은 분석을 미뤄요.'),
            row('youtube', '신청 받기', Req.serverRunning() ? '이 PC에서 신청을 받고 있어요.' : (Req.serveEnabled() ? 'PC 실행기(게임실행.bat)로 열었을 때만 받아요.' : '꺼져 있어요.'), toggle({ label: '신청 받기', checked: Req.serveEnabled(), onChange: (v) => { Req.setServeEnabled(v); if (v) maybeStartRequestServer().then(renderReq); else renderReq(); } })),
            h('h3', { class: 'ui-label-sm', style: 'margin:10px 0 4px' }, '기기'),
            dv.length ? h('div', { class: 'ui-diffcfg card' }, ...dv.map(devRow)) : h('p', { class: 'ui-hint' }, '아직 신청한 기기가 없어요.'),
            jobs.length ? h('h3', { class: 'ui-label-sm', style: 'margin:10px 0 4px' }, '최근 신청') : '',
            jobs.length ? h('div', { class: 'ui-diffcfg card' }, ...jobs.map((j) => h('div', { class: 'ui-set-row ui-diffcfg-row' },
              h('div', { class: 'ui-set-text' }, h('b', null, j.title), h('small', null, `${j.name} · ${Req.STATE_LABEL[j.state] || j.state}${j.msg ? ' · ' + j.msg : ''}`))))) : '');
        };
        renderReq();
        const offReq = bus.on('req:changed', () => { if (!reqBox.isConnected) { offReq(); return; } renderReq(); });
        ghGroup.replaceChildren(
          h('h2', { class: 'ui-set-h' }, '관리자 (악보 올리기)'),
          row('online', `@${auth.user} 관리자로 로그인됨`, (days != null ? (days <= 14 ? `⚠ 열쇠(토큰)가 ${Math.max(0, days)}일 뒤 끝나요. 새로 만들어 다시 로그인해 주세요. · ` : `열쇠 남은 기간 ${days}일 · `) : '') + '악보 목록(PC 실행기에서는 게임 파일도)을 올려요.', null),
          h('div', { class: 'ui-btn-row', style: 'margin:4px 0 8px' }, syncBtn, bkBtn, outBtn),
          row('music', '자동 업로드', '유튜브 곡을 분석하거나 지울 때마다 바로 GitHub에 반영해요.', toggle({ label: '자동 업로드', checked: auth.autoUpload !== false, onChange: (v) => YtLib.setGhAuth({ autoUpload: v }) })),
          styleFold,
          rankFold,
          priceFold,
          reqFold
        );
      } else {
        const repoInp = h('input', { class: 'ui-input', id: 'ghRepo', type: 'text', value: auth.repo, placeholder: 'owner/repo', autocomplete: 'off' });
        const brInp = h('input', { class: 'ui-input', id: 'ghBranch', type: 'text', value: auth.branch, placeholder: 'main', autocomplete: 'off', style: 'max-width:110px' });
        const tokInp = h('input', { class: 'ui-input', id: 'ghToken', type: 'password', value: '', placeholder: 'github_pat_... (전용 열쇠)', autocomplete: 'off' });
        const err = h('p', { class: 'ui-err', role: 'alert', style: 'margin:4px 0 0' });
        const loginBtn = h('button', { type: 'button', class: 'btn btn-sm btn-primary', id: 'ghLoginBtn' }, '로그인');
        loginBtn.addEventListener('click', async () => {
          err.textContent = '';
          loginBtn.disabled = true; loginBtn.textContent = '확인 중…';
          try {
            const res = await YtLib.loginGh({ token: tokInp.value, repo: repoInp.value, branch: brInp.value });
            loginBtn.textContent = '파일 올리는 중…';
            try {
              const dep = await YtLib.pushGhDeploy();
              toast(`@${res.user} 관리자 로그인 + 악보 ${dep.count}곡 올리기 완료!`, { kind: 'good' });
            } catch (de) {
              toast(`@${res.user} 로그인 완료! (자동 배포: ${de?.message || '실패'})`, { kind: 'warn' });
            }
            renderGhGroup();
          } catch (e) {
            err.textContent = e?.message || 'GitHub 로그인에 실패했어요.';
          } finally { loginBtn.disabled = false; loginBtn.textContent = '로그인'; }
        });
        const steps = h('ol', { class: 'ui-hint', style: 'margin:6px 0 10px;padding-left:18px;line-height:1.6' },
          h('li', null, 'GitHub 로그인 후 ', h('a', { href: 'https://github.com/settings/personal-access-tokens/new', target: '_blank', rel: 'noopener' }, '전용 열쇠 만들기 페이지'), '를 열어요.'),
          h('li', null, '이름: 리듬게임 · 만료: 가장 긴 기간(1년) 선택'),
          h('li', null, 'Repository access → "Only select repositories" → rhythm-game 하나만'),
          h('li', null, 'Permissions → Contents 만 "Read and write" → 만들기'),
          h('li', null, '나온 열쇠(github_pat_…)를 아래에 붙여 넣고 로그인'));
        const body = h('div', null,
          h('p', { class: 'ui-hint', style: 'margin:0 0 4px' }, '관리자만 필요해요. 게임·점수·아이디는 로그인 없이 모두 그대로 쓸 수 있어요.'),
          h('p', { class: 'ui-hint', style: 'margin:0' }, '이 열쇠는 rhythm-game 저장소 파일만 고칠 수 있어서, 잃어버려도 다른 저장소·계정은 안전해요. 열쇠는 이 기기에만 저장돼요(다른 가족 기기엔 넣지 마세요).'),
          steps,
          h('div', { class: 'ui-field', style: 'margin-bottom:8px' },
            h('label', { class: 'ui-label-sm', for: 'ghRepo' }, '저장소 / 브랜치'),
            h('div', { class: 'ui-input-row' }, repoInp, brInp)),
          h('div', { class: 'ui-field', style: 'margin-bottom:4px' },
            h('label', { class: 'ui-label-sm', for: 'ghToken' }, '전용 열쇠 (토큰)'),
            h('div', { class: 'ui-input-row' }, tokInp, loginBtn)),
          err);
        ghGroup.replaceChildren(
          h('details', null,
            h('summary', { class: 'ui-set-h', style: 'cursor:pointer' }, '관리자 로그인 (악보 올리기)'),
            body)
        );
      }
    }
    renderGhGroup();

    el.append(page({ title: '설정', cls: 'ui-settings' },
      h('section', { class: 'card ui-set-group' },
        h('h2', { class: 'ui-set-h' }, '플레이'),
        row('keys', '건반 수', '휴대폰은 5개가 쉬워요.', seg({ label: '건반 수', value: s.keys, options: [{ value: 5, label: '5개' }, { value: 7, label: '7개' }], onChange: (v) => { setPref('keysChosen', true); saveSettings({ keys: v }); } })),
        row('speed', '노트 속도', '빠를수록 노트 사이가 넓어져요.', stepper({ label: '노트 속도', value: s.speed, min: 1, max: 4, step: 0.5, format: (v) => v.toFixed(1) + '배', onChange: (v) => saveSettings({ speed: v }) })),
        row('music', '멜로디 분석 방식', 'A는 어디서나, B와 C는 PC 실행기에서만 돼요. C가 가장 정확해요(AI가 설치된 PC 전용).', seg({ label: '멜로디 분석 방식', value: s.analysisMode || 'browser', options: [{ value: 'browser', label: 'A (브라우저)' }, { value: 'python', label: 'B (Python 정밀)' }, { value: 'ai', label: 'C (AI 정밀)' }], onChange: (v) => saveSettings({ analysisMode: v }) })),
        row('music', '보통·어려움 난이도', (() => { const c = diffConfig(); const t = (x) => `정박 ${x.perBar}·반박 ${x.halves}·동시 ${x.chordMax}개(${CHORD_LEVELS[x.chordLv].name})`; return `보통: ${t(c.normal)} / 어려움: ${t(c.hard)} · 관리자가 정해요`; })(), h('span')),
        row('sparkle', '화려한 효과', '느린 기기에서는 꺼 주세요.', toggle({ label: '화려한 효과', checked: s.effects !== false, onChange: (v) => saveSettings({ effects: v }) }))),
      h('section', { class: 'card ui-set-group' },
        h('h2', { class: 'ui-set-h' }, '소리'),
        row('volume', '소리 크기', null, h('div', { class: 'ui-range-wrap' }, vol, volOut), 'ui-set-wide'),
        row('music', '효과음', '건반을 칠 때 나는 소리예요.', toggle({ label: '효과음', checked: s.sfx !== false, onChange: (v) => saveSettings({ sfx: v }) })),
        row('headphones', '소리 맞추기', `지금: ${fmtOffset(s.audioOffsetMs || 0)} · 블루투스 이어폰이면 꼭 해 주세요.`,
          h('button', { type: 'button', class: 'btn btn-sm', onclick: () => go('calibrate') }, '맞추기', icon('next')))),
      ghGroup,
      h('section', { class: 'card ui-set-group' },
        h('h2', { class: 'ui-set-h' }, '아이디'),
        row('edit', p.name, '이름·캐릭터 바꾸기, 백업하기, 지우기', h('button', { type: 'button', class: 'btn btn-sm', onclick: () => go('profile-edit', { id: p.id }) }, '관리', icon('next'))),
        row('swap', '다른 아이디로', '가족 중 다른 사람이 할 때', h('button', { type: 'button', class: 'btn btn-sm', onclick: () => go('profiles') }, '바꾸기', icon('next'))))));
  },
};
