// [소유: UI 팀] 'mysong' — 내 노래 3단계 마법사(UI-08/17/18/19).
//  ① 노래: 파일 또는 유튜브 링크(하나만 선택)  ② 빠르기: 자동 분석/두드리기/숫자/화면 소리 공유  ③ 확인·시작
// 엔진 팀 analyze.js·youtube.js 함수를 사용. 마법사 상태는 결과 화면에서 돌아와도 유지됨.
import { h } from '../core/dom.js';
import { go, toast } from '../core/router.js';
import * as Analyze from '../engine/analyze.js';
import * as YT from '../engine/youtube.js';
import * as YtLib from '../engine/ytlibrary.js';
import { profile, getSettings, seg, page, fmtTime, isFileProtocol, canShareScreenAudio, isTouch, pref } from './common.js';
import { playOptions, practiceDialog } from './songs.js';
import { icon } from './icons.js';
import { beatPicker } from './beatpick.js';
import { openCompare, hasLauncher } from './compare.js';
import { YouTubeClock } from '../engine/clock.js';
import * as Req from '../online/requests.js';
import { deviceKind } from '../online/scores.js';

const BPM_MIN = 40; const BPM_MAX = 300;
const FILE_ACCEPT = 'audio/*,video/*,.mp3,.wav,.m4a,.aac,.ogg,.oga,.flac,.mp4,.webm,.mov,.m4v';
const fresh = () => ({ step: 1, source: null, file: null, fileUrl: '', isVideo: false, title: '', lengthSec: 0, videoId: '', ytUrl: '', ytState: 'idle', bpm: null, firstBeat: 0, method: null, analysis: null, analyzed: false, bpmFrom: '', unsaved: null });
let W = fresh();

function resetAll() { if (W.fileUrl) { try { URL.revokeObjectURL(W.fileUrl); } catch {} } W = fresh(); }
const validBpm = (v) => Number.isFinite(+v) && +v >= BPM_MIN && +v <= BPM_MAX;
const roundBpm = (v) => Math.round(+v * 100) / 100; // 소수 첫째 자리로 자르면 긴 곡 뒤쪽에서 노트가 밀림
const stripExt = (n) => String(n || '').replace(/\.[^.]+$/, '').slice(0, 40);
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'timeout' })), ms))]);

function probeDuration(url, isVideo) {
  return new Promise((res) => {
    const m = document.createElement(isVideo ? 'video' : 'audio');
    m.preload = 'metadata'; m.muted = true;
    const done = (v) => { m.removeAttribute('src'); try { m.load(); } catch {} res(v); };
    m.onloadedmetadata = () => done(Number.isFinite(m.duration) ? m.duration : 0);
    m.onerror = () => done(-1);
    setTimeout(() => done(0), 8000);
    m.src = url;
  });
}

export const mysongScreen = {
  tab: 'play',
  mount(el, params = {}) {
    if (!profile()) { go('profiles', {}, { replace: true }); return; }
    if (params.reset) resetAll();
    const disposers = new Set();
    const onUnmount = (fn) => { disposers.add(fn); return fn; };
    let stepDisposers = [];
    const body = h('div', { class: 'ui-wiz-body' });
    const steps = h('ol', { class: 'ui-wiz-steps', 'aria-label': '단계' });
    const head = page({ title: '내 노래로 하기', backTo: () => go('home'), backLabel: '처음', cls: 'ui-mysong' }, steps, body);
    el.append(head);

    function renderSteps() {
      const names = ['노래', '빠르기', '시작'];
      steps.replaceChildren(...names.map((n, i) => h('li', { class: 'ui-wiz-step' + (W.step === i + 1 ? ' on' : '') + (W.step > i + 1 ? ' done' : ''), 'aria-current': W.step === i + 1 ? 'step' : null },
        h('span', { class: 'ui-wiz-dot' }, W.step > i + 1 ? icon('check') : String(i + 1)), h('span', { class: 'ui-wiz-name' }, n))));
    }
    function show(step) {
      stepDisposers.forEach((f) => { try { f(); } catch {} }); stepDisposers = [];
      W.step = step; renderSteps(); body.replaceChildren();
      if (step === 1) step1(); else if (step === 2) step2(); else step3();
      el.scrollTop = 0;
    }
    const stepOff = (fn) => stepDisposers.push(fn);

    // ───────────── ① 노래 고르기
    function step1() {
      const panel = h('div', { class: 'ui-src-panel' });
      const next = h('button', { type: 'button', class: 'btn btn-primary btn-lg', id: 'wizNext1' }, '다음', icon('next'));
      const ready = () => (W.source === 'file' && W.file) || (W.source === 'youtube' && W.videoId && W.lengthSec > 0 && W.ytState === 'ok');
      const upd = () => { next.disabled = !ready(); };
      const tiles = h('div', { class: 'ui-src-tiles', role: 'radiogroup', 'aria-label': '노래 가져오기' },
        srcTile('file', 'file', '내 파일', '음악·영상 파일'),
        srcTile('youtube', 'youtube', '유튜브 링크', '링크를 붙여 넣어요'));
      function srcTile(id, ico, title, sub) {
        const b = h('button', { type: 'button', role: 'radio', class: 'ui-src-tile', 'aria-checked': String(W.source === id), 'data-src': id },
          h('span', { class: 'ui-src-ico' }, icon(ico)), h('b', null, title), h('small', null, sub));
        b.addEventListener('click', () => { if (W.source !== id) { W.source = id; W.bpm = null; W.analysis = null; W.analyzed = false; W.method = null; W.firstBeat = 0; } tiles.querySelectorAll('.ui-src-tile').forEach((t) => t.setAttribute('aria-checked', String(t.dataset.src === id))); renderPanel(); });
        return b;
      }
      function renderPanel() {
        panel.replaceChildren();
        if (W.source === 'file') filePanel(); else if (W.source === 'youtube') ytPanel();
        else panel.append(h('p', { class: 'ui-hint ui-center-text' }, '어디서 노래를 가져올까요?'));
        upd();
      }

      function titleField() {
        const inp = h('input', { class: 'ui-input', id: 'wizTitle', type: 'text', maxlength: '40', value: W.title, placeholder: '노래 이름', autocomplete: 'off' });
        inp.addEventListener('input', () => { W.title = inp.value; });
        return h('div', { class: 'ui-field' }, h('label', { class: 'ui-label-sm', for: 'wizTitle' }, '노래 이름'), inp);
      }

      function filePanel() {
        const input = h('input', { type: 'file', accept: FILE_ACCEPT, hidden: true, id: 'wizFile' });
        const err = h('p', { class: 'ui-err', role: 'alert' });
        input.addEventListener('change', () => { if (input.files?.[0]) setFile(input.files[0]); input.value = ''; });
        const drop = h('label', { class: 'ui-drop', for: 'wizFile', tabindex: '0' },
          h('span', { class: 'ui-drop-ico' }, icon('file')),
          h('b', null, W.file ? '다른 파일 고르기' : '파일 고르기'),
          h('small', null, isTouch() ? 'mp3 · m4a · mp4 등' : '여기로 끌어 놓아도 돼요 · mp3 · m4a · mp4 등'));
        drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
        drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('is-over'); });
        drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
        drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('is-over'); const f = e.dataTransfer?.files?.[0]; if (f) setFile(f); });

        async function setFile(f) {
          const okType = /^(audio|video)\//.test(f.type) || /\.(mp3|wav|m4a|aac|ogg|oga|flac|mp4|webm|mov|m4v)$/i.test(f.name);
          if (!okType) { err.textContent = '음악이나 영상 파일만 쓸 수 있어요.'; return; }
          err.textContent = '';
          if (W.fileUrl) { try { URL.revokeObjectURL(W.fileUrl); } catch {} }
          Object.assign(W, { file: f, fileUrl: URL.createObjectURL(f), isVideo: /^video\//.test(f.type) || /\.(mp4|webm|mov|m4v)$/i.test(f.name), title: stripExt(f.name), lengthSec: 0, bpm: null, analysis: null, analyzed: false, method: null, firstBeat: 0 });
          renderPanel();
          const d = await probeDuration(W.fileUrl, W.isVideo);
          if (W.file !== f) return;
          if (d === -1) { err.textContent = '이 파일은 재생할 수 없어요. 다른 파일을 골라 주세요.'; W.file = null; renderPanel(); panel.querySelector('.ui-err').textContent = '이 파일은 재생할 수 없어요. 다른 파일을 골라 주세요.'; return; }
          if (d > 0) { W.lengthSec = d; const lb = panel.querySelector('.ui-src-len'); if (lb) lb.textContent = fmtTime(d); }
        }

        panel.append(drop, input, err);
        if (W.file) {
          panel.append(h('div', { class: 'ui-src-card' },
            h('span', { class: 'ui-src-card-ico' }, icon(W.isVideo ? 'monitor' : 'music')),
            h('div', { class: 'ui-src-card-text' }, h('b', null, W.file.name), h('small', null, (W.file.size / 1048576).toFixed(1) + 'MB · ', h('span', { class: 'ui-src-len' }, W.lengthSec ? fmtTime(W.lengthSec) : '길이 확인 중…')))),
          titleField(),
          h('p', { class: 'ui-hint' }, '파일은 이 기기 안에서만 써요. 어디에도 올라가지 않아요.'));
        }
      }

      function ytPanel() {
        const url = h('input', { class: 'ui-input', id: 'wizYt', type: 'url', inputmode: 'url', autocomplete: 'off', placeholder: 'https://youtu.be/…', value: W.ytUrl, 'aria-describedby': 'wizYtErr' });
        const load = h('button', { type: 'button', class: 'btn btn-primary', id: 'wizYtLoad' }, '불러오기');
        const err = h('p', { class: 'ui-err', id: 'wizYtErr', role: 'alert' });
        const card = h('div', { class: 'ui-yt-card-wrap' });
        url.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doLoad(); } });
        url.addEventListener('input', () => { err.textContent = ''; url.classList.remove('is-err'); });
        load.addEventListener('click', doLoad);

        async function doLoad() {
          const v = url.value.trim();
          W.ytUrl = v;
          const id = v ? YT.parseYouTubeId?.(v) : null;
          if (!id) { err.textContent = v ? '유튜브 링크가 맞는지 확인해 주세요.' : '유튜브 링크를 붙여 넣어 주세요.'; url.classList.add('is-err'); url.focus(); return; }
          if (id !== W.videoId) Object.assign(W, { bpm: null, analysis: null, analyzed: false, method: null, firstBeat: 0, title: '', lengthSec: 0 });
          W.videoId = id; W.ytState = 'loading'; renderCard(); upd();
          load.disabled = true;
          let info = null;
          try { info = typeof YT.getVideoInfo === 'function' ? await withTimeout(YT.getVideoInfo(id), 9000) : null; } catch (e) { info = null; }
          load.disabled = false;
          if (W.videoId !== id) return;
          if (info?.title && !W.title) W.title = String(info.title).slice(0, 40);
          if (info?.lengthSec > 0) W.lengthSec = Math.round(info.lengthSec);
          if (!W.title) W.title = '유튜브 노래';
          W.ytState = 'ok'; renderCard(); upd();
        }

        function renderCard() {
          card.replaceChildren();
          if (!W.videoId) return;
          if (W.ytState === 'loading') { card.append(h('div', { class: 'ui-src-card' }, h('span', { class: 'ui-spinner', 'aria-hidden': 'true' }), h('b', null, '영상 정보를 불러오는 중이에요…'))); return; }
          const thumb = h('img', { class: 'ui-yt-thumb', alt: '', loading: 'lazy', src: `https://i.ytimg.com/vi/${W.videoId}/mqdefault.jpg` });
          thumb.addEventListener('error', () => thumb.replaceWith(h('span', { class: 'ui-yt-thumb ui-yt-thumb-ph' }, icon('youtube'))));
          card.append(h('div', { class: 'ui-src-card ui-yt-card' }, thumb,
            h('div', { class: 'ui-src-card-text' }, h('b', null, W.title || '유튜브 노래'), h('small', null, W.lengthSec ? '길이 ' + fmtTime(W.lengthSec) : '길이를 알려 주세요'))));
          card.append(titleField());
          // 길이를 못 알아냈거나 고치고 싶을 때 직접 입력
          const mm = h('input', { class: 'ui-input ui-input-num', id: 'wizLenM', type: 'number', inputmode: 'numeric', min: '0', max: '59', value: W.lengthSec ? String(Math.floor(W.lengthSec / 60)) : '', placeholder: '3', 'aria-label': '분' });
          const ss = h('input', { class: 'ui-input ui-input-num', id: 'wizLenS', type: 'number', inputmode: 'numeric', min: '0', max: '59', value: W.lengthSec ? String(W.lengthSec % 60) : '', placeholder: '30', 'aria-label': '초' });
          const lenErr = h('p', { class: 'ui-err', role: 'alert' });
          const apply = () => {
            const sec = (+mm.value || 0) * 60 + (+ss.value || 0);
            if (sec >= 10 && sec <= 3600) { W.lengthSec = sec; lenErr.textContent = ''; } else { W.lengthSec = 0; lenErr.textContent = (mm.value || ss.value) ? '10초에서 60분 사이로 적어 주세요.' : ''; }
            const sm = card.querySelector('.ui-yt-card small'); if (sm) sm.textContent = W.lengthSec ? '길이 ' + fmtTime(W.lengthSec) : '길이를 알려 주세요';
            upd();
          };
          mm.addEventListener('input', apply); ss.addEventListener('input', apply);
          const lenRow = h('div', { class: 'ui-field' },
            h('label', { class: 'ui-label-sm', for: 'wizLenM' }, '노래 길이'),
            h('div', { class: 'ui-len-row' }, mm, h('span', null, '분'), ss, h('span', null, '초')),
            lenErr);
          if (W.lengthSec) card.append(h('details', { class: 'ui-adv' }, h('summary', null, '길이 고치기'), lenRow));
          else card.append(h('p', { class: 'ui-hint ui-warn-text' }, '영상 길이를 못 알아냈어요. 직접 적어 주세요.'), lenRow);
          card.append(requestBox(W.videoId));
        }

        // 집 PC 에 분석 신청(실행기가 없는 기기용): PC 가 C 방식으로 분석해 모두의 목록에 올림
        function requestBox(videoId) {
          const box = h('div', { class: 'ui-req-box', hidden: true });
          const fill = () => {
            const mine = Req.myRequests().find((r) => r.videoId === videoId);
            const send = h('button', { type: 'button', class: 'btn btn-sm' + (mine ? ' btn-ghost' : ' btn-primary'), id: 'wizReq' }, icon('globe'), mine ? '다시 신청' : '집 PC에 분석 신청');
            send.addEventListener('click', async () => {
              send.disabled = true; send.textContent = '보내는 중…';
              try {
                const n = await Req.sendRequest({ videoId, title: (W.title || '').trim() || '유튜브 노래', lengthSec: W.lengthSec, name: profile()?.name, dev: deviceKind() });
                if (!n) throw new Error('신청을 보내지 못했어요. 인터넷 연결을 확인해 주세요.');
                toast('신청했어요! 집 PC가 분석해서 올리면 위 "내 분석 신청"에서 바로 할 수 있어요.', { kind: 'good', ms: 4500 });
                renderMyReqs();
              } catch (e) { toast(e?.message || '신청을 보내지 못했어요.', { kind: 'warn' }); }
              fill();
            });
            box.replaceChildren(
              h('p', { class: 'ui-hint', style: 'margin:0' }, mine ? '이미 집 PC에 분석을 신청한 곡이에요.' : '휴대폰에서는 자동 분석이 어려워요. 집 PC에 신청하면 PC가 가장 정확한 C 방식으로 분석해서 모두의 목록에 올려 줘요(PC가 켜져 있을 때).'),
              h('div', { class: 'ui-btn-row', style: 'margin:6px 0 0' }, send));
          };
          // 이 기기에 실행기가 있으면 여기서 바로 분석하면 되니까 안 보임. 이미 목록에 있는 곡도 안 보임
          Promise.all([hasLauncher(), YtLib.loadYtLibrary()]).then(([local, lib]) => {
            if (local || lib.some((x) => x.videoId === videoId && x.packedEnv) || !box.isConnected) return;
            fill(); box.hidden = false;
          }).catch(() => {});
          return box;
        }

        if (isFileProtocol()) panel.append(h('p', { class: 'ui-note-line', id: 'wizFileProto' }, icon('info'), '유튜브는 웹 주소로 열어야 해요.'));
        panel.append(
          h('div', { class: 'ui-field' }, h('label', { class: 'ui-label-sm', for: 'wizYt' }, '유튜브 링크'), h('div', { class: 'ui-input-row' }, url, load), err),
          card);
        renderCard();
      }

      const reqWrap = h('section', { class: 'card ui-wiz-card ui-yt-saved', id: 'wizMyReqs', hidden: true });
      async function renderMyReqs() {
        const mine = Req.myRequests();
        if (!mine.length) { reqWrap.hidden = true; reqWrap.replaceChildren(); return; }
        const [lib, st] = await Promise.all([YtLib.loadYtLibrary(), Req.loadMyStatus().catch(() => ({}))]);
        reqWrap.hidden = false;
        const rows = mine.map((r) => {
          const it = lib.find((x) => x.videoId === r.videoId && x.packedEnv);
          const state = it ? 'done' : (st[r.videoId]?.state || 'sent');
          const thumb = h('img', { class: 'ui-yt-thumb', alt: '', loading: 'lazy', src: `https://i.ytimg.com/vi/${r.videoId}/mqdefault.jpg` });
          thumb.addEventListener('error', () => thumb.replaceWith(h('span', { class: 'ui-yt-thumb ui-yt-thumb-ph' }, icon('youtube'))));
          const play = it ? h('button', { type: 'button', class: 'btn btn-primary btn-sm', onclick: () => {
            const env = YtLib.unpackYtSongEnv(it);
            Object.assign(W, { source: 'youtube', file: null, isVideo: false, videoId: it.videoId, ytUrl: `https://www.youtube.com/watch?v=${it.videoId}`, ytState: 'ok',
              title: it.title, bpm: it.bpm, firstBeat: +it.firstBeat || 0, lengthSec: it.lengthSec || 0, method: 'auto', bpmFrom: 'auto',
              analysis: env ? { bpm: it.bpm, firstBeat: +it.firstBeat || 0, lengthSec: it.lengthSec || 0, confidence: 1, env } : null, analyzed: !!env });
            show(3);
          } }, icon('play'), '바로 시작') : null;
          const del = h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => { Req.forgetRequest(r.videoId); renderMyReqs(); } }, it ? '목록에서 빼기' : '지우기');
          const msg = st[r.videoId]?.msg && (state === 'failed') ? ' · ' + st[r.videoId].msg : '';
          return h('div', { class: 'ui-src-card ui-ytsong' }, thumb,
            h('div', { class: 'ui-ytsong-text' }, h('b', { title: r.title }, r.title), h('small', { class: state === 'done' ? 'ui-req-done' : state === 'failed' || state === 'denied' ? 'ui-warn-text' : '' }, (Req.STATE_LABEL[state] || state) + msg)),
            h('div', { class: 'ui-ytsong-act' }, play, del));
        });
        reqWrap.replaceChildren(
          h('div', { class: 'ui-ytsong-head' }, h('h2', { class: 'ui-wiz-h', style: 'margin:0' }, `내 분석 신청 (${mine.length})`),
            h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => renderMyReqs() }, icon('retry'), '새로 보기')),
          ...rows);
      }
      const reqTimer = setInterval(() => { if (!reqWrap.isConnected) { clearInterval(reqTimer); return; } if (Req.myRequests().length) renderMyReqs(); }, 60000);
      stepOff(() => clearInterval(reqTimer));

      const savedWrap = h('section', { class: 'card ui-wiz-card ui-yt-saved', hidden: true });
      async function renderSavedList() {
        const [list, canCompare] = await Promise.all([YtLib.loadYtLibrary(), YtLib.isAdmin() ? hasLauncher() : false]);
        const hiddenN = YtLib.hiddenSongIds().length;
        const restoreBtn = hiddenN ? h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => { YtLib.restoreHiddenSongs(); toast('숨긴 곡을 다시 보이게 했어요.'); renderSavedList(); } }, `숨긴 곡 ${hiddenN}개 다시 보이기`) : null;
        if (!list.length && !hiddenN) { savedWrap.hidden = true; savedWrap.replaceChildren(); return; }
        savedWrap.hidden = false;
        const rows = list.map((it) => {
          const thumb = h('img', { class: 'ui-yt-thumb', alt: '', loading: 'lazy', src: `https://i.ytimg.com/vi/${it.videoId}/mqdefault.jpg` });
          thumb.addEventListener('error', () => thumb.replaceWith(h('span', { class: 'ui-yt-thumb ui-yt-thumb-ph' }, icon('youtube'))));
          const playBtn = h('button', { type: 'button', class: 'btn btn-primary btn-sm' }, icon('play'), '바로 시작');
          playBtn.addEventListener('click', () => {
            const env = YtLib.unpackYtSongEnv(it);
            Object.assign(W, {
              source: 'youtube', file: null, isVideo: false,
              videoId: it.videoId, ytUrl: `https://www.youtube.com/watch?v=${it.videoId}`, ytState: 'ok',
              title: it.title, bpm: it.bpm, firstBeat: +it.firstBeat || 0, lengthSec: it.lengthSec || 0,
              method: it.method || 'auto', bpmFrom: 'auto',
              analysis: env ? { bpm: it.bpm, firstBeat: +it.firstBeat || 0, lengthSec: it.lengthSec || 0, confidence: 1, env } : null,
              analyzed: !!env,
            });
            show(3);
          });
          const cmpBtn = canCompare ? h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => openCompare({ videoId: it.videoId, title: it.title, onPick: async (r, id) => {
            const saved = await YtLib.saveYtSong({ videoId: it.videoId, title: it.title, bpm: r.bpm, firstBeat: +r.firstBeat || 0, lengthSec: it.lengthSec || r.lengthSec || 0, method: 'auto', env: r.env });
            Analyze.cacheYouTubeAnalysis?.(it.videoId, r);
            if (saved?.ghSync?.error) toast(`${id} 악보로 바꿨지만 깃허브 업로드는 실패했어요: ` + saved.ghSync.error, { kind: 'warn' });
            else toast(`${id} 악보로 바꿨어요.${saved?.ghSync?.ok ? ' 모두에게도 올렸어요.' : ''}`, { kind: 'good' });
            renderSavedList();
          } }) }, 'A·B·C 비교') : null;
          const delLabel = YtLib.isAdmin() ? '삭제' : '숨기기';
          const delBtn = h('button', { type: 'button', class: 'btn btn-ghost btn-sm', 'aria-label': delLabel }, delLabel);
          delBtn.addEventListener('click', async () => {
            const r = await YtLib.deleteYtSong(it.videoId);
            toast(r?.shared ? '모두의 목록에서 지웠어요.' : '이 기기에서만 숨겼어요. 다른 사람 목록에는 남아 있어요. (모두의 목록은 관리자만 지울 수 있어요)', { ms: 4500 });
            renderSavedList();
          });
          // 넓은 화면: [썸네일][제목·정보][버튼] 한 줄 / 휴대폰: 버튼은 아랫줄 (10-ui.css .ui-ytsong)
          return h('div', { class: 'ui-src-card ui-ytsong' },
            thumb,
            h('div', { class: 'ui-ytsong-text' },
              h('b', { title: it.title }, it.title),
              h('small', null, `BPM ${Math.round(it.bpm)}${it.lengthSec ? ' · ' + fmtTime(it.lengthSec) : ''}${it.packedEnv ? ' · 멜로디 저장됨' : ''}`)),
            h('div', { class: 'ui-ytsong-act' }, playBtn, cmpBtn, delBtn));
        });
        savedWrap.replaceChildren(
          h('div', { class: 'ui-ytsong-head' },
            h('h2', { class: 'ui-wiz-h', style: 'margin:0' }, `저장된 유튜브 노래 (${list.length})`),
            h('span', { class: 'ui-hint', style: 'margin:0' }, '재분석 없이 바로 플레이')),
          ...rows, restoreBtn);
      }

      next.addEventListener('click', () => { if (ready()) { if (!W.title.trim()) W.title = W.source === 'file' ? stripExt(W.file?.name) : '유튜브 노래'; show(2); } });
      body.append(reqWrap, savedWrap,
        h('section', { class: 'card ui-wiz-card' }, h('h2', { class: 'ui-wiz-h' }, '어떤 노래로 할까요?'), tiles, panel),
        h('div', { class: 'ui-sticky-cta ui-wiz-nav' }, W.source ? h('button', { type: 'button', class: 'btn btn-ghost btn-lg', onclick: () => { resetAll(); show(1); } }, '처음부터') : h('span'), next));
      renderPanel();
      renderSavedList();
      renderMyReqs();
    }

    // ───────────── ② 빠르기
    function step2() {
      const isFile = W.source === 'file';
      if (!W.method) W.method = 'auto';
      let ytPlayerRef = null;
      let ytPlayerErr = null;
      const bpmBig = h('div', { class: 'ui-bpm-big', 'aria-live': 'polite' });
      const methodBox = h('div', { class: 'ui-method-box' });
      const next = h('button', { type: 'button', class: 'btn btn-primary btn-lg', id: 'wizNext2' }, '다음', icon('next'));
      const setBpm = (v, from, extra = {}) => {
        if (v == null || !validBpm(v)) return;
        // 직접 넣은 빠르기가 분석한 후보와 같으면 분석의 정확한 값과 첫 박을 씀(85 → 85.33)
        const near = (from === 'num' || from === 'tap') && (W.analysis?.beats || []).find((c) => Math.abs(c.bpm - v) <= 1);
        if (near) { v = near.bpm; extra = { firstBeat: near.firstBeat, ...extra }; }
        W.bpm = roundBpm(v); W.bpmFrom = from; Object.assign(W, extra); fb.value = String(+W.firstBeat || 0); renderBig();
      };
      // 분석 결과 쓰기: 빠르기 후보가 둘이면 고를 때까지 비워 둠('다음'이 안 눌림)
      const useAnalysis = (r) => {
        if (r?.choices?.length === 2) { W.bpm = null; W.bpmFrom = ''; renderBig(); }
        else if (validBpm(r?.bpm)) setBpm(r.bpm, 'auto', { firstBeat: +r.firstBeat || 0 });
      };
      const saveAnalysis = (r) => {
        if (!validBpm(r?.bpm) || !W.videoId) return;
        YtLib.saveYtSong({ videoId: W.videoId, title: (W.title || '').trim() || '유튜브 노래', bpm: r.bpm, firstBeat: +r.firstBeat || 0, lengthSec: W.lengthSec || r.lengthSec || 0, method: 'auto', env: r.env || null }).then((saved) => {
          if (saved?.ghSync?.ok) toast('깃허브에도 악보를 업로드했어요!', { kind: 'good' });
          else if (saved?.ghSync?.error) toast('로컬에는 저장됐지만 깃허브 업로드 실패: ' + saved.ghSync.error, { kind: 'warn' });
        });
      };
      let picker = null; stepOff(() => picker?.stop());
      let ytClock = null;
      const media = {
        play: () => { if (isFile) preview.firstChild.play(); else ytPlayerRef?.playVideo(); },
        time: () => {
          if (isFile) { const m = preview.firstChild; return m.paused ? null : m.currentTime; }
          if (!ytPlayerRef) return null;
          ytClock ||= new YouTubeClock(ytPlayerRef); ytClock.sample(); return ytClock.advancing ? ytClock.now() : null;
        },
      };
      const pickPanel = (r) => {
        if (r?.choices?.length !== 2) return null;
        picker?.stop();
        picker = beatPicker({ choices: r.choices, picked: W.bpm ? r.choices.find((c) => Math.abs(c.bpm - W.bpm) < 0.5)?.bpm ?? null : null, media: isFile || ytPlayerRef ? media : null,
          onPick: (c) => {
            W.analysis = { ...r, bpm: c.bpm, firstBeat: c.firstBeat }; setBpm(c.bpm, 'auto', { firstBeat: c.firstBeat });
            if (!isFile) { Analyze.cacheYouTubeAnalysis?.(W.videoId, W.analysis); W.unsaved = W.analysis; } // 저장·업로드는 '다음'을 누를 때 한 번만
          } });
        return picker.el;
      };
      function renderBig() {
        bpmBig.replaceChildren(h('small', null, '빠르기(BPM)'), h('b', null, W.bpm ? String(Math.round(W.bpm)) : '?'), h('span', null, W.bpm ? ({ auto: '자동 분석', tap: '두드리기', num: '숫자 입력', share: '화면 소리 공유' }[W.bpmFrom] || '') : '아직 몰라요'));
        next.disabled = !validBpm(W.bpm);
      }

      // 미리 듣기
      const preview = h('div', { class: 'ui-preview' });
      if (isFile) {
        const m = h(W.isVideo ? 'video' : 'audio', { class: W.isVideo ? 'ui-preview-video' : 'ui-preview-audio', controls: true, preload: 'metadata', playsinline: true, src: W.fileUrl });
        preview.append(m);
        stepOff(() => { try { m.pause(); } catch {} });
      } else {
        const box = h('div', { class: 'ui-yt-box' }, h('div', { id: 'wizYtPlayer' }));
        const hint = h('p', { class: 'ui-hint' });
        preview.append(box, hint);
        let player = null; let dead = false;
        stepOff(() => { dead = true; try { player?.destroy?.(); } catch {} });
        (async () => {
          try {
            player = await withTimeout(YT.createPlayer(box.firstChild, W.videoId, { vars: { controls: 1 } }), 15000);
            if (dead) { try { player.destroy(); } catch {} return; }
            ytPlayerRef = player;
          } catch (e) {
            if (dead) return;
            ytPlayerErr = e;
            box.replaceChildren(h('div', { class: 'ui-yt-off' }, icon('youtube'), h('span', null, isFileProtocol() ? '파일(file://)로 직접 열면 유튜브가 차단돼요.' : e?.code === 153 ? '유튜브 임베드 인증(오류 153)에 실패했어요.' : '미리 듣기를 불러오지 못했어요.')));
            hint.textContent = isFileProtocol() ? 'v5/launcher/게임실행.bat으로 열거나 https 웹 주소로 열어 주세요.' : e?.code === 153 ? '게임실행.bat(localhost)이나 https 웹 주소에서 다시 시도해 주세요.' : (e?.message || '인터넷 연결을 확인해 주세요. 빠르기는 숫자로 적어도 돼요.');
          }
        })();
      }

      const methods = [
        { value: 'auto', label: '자동 분석' },
        { value: 'tap', label: '두드리기' },
        { value: 'num', label: '숫자 입력' },
        { value: 'share', label: '화면 소리 공유' },
      ].filter(Boolean);
      const mseg = seg({ label: '빠르기 재는 방법', value: W.method, options: methods, onChange: (v) => { W.method = v; renderMethod(); }, cls: 'ui-seg-wrap' });

      let methodOff = null;
      function renderMethod() {
        try { methodOff?.(); } catch {} methodOff = null;
        methodBox.replaceChildren();
        if (W.method === 'auto') methodOff = autoPanel();
        else if (W.method === 'tap') methodOff = tapPanel();
        else if (W.method === 'num') methodOff = numPanel();
        else methodOff = sharePanel();
      }
      stepOff(() => { try { methodOff?.(); } catch {} });

      function confText(c) {
        if (c == null) return '';
        if (c >= 0.7) return '거의 확실해요.';
        if (c >= 0.4) return '맞는지 들어 보고 확인해 주세요.';
        return '잘 모르겠어요. 두드리기로 확인해 보세요.';
      }
      function candidates(list, cur) { // list: [{bpm, firstBeat}] 빠르기를 바꾸면 첫 박도 그 빠르기에 맞는 값으로
        const uniq = (list || []).filter((c) => validBpm(c.bpm)).slice(0, 4);
        if (uniq.length < 2) return null;
        return h('div', { class: 'ui-cands' }, h('small', null, '다른 후보'), uniq.map((b) => h('button', { type: 'button', class: 'ui-chip ui-chip-btn' + (Math.abs(cur - b.bpm) < 0.5 ? ' on' : ''), onclick: (e) => { setBpm(b.bpm, W.bpmFrom || 'auto', { firstBeat: b.firstBeat }); e.currentTarget.parentElement.querySelectorAll('.ui-chip-btn').forEach((c) => c.classList.toggle('on', c === e.currentTarget)); } }, String(Math.round(b.bpm)))));
      }

      function autoPanel() {
        if (!isFile) return ytAutoPanel();
        const bar = h('div', { class: 'ui-progress' }, h('i'));
        const msg = h('p', { class: 'ui-method-msg', 'aria-live': 'polite' });
        const box = h('div', { class: 'ui-method-panel' });
        let ctl = null;
        const run = async (opt = {}) => {
          const shareOnly = opt.shareOnly === true; // 새 클릭으로 화면 공유만 다시
          ctl = new AbortController();
          box.replaceChildren(h('p', { class: 'ui-method-msg' }, '노래를 듣고 박자를 찾는 중이에요…'), bar,
            h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => ctl?.abort() }, '멈추기'));
          bar.firstChild.style.width = '3%';
          try {
            if (typeof Analyze.analyzeFile !== 'function') throw new Error('no analyze');
            const r = await Analyze.analyzeFile(W.file, { signal: ctl.signal, onProgress: (p) => { bar.firstChild.style.width = Math.max(3, Math.min(100, (+p || 0) * 100)) + '%'; } });
            if (ctl.signal.aborted) throw Object.assign(new Error('abort'), { name: 'AbortError' });
            W.analysis = r; W.analyzed = true;
            if (r?.lengthSec > 0) W.lengthSec = r.lengthSec;
            useAnalysis(r);
            done();
          } catch (e) {
            const aborted = e?.name === 'AbortError' || ctl?.signal.aborted;
            if (!aborted) console.warn('[ui] analyzeFile', e);
            box.replaceChildren(h('p', { class: 'ui-method-msg' }, aborted ? '분석을 멈췄어요.' : '박자를 찾지 못했어요. 두드리기나 숫자 입력을 써 주세요.'),
              h('div', { class: 'ui-btn-row' }, h('button', { type: 'button', class: 'btn btn-sm', onclick: run }, icon('retry'), '다시 분석'),
                h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { W.method = 'tap'; mseg.set('tap'); renderMethod(); } }, icon('hand'), '두드리기')));
          } finally { ctl = null; }
        };
        function done() {
          const r = W.analysis || {};
          const ok = validBpm(r.bpm);
          box.replaceChildren(
            r.choices?.length === 2 ? '' : h('p', { class: 'ui-method-msg' }, ok ? `빠르기 ${Math.round(r.bpm)}을 찾았어요. ${confText(r.confidence)}` : '박자를 찾지 못했어요. 두드리기나 숫자 입력을 써 주세요.'),
            pickPanel(r) || (ok && (r.confidence ?? 0) < 0.75 && candidates(r.beats, W.bpm)) || '',
            h('div', { class: 'ui-btn-row' }, h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => run() }, icon('retry'), '다시 분석')));
        }
        methodBox.append(box, msg);
        if (W.analyzed) done(); else run();
        return () => { try { ctl?.abort(); } catch {} };
      }

      // 유튜브: 로컬 실행기(/__yt_audio)가 있으면 직접 다운로드 분석, 없으면 2배속 화면 소리 공유
      function ytAutoPanel() {
        const box = h('div', { class: 'ui-method-panel' });
        const isLocal = /^(localhost|127\.0\.0\.1)$/i.test(location.hostname);
        let hasBridge = isLocal;
        if (!isLocal && /^https?:$/.test(location.protocol)) {
          const ac = new AbortController();
          setTimeout(() => ac.abort(), 500);
          fetch('http://localhost:8765/__kbrg_alive', { signal: ac.signal }).then((r) => r.text()).then((t) => {
            if (t === 'kbrg5') { hasBridge = true; if (!W.analyzed && box.isConnected) intro(); }
          }).catch(() => {});
        }
        if (!canShareScreenAudio() && !isLocal) {
          box.append(
            h('p', { class: 'ui-method-msg' }, '이 브라우저에서는 화면 소리 공유를 지원하지 않아요.'),
            h('p', { class: 'ui-hint' }, '컴퓨터 크롬·엣지에서 할 수 있어요. 여기서는 두드리기나 숫자 입력을 써 주세요.'),
            h('div', { class: 'ui-btn-row' },
              h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { W.method = 'tap'; mseg.set('tap'); renderMethod(); } }, icon('hand'), '두드리기'),
              h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { W.method = 'num'; mseg.set('num'); renderMethod(); } }, '숫자 입력')));
          methodBox.append(box);
          return () => {};
        }
        const bar = h('div', { class: 'ui-progress' }, h('i'));
        let ctl = null;
        const mode = getSettings()?.analysisMode || 'browser';
        const intro = () => box.replaceChildren(
          h('p', { class: 'ui-method-msg' }, hasBridge ? (mode === 'ai' ? 'AI(방법 C)로 목소리와 드럼을 나누고 박자를 찾아 가장 정확하게 분석해요.' : mode === 'python' ? 'Python HPSS(방법 B)로 보컬·멜로디를 분리해 정밀 분석해요.' : '브라우저 내장 분석(방법 A)으로 멜로디와 박자를 바로 분석해요.') : '노래를 2배속으로 한 번 들으면서 빠르기와 멜로디를 찾아요.'),
          h('p', { class: 'ui-hint' }, hasBridge ? (mode === 'ai' ? '보통 15~30초 걸려요. (설정에서 A/B/C 방식을 바꿀 수 있어요)' : mode === 'python' ? '보통 10초, 진짜 분리(Demucs)를 설치했으면 1~3분 걸려요. (설정에서 A/B/C 방식을 바꿀 수 있어요)' : '보통 3~5초 정도 걸려요. (설정에서 A/B/C 방식을 바꿀 수 있어요)') : '누르면 공유 창이 떠요. "이 탭"을 고르고 "탭 오디오 공유"를 켠 뒤 공유를 눌러 주세요.'),
          h('button', { type: 'button', class: 'btn btn-primary', id: 'wizScan', onclick: () => run() }, icon('music'), '자동 분석 시작'),
          hasBridge && YtLib.isAdmin() ? h('button', { type: 'button', class: 'btn btn-sm', id: 'wizCompare', onclick: () => { try { ytPlayerRef?.pauseVideo?.(); } catch {} openCompare({ videoId: W.videoId, title: W.title || '유튜브 노래', onPick: (r) => {
            r.choices = null; // 귀로 듣고 골랐으니 빠르기를 다시 묻지 않음
            W.analysis = r; W.analyzed = true; if (r.lengthSec > 0 && !W.lengthSec) W.lengthSec = r.lengthSec;
            Analyze.cacheYouTubeAnalysis?.(W.videoId, r); useAnalysis(r); saveAnalysis(r); done();
          } }); } }, 'A·B·C 비교해서 고르기') : '',
          savedSlot);
        // 이미 분석해 둔 곡이면 저장된 분석을 그대로 써서 매번 같은 건반이 나오게 함
        const savedSlot = h('div');
        if (W.videoId) YtLib.loadYtLibrary().then((list) => {
          const it = (list || []).find((x) => x.videoId === W.videoId && x.packedEnv);
          if (!it || !savedSlot.isConnected || W.analyzed) return;
          const env = YtLib.unpackYtSongEnv(it);
          if (!env) return;
          savedSlot.replaceChildren(
            h('p', { class: 'ui-hint', style: 'margin-top:10px' }, `이 곡은 이미 분석해 둔 기록이 있어요 (빠르기 ${Math.round(it.bpm)}). 저장된 분석을 쓰면 언제나 같은 건반이 나와요.`),
            h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => {
              const r = { bpm: it.bpm, firstBeat: it.firstBeat, lengthSec: it.lengthSec, env, confidence: 1 };
              W.analysis = r; W.analyzed = true;
              if (it.lengthSec > 0 && !W.lengthSec) W.lengthSec = it.lengthSec;
              Analyze.cacheYouTubeAnalysis?.(W.videoId, r);
              setBpm(it.bpm, 'auto', { firstBeat: +it.firstBeat || 0 });
              done();
            } }, '저장된 분석 쓰기'));
        }).catch(() => {});
        const run = async (opt = {}) => {
          const shareOnly = opt.shareOnly === true; // 새 클릭으로 화면 공유만 다시
          ctl = new AbortController();
          const msg = h('p', { class: 'ui-method-msg', 'aria-live': 'polite' }, hasBridge ? '유튜브 음원을 불러오는 중이에요…' : '공유 창에서 "이 탭"과 "탭 오디오 공유"를 골라 주세요.');
          box.replaceChildren(msg, bar, h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => ctl?.abort() }, '멈추기'));
          bar.firstChild.style.width = '8%';
          try {
            let r = null;
            if (!shareOnly && hasBridge && mode !== 'browser') {
              try {
                r = await Analyze.analyzeYouTubeByMode(W.videoId, mode, { signal: ctl.signal, onFallback: () => toast('이 PC에는 C(AI)가 없어서 B로 분석해요.', { kind: 'warn' }), onStage: (st) => {
                  if (st === 'downloading') { msg.textContent = mode === 'ai' ? 'AI가 목소리와 드럼을 나누는 중… (15~30초)' : 'Python HPSS로 멜로디 분리·분석 중… (약 10초)'; bar.firstChild.style.width = '40%'; }
                  else if (st === 'analyzing') { msg.textContent = '멜로디 라인과 건반을 구성하는 중…'; bar.firstChild.style.width = '85%'; }
                } });
              } catch (e) {
                if (e?.code !== 'no-local-yt') throw e;
              }
            }
            if (!r && !shareOnly && hasBridge && typeof Analyze.analyzeYouTubeServer === 'function') {
              try {
                r = await Analyze.analyzeYouTubeServer(W.videoId, { signal: ctl.signal, onStage: (st) => {
                  if (st === 'downloading') { msg.textContent = '유튜브 음원을 내려받는 중…'; bar.firstChild.style.width = '30%'; }
                  else if (st === 'analyzing') { msg.textContent = '음성을 분석해 멜로디와 박자를 짜는 중…'; bar.firstChild.style.width = '80%'; }
                } });
              } catch (e) {
                if (e?.code !== 'no-local-yt') throw e;
              }
            }
            if (!r) {
              if (ytPlayerErr) {
                box.replaceChildren(
                  h('p', { class: 'ui-method-msg' }, ytPlayerErr?.message || '유튜브 플레이어를 불러오지 못해 자동 분석을 할 수 없어요.'),
                  h('div', { class: 'ui-btn-row' },
                    h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { W.method = 'tap'; mseg.set('tap'); renderMethod(); } }, icon('hand'), '두드리기'),
                    h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { W.method = 'num'; mseg.set('num'); renderMethod(); } }, '숫자 입력')));
                return;
              }
              if (!ytPlayerRef) { box.replaceChildren(h('p', { class: 'ui-method-msg' }, '유튜브 영상이 아직 준비 중이에요. 영상이 나온 뒤에 다시 눌러 주세요.'), h('button', { type: 'button', class: 'btn btn-sm', onclick: () => run() }, icon('retry'), '다시')); return; }
              if (isLocal && !shareOnly) {
                // 내려받기 분석을 기다리는 사이 클릭 효력이 사라져 공유 창이 안 뜨므로, 새로 눌러서 공유하게 함
                box.replaceChildren(h('p', { class: 'ui-method-msg' }, '음원을 내려받지 못했어요. 대신 화면 소리 공유로 분석할 수 있어요.'),
                  h('p', { class: 'ui-hint' }, '누르면 공유 창이 떠요. "이 탭"을 고르고 "탭 오디오 공유"를 켠 뒤 공유를 눌러 주세요.'),
                  h('button', { type: 'button', class: 'btn btn-primary', onclick: () => run({ shareOnly: true }) }, icon('music'), '화면 소리 공유로 분석'));
                return;
              }
              msg.textContent = '공유 창에서 "이 탭"과 "탭 오디오 공유"를 골라 주세요.';
              bar.firstChild.style.width = '2%';
              r = await Analyze.scanYouTubeAudio({ player: ytPlayerRef, lengthSec: W.lengthSec, rate: 2, signal: ctl.signal, simpleShare: opt.simpleShare === true, onStage: (st, info) => {
                if (st === 'starting') { msg.textContent = '유튜브 영상을 재생하는 중…'; }
                else if (st === 'listening') { bar.firstChild.style.width = Math.max(2, Math.round((info.progress || 0) * 100)) + '%'; msg.textContent = `${info.rate || 2}배속으로 듣는 중… ${fmtTime(info.mediaTime || 0)} / ${fmtTime(info.duration || W.lengthSec || 0)}`; }
                else if (st === 'analyzing') { msg.textContent = '멜로디와 박자를 정리하는 중…'; bar.firstChild.style.width = '100%'; }
              } });
            }
            W.analysis = r; W.analyzed = true;
            if (r?.lengthSec > 0 && !W.lengthSec) W.lengthSec = r.lengthSec;
            Analyze.cacheYouTubeAnalysis?.(W.videoId, r);
            useAnalysis(r);
            if (r.choices?.length !== 2) saveAnalysis(r);
            done();
          } catch (e) {
            const aborted = e?.code === 'aborted' || ctl?.signal.aborted;
            if (!aborted) console.warn('[ui] scanYouTubeAudio', e);
            box.replaceChildren(h('p', { class: 'ui-method-msg' }, aborted ? '분석을 멈췄어요.' : (e?.message || '분석하지 못했어요.')),
              h('div', { class: 'ui-btn-row' },
                e?.code === 'blocked' && !isLocal
                  ? h('a', { class: 'btn btn-sm', href: 'https://github.com/heeilnam-netizen/rhythm-game/raw/main/rhythm-game-pc.zip', target: '_blank', rel: 'noopener' }, 'PC 실행 파일 받기(공유 없이 분석)')
                  : '',
                e?.code === 'blocked' && !opt.simpleShare
                  ? h('button', { type: 'button', class: 'btn btn-sm btn-primary', onclick: () => run({ shareOnly: true, simpleShare: true }) }, icon('retry'), '다시 공유하기')
                  : h('button', { type: 'button', class: 'btn btn-sm', onclick: () => run() }, icon('retry'), '다시 분석'),
                h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { W.method = 'tap'; mseg.set('tap'); renderMethod(); } }, icon('hand'), '두드리기'),
                h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { W.method = 'num'; mseg.set('num'); renderMethod(); } }, '숫자 입력')));
          } finally { ctl = null; }
        };
        function done() {
          const r = W.analysis || {}; const ok = validBpm(r.bpm);
          box.replaceChildren(
            r.choices?.length === 2 ? '' : h('p', { class: 'ui-method-msg' }, ok ? `빠르기 ${Math.round(r.bpm)}을 찾았어요. 노트는 노래 멜로디에 맞춰 만들어요. ${confText(r.confidence)}` : '박자를 찾지 못했어요. 두드리기나 숫자 입력을 써 주세요.'),
            pickPanel(r) || (ok && (r.confidence ?? 0) < 0.75 && candidates(r.beats, W.bpm)) || '',
            h('div', { class: 'ui-btn-row' }, h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => run() }, icon('retry'), '다시 분석')));
        }
        methodBox.append(box);
        if (W.analyzed && W.analysis?.env) done(); else intro();
        return () => { try { ctl?.abort(); } catch {} };
      }

      function tapPanel() {
        const TT = Analyze.TapTempo;
        const tt = typeof TT === 'function' ? new TT() : null;
        let times = []; let count = 0;
        const label = h('span', { class: 'ui-tap-main' }, '여기를 두드려요');
        const subl = h('span', { class: 'ui-tap-sub' }, '노래 박자에 맞춰 4번 이상');
        const pad = h('button', { type: 'button', class: 'ui-tap-pad', id: 'wizTap', 'aria-label': '박자에 맞춰 두드리기' }, icon('hand', 'ui-tap-ico'), label, subl);
        const tap = () => {
          const t = performance.now();
          if (times.length && t - times[times.length - 1] > 2500) { times = []; count = 0; try { tt?.reset(); } catch {} }
          times.push(t); if (times.length > 12) times.shift(); count++;
          let r = null; try { r = tt?.tap(t) || null; } catch {}
          let bpm = r?.bpm;
          if (!validBpm(bpm) && times.length >= 2) { // 엔진 값이 없으면 간이 계산
            const iv = times.slice(1).map((x, i) => x - times[i]).sort((a, b) => a - b);
            bpm = 60000 / iv[Math.floor(iv.length / 2)];
          }
          pad.classList.remove('hit'); void pad.offsetWidth; pad.classList.add('hit');
          label.textContent = count + '번';
          if (validBpm(bpm) && count >= 2) { subl.textContent = '빠르기 ' + Math.round(bpm) + (count < 4 ? ' · 조금 더!' : ''); if (count >= 3) setBpm(bpm, 'tap'); }
          else subl.textContent = '계속 두드려요';
        };
        pad.addEventListener('pointerdown', (e) => { if (e.button > 0) return; e.preventDefault(); tap(); });
        pad.addEventListener('click', (e) => { if (e.detail === 0) tap(); }); // 키보드(Enter/Space)
        const reset = h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => { times = []; count = 0; try { tt?.reset(); } catch {} label.textContent = '여기를 두드려요'; subl.textContent = '노래 박자에 맞춰 4번 이상'; } }, icon('retry'), '다시');
        methodBox.append(h('div', { class: 'ui-method-panel' }, h('p', { class: 'ui-method-msg' }, '위에서 노래를 틀고, 박자에 맞춰 두드려요.'), pad, reset));
        return () => {};
      }

      function numPanel() {
        const inp = h('input', { class: 'ui-input ui-input-num ui-input-lg', id: 'wizBpm', type: 'number', inputmode: 'decimal', min: String(BPM_MIN), max: String(BPM_MAX), step: '1', value: W.bpm ? String(Math.round(W.bpm)) : '', placeholder: '120', 'aria-describedby': 'wizBpmErr' });
        const err = h('p', { class: 'ui-err', id: 'wizBpmErr', role: 'alert' });
        const apply = () => {
          const v = +inp.value;
          if (!inp.value) { err.textContent = ''; return; }
          if (validBpm(v)) { err.textContent = ''; inp.classList.remove('is-err'); setBpm(v, 'num'); }
          else { err.textContent = `${BPM_MIN}에서 ${BPM_MAX} 사이 숫자를 적어 주세요.`; inp.classList.add('is-err'); }
        };
        const bump = (d) => { inp.value = String(Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round((+inp.value || W.bpm || 120) + d)))); apply(); };
        inp.addEventListener('input', apply);
        methodBox.append(h('div', { class: 'ui-method-panel' },
          h('label', { class: 'ui-method-msg', for: 'wizBpm' }, '빠르기(BPM)를 알면 적어 주세요.'),
          h('div', { class: 'ui-num-row' },
            h('button', { type: 'button', class: 'btn btn-ghost btn-icon', 'aria-label': '1 줄이기', onclick: () => bump(-1) }, icon('minus')),
            inp,
            h('button', { type: 'button', class: 'btn btn-ghost btn-icon', 'aria-label': '1 늘리기', onclick: () => bump(1) }, icon('plus'))),
          err));
        return () => {};
      }

      function sharePanel() {
        const panel = h('div', { class: 'ui-method-panel' });
        methodBox.append(panel);
        if (!canShareScreenAudio()) {
          panel.append(h('p', { class: 'ui-method-msg' }, '이 기기에서는 안 돼요.'), h('p', { class: 'ui-hint' }, '컴퓨터의 크롬·엣지에서 할 수 있어요. 여기서는 두드리기를 써 주세요.'));
          return () => {};
        }
        let ctl = null; let timer = 0;
        const start = h('button', { type: 'button', class: 'btn btn-primary', id: 'wizShare' }, icon('monitor'), '측정 시작');
        const bar = h('div', { class: 'ui-progress' }, h('i'));
        const msg = h('p', { class: 'ui-method-msg', 'aria-live': 'polite' });
        const intro = () => panel.replaceChildren(
          h('ol', { class: 'ui-howto' },
            h('li', null, '위에서 노래를 틀어요.'),
            h('li', null, '‘측정 시작’을 누르고 이 화면을 골라요.'),
            h('li', null, '‘오디오 공유’를 꼭 켜요.')),
          start, msg);
        const SEC = 20;
        start.addEventListener('click', async () => {
          ctl = new AbortController(); start.disabled = true;
          panel.replaceChildren(h('p', { class: 'ui-method-msg' }, '공유 창에서 이 화면과 ‘오디오 공유’를 골라 주세요.'), bar,
            h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => ctl?.abort() }, '멈추기'));
          let t0 = 0;
          const onStage = (st) => {
            const s = typeof st === 'string' ? st : (st?.stage || st?.name || '');
            const p = panel.querySelector('.ui-method-msg');
            if (/listen|record|capture|measur/i.test(s)) {
              if (p) p.textContent = '소리를 듣는 중이에요…';
              if (!t0) { t0 = performance.now(); timer = setInterval(() => { bar.firstChild.style.width = Math.min(100, (performance.now() - t0) / (SEC * 10)) + '%'; }, 200); }
            } else if (/analy/i.test(s)) { if (p) p.textContent = '박자를 찾는 중이에요…'; }
          };
          try {
            if (typeof Analyze.measureTabAudio !== 'function') throw new Error('no api');
            const r = await Analyze.measureTabAudio({ onStage, signal: ctl.signal, seconds: SEC });
            clearInterval(timer);
            if (validBpm(r?.bpm)) {
              W.analysis = { ...(W.analysis || {}), beats: r.firstBeat != null ? r.beats : null, choices: null };
              if (r.choices?.length === 2 && r.firstBeat != null) {
                W.bpm = null; W.bpmFrom = ''; renderBig(); picker?.stop();
                picker = beatPicker({ choices: r.choices, media: ytPlayerRef || isFile ? media : null, onPick: (c) => setBpm(c.bpm, 'share', { firstBeat: c.firstBeat }) });
                panel.replaceChildren(picker.el, h('div', { class: 'ui-btn-row' }, start)); return;
              }
              setBpm(r.bpm, 'share', r.firstBeat != null ? { firstBeat: +r.firstBeat || 0 } : {});
              panel.replaceChildren(h('p', { class: 'ui-method-msg' }, `빠르기 ${Math.round(r.bpm)}을 찾았어요. ${confText(r.confidence)}`), candidates(r.beats, W.bpm) || '', h('div', { class: 'ui-btn-row' }, start));
            } else { panel.replaceChildren(h('p', { class: 'ui-method-msg' }, '박자를 찾지 못했어요. 노래가 나오는지 확인해 주세요.'), h('div', { class: 'ui-btn-row' }, start)); }
          } catch (e) {
            clearInterval(timer);
            const n = e?.code || e?.name || '';
            if (n !== 'aborted' && n !== 'AbortError') console.warn('[ui] measureTabAudio', e);
            const text = /Abort/i.test(n) || ctl?.signal.aborted ? '측정을 멈췄어요.'
              : e?.message ? e.message
              : /NotAllowed|denied|cancel/i.test(n) ? '공유를 취소했어요. 다시 해 보세요.'
              : /audio|track/i.test(n) ? '소리가 안 들어왔어요. ‘오디오 공유’를 켜 주세요.'
              : '측정하지 못했어요. 두드리기를 써 주세요.';
            panel.replaceChildren(h('p', { class: 'ui-method-msg' }, text), h('div', { class: 'ui-btn-row' }, start));
          } finally { start.disabled = false; ctl = null; }
        });
        intro();
        return () => { clearInterval(timer); try { ctl?.abort(); } catch {} };
      }

      const fb = h('input', { class: 'ui-input ui-input-num', id: 'wizFirst', type: 'number', inputmode: 'decimal', step: '0.01', min: '0', max: '60', value: String(+W.firstBeat || 0) });
      fb.addEventListener('input', () => { const v = +fb.value; if (Number.isFinite(v) && v >= 0 && v <= 60) W.firstBeat = v; });

      next.addEventListener('click', () => { if (!validBpm(W.bpm)) return; if (W.unsaved) { const r = W.unsaved; W.unsaved = null; saveAnalysis(r); } show(3); });
      body.append(
        h('section', { class: 'card ui-wiz-card' },
          h('div', { class: 'ui-bpm-head' }, h('h2', { class: 'ui-wiz-h' }, '얼마나 빠른 노래예요?'), bpmBig),
          preview, mseg, methodBox,
          h('details', { class: 'ui-adv' }, h('summary', null, '고급: 첫 박자 위치'),
            h('div', { class: 'ui-field' }, h('label', { class: 'ui-label-sm', for: 'wizFirst' }, '첫 박자가 나오는 시간(초)'), fb,
              h('p', { class: 'ui-hint' }, '노트가 박자보다 늦거나 빠르면 고쳐요.')))),
        h('div', { class: 'ui-sticky-cta ui-wiz-nav' }, h('button', { type: 'button', class: 'btn btn-ghost btn-lg', onclick: () => show(1) }, icon('back'), '이전'), next));
      renderBig(); renderMethod();
    }

    // ───────────── ③ 확인·시작
    function step3() {
      const s = getSettings();
      void s;
      const opts = playOptions({});
      const start = h('button', { type: 'button', class: 'btn btn-primary btn-lg', id: 'wizStart' }, icon('play'), '시작!');
      const practiceBtn = h('button', { type: 'button', class: 'btn btn-ghost btn-lg', id: 'wizPractice' }, '연습');
      const begin = (practice) => {
        const difficulty = opts.getDifficulty() || pref('difficulty', 'normal');
        const title = (W.title || '').trim() || (W.source === 'file' ? stripExt(W.file?.name) : '유튜브 노래');
        const song = W.source === 'file'
          ? { type: 'file', file: W.file, isVideo: W.isVideo, title, bpm: W.bpm, firstBeat: +W.firstBeat || 0, lengthSec: W.lengthSec || 0, key: `file:${W.file.name}:${W.file.size}` }
          : { type: 'youtube', videoId: W.videoId, title, bpm: W.bpm, firstBeat: +W.firstBeat || 0, lengthSec: W.lengthSec, env: W.analysis?.env || null };
        if (song.type === 'youtube' && song.videoId && validBpm(song.bpm)) {
          YtLib.saveYtSong({ videoId: song.videoId, title: song.title, bpm: song.bpm, firstBeat: song.firstBeat, lengthSec: song.lengthSec, method: W.method || 'auto', env: song.env });
        }
        if (song.type === 'file' && !song.file) { toast('파일을 다시 골라 주세요.', { kind: 'warn' }); show(1); return; }
        go('play', { song, difficulty, from: 'mysong', practice });
      };
      start.addEventListener('click', () => begin(null));
      practiceBtn.addEventListener('click', () => practiceDialog({ title: (W.title || '').trim() || '내 노래', lengthSec: W.lengthSec || 0, onStart: begin }));
      body.append(
        h('section', { class: 'card ui-wiz-card ui-sum' },
          h('div', { class: 'ui-sum-art' }, icon(W.source === 'file' ? (W.isVideo ? 'monitor' : 'music') : 'youtube')),
          h('div', { class: 'ui-sum-text' },
            h('h2', { class: 'ui-sum-title' }, W.title || '내 노래'),
            h('p', { class: 'ui-sum-meta' },
              h('span', { class: 'ui-chip' }, W.source === 'file' ? '내 파일' : '유튜브'),
              h('span', { class: 'ui-chip' }, '빠르기 ' + Math.round(W.bpm)),
              W.lengthSec ? h('span', { class: 'ui-chip' }, icon('clock'), fmtTime(W.lengthSec)) : null),
            W.source === 'youtube' ? h('p', { class: 'ui-hint' }, '광고가 나오면 끝날 때까지 기다려 주세요.') : null)),
        opts,
        h('div', { class: 'ui-sticky-cta ui-wiz-nav' }, h('button', { type: 'button', class: 'btn btn-ghost btn-lg', onclick: () => show(2) }, icon('back'), '이전'), practiceBtn, start));
    }

    // 상태가 덜 갖춰졌으면 알맞은 단계로
    let st = W.step || 1;
    if (st >= 2 && !((W.source === 'file' && W.file) || (W.source === 'youtube' && W.videoId && W.lengthSec))) st = 1;
    if (st === 3 && !validBpm(W.bpm)) st = 2;
    show(st);
    return () => { stepDisposers.forEach((f) => { try { f(); } catch {} }); disposers.forEach((f) => { try { f(); } catch {} }); };
  },
};
