// [소유: 온라인 팀] 온라인 화면: online(입장) · lobby(대기실) · battle(대결) · battle-result(결과)
import { registerScreen, go, toast, modal, confirmDialog, current } from '../core/router.js';
import { chartStyle } from '../engine/chartconfig.js';
import { h } from '../core/dom.js';
import { Profiles, DEFAULT_SETTINGS } from '../data/profiles.js';
import { grantRewards } from '../data/rewards.js';
import { createAvatar } from '../char/avatar.js';
import { renderRewardSummary } from '../char/components.js';
import { CHARACTERS } from '../char/catalog.js';
import { ORIGINAL_SONGS } from '../engine/songs.js';
import { startGame } from '../engine/game.js';
import { parseYouTubeId, getVideoInfo } from '../engine/youtube.js';
import { TapTempo, cachedYouTubeAnalysis, cacheYouTubeAnalysis, packEnv, unpackEnv, analyzeYouTubeByMode, analyzeYouTubeServer } from '../engine/analyze.js';
import { getSettings } from '../ui/common.js';
import { beatPicker } from '../ui/beatpick.js';
import { qrSvg } from './qr.js';
import { newRoomCode, parseRoomCode, formatCode, roomLink, isLocalPage, PUBLIC_URL } from './code.js';
import { loadAdvanced, saveAdvanced } from './net.js';
import * as N from './session.js';
import * as YtLib from '../engine/ytlibrary.js';
const { S } = N;

const DIFF = { easy: '쉬움', normal: '보통', hard: '어려움' };
const EMOTES = ['👍', '😆', '😭', '🔥', '😮', '👏'];
const QUICK = ['안녕!', '준비됐어?', '한 판 더!', '잘했어!'];
const MOOD_FACE = { hype: '신남', happy: '기쁨', basic: '보통', worry: '걱정', cry: '울상' };

// ---------- 공통 도우미 ----------
let internalNav = false, navTarget = null;
// 화면 이동은 한 번에 하나만(라우터는 겹친 요청을 버린다). 같은 곳으로 가는 중복 요청은 무시.
export async function nav(name, params = {}) {
  if (navTarget === name) return;
  navTarget = name; internalNav = true;
  try { await go(name, params, { replace: true }); } finally { internalNav = false; navTarget = null; }
}
function myIdentity() {
  const p = Profiles.current?.();
  if (p) return { name: p.name, character: p.character, equip: p.equip || {}, adjust: p.adjust || {} };
  return N.savedSession()?.me || null;
}
function avatarIn(el, player, view) {
  try { return createAvatar(el, { character: player.character, equip: player.equip || {}, adjust: player.adjust || {}, view }); }
  catch (e) { console.error(e); return { setMood() {}, pulse() {}, update() {}, destroy() {} }; }
}
const fmtTime = (hostAt) => { const d = new Date(hostAt - S.offset); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
const fmtScore = (n) => Math.round(n || 0).toLocaleString('ko-KR');
function songTitle(song) {
  if (!song) return '';
  if (song.type === 'original') return (ORIGINAL_SONGS.find((s) => s.id === song.id)?.title) || song.title || song.id;
  return song.title || '유튜브 곡';
}
async function copyText(text, btn) {
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch {
    try { const t = h('textarea', { style: { position: 'fixed', opacity: '0' } }, text); document.body.append(t); t.select(); ok = document.execCommand('copy'); t.remove(); } catch {}
  }
  if (btn) { const old = btn.textContent; btn.textContent = ok ? '복사했어요!' : '복사가 안 돼요'; setTimeout(() => { btn.textContent = old; }, 1600); }
  return ok;
}
function showQR(code) {
  const link = roomLink(code);
  const box = h('div', { class: 'on-qr' });
  try { box.append(qrSvg(link, 220)); } catch { box.append(h('p', null, '링크가 너무 길어 QR을 만들 수 없어요.')); }
  modal({ title: '휴대폰 카메라로 찍어요', body: h('div', { class: 'on-qr-wrap' }, box, h('p', { class: 'on-code-big' }, formatCode(code)), h('p', { class: 'on-dim on-link' }, link), isLocalPage() && !PUBLIC_URL ? h('p', { class: 'on-dim' }, '지금은 이 PC에서 연 게임이라 다른 기기가 이 링크로 들어올 수 없어요. 게임을 웹 주소로 열어 주세요.') : null), actions: [{ label: '닫기', kind: 'primary' }] });
}
function shareLink(code, btn) {
  const link = roomLink(code);
  if (navigator.share && matchMedia('(pointer:coarse)').matches) { navigator.share({ title: '건반 리듬게임 대결', text: '방 코드 ' + formatCode(code), url: link }).catch(() => {}); return; }
  copyText(link, btn);
}

// ---------- 채팅 ----------
function chatBox({ quick = true, compact = false } = {}) {
  const list = h('ol', { class: 'on-chat-list', 'aria-live': 'polite' });
  const input = h('input', { class: 'on-input on-chat-input', maxlength: String(N.CHAT_MAX), placeholder: '메시지 (200자까지)', enterkeyhint: 'send', autocomplete: 'off', 'aria-label': '채팅 메시지' });
  const err = h('p', { class: 'on-err on-chat-err', role: 'alert' });
  const sendBtn = h('button', { class: 'btn btn-primary btn-sm on-chat-send', type: 'submit' }, '보내기');
  const send = (text, emote) => {
    const r = N.sendChat(text, emote);
    if (r.ok) { err.textContent = ''; if (!emote && text === input.value) input.value = ''; }
    else err.textContent = r.why === 'fast' ? '조금 천천히 보내 주세요.' : r.why === 'offline' ? '연결되면 보낼 수 있어요.' : '';
  };
  const form = h('form', { class: 'on-chat-form', onsubmit: (e) => { e.preventDefault(); send(input.value); } }, input, sendBtn);
  const item = (m) => {
    const mine = m.from === S.mySlot;
    const li = h('li', { class: 'on-msg ' + (m.from === 'sys' ? 'on-msg-sys' : mine ? 'on-msg-me' : 'on-msg-other') + (m.emote ? ' on-msg-emote' : '') },
      m.from === 'sys' ? null : h('span', { class: 'on-msg-name' }, m.name),
      h('span', { class: 'on-msg-text' }, m.text),
      h('time', { class: 'on-msg-time' }, fmtTime(m.at)));
    return li;
  };
  const renderAll = () => { list.replaceChildren(...S.chat.map(item)); list.scrollTop = list.scrollHeight; };
  renderAll();
  const offs = [S.on('chat', (m) => { list.append(item(m)); while (list.children.length > N.CHAT_KEEP) list.firstChild.remove(); list.scrollTop = list.scrollHeight; }), S.on('chatAll', renderAll)];
  const el = h('section', { class: 'on-chat card' + (compact ? ' on-chat-compact' : ''), 'aria-label': '채팅' },
    h('h3', { class: 'on-h3' }, '채팅 ', h('span', { class: 'on-dim on-small' }, '· 기기끼리만 오가고 저장되지 않아요')),
    list,
    quick ? h('div', { class: 'on-quick' }, QUICK.map((q) => h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => send(q) }, q)), EMOTES.slice(0, 3).map((e) => h('button', { class: 'btn btn-ghost btn-sm on-emo', type: 'button', 'aria-label': '이모트 ' + e, onclick: () => send(e, true) }, e))) : null,
    form, err);
  return { el, destroy: () => offs.forEach((f) => f()) };
}

// ---------- 연결 문제 안내 ----------
let failShown = false;
function onNetError(e) {
  if (!e) return;
  if (e.code === 'peer-connect-failed' && !failShown) {
    failShown = true;
    modal({ title: '친구 기기와 연결이 안 돼요', body: h('div', null,
      h('p', null, '인터넷 공유기나 통신사 설정 때문에 기기끼리 바로 연결하지 못했어요.'),
      h('ul', { class: 'on-tips' }, h('li', null, '두 기기 모두 와이파이에 연결해 보세요.'), h('li', null, '휴대폰 데이터를 쓰고 있다면 와이파이로 바꿔 보세요.'), h('li', null, '그래도 안 되면 어른이 "온라인" 화면의 "연결 고급 설정"에서 TURN 서버를 넣을 수 있어요.')),
      e.turnConfigured ? h('p', { class: 'on-dim' }, '지금 넣어 둔 TURN 서버로도 연결하지 못했어요. 서버 정보를 확인해 주세요.') : null),
    actions: [{ label: '알겠어요', kind: 'primary' }], onClose: () => { failShown = false; } });
  } else if (e.code === 'relay-failed') {
    toast('인터넷 연결을 확인해 주세요.', { kind: 'warn' });
  }
}
S.on('neterror', onNetError);

// ---------- 고급 설정 (TURN / relay) ----------
export function renderOnlineAdvanced(el) {
  const adv = loadAdvanced();
  const turnUrl = h('input', { class: 'on-input', placeholder: 'turn:turn.example.com:3478', value: adv.turn?.urls || '', 'aria-label': 'TURN 서버 주소' });
  const turnUser = h('input', { class: 'on-input', placeholder: '사용자 이름', value: adv.turn?.username || '', autocomplete: 'off', 'aria-label': 'TURN 사용자 이름' });
  const turnPass = h('input', { class: 'on-input', type: 'password', placeholder: '비밀번호', value: adv.turn?.credential || '', autocomplete: 'off', 'aria-label': 'TURN 비밀번호' });
  const relays = h('textarea', { class: 'on-input on-relays', rows: '2', placeholder: 'wss://relay.example.com (비워 두면 기본값)', 'aria-label': 'Nostr relay 주소' }, (adv.relays || []).join('\n'));
  const msg = h('p', { class: 'on-ok', role: 'status' });
  const save = () => {
    const urls = turnUrl.value.trim();
    if (urls && !/^turns?:/i.test(urls)) { msg.className = 'on-err'; msg.textContent = 'TURN 주소는 turn: 이나 turns: 로 시작해요.'; return; }
    const rl = relays.value.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
    if (rl.some((u) => !/^wss?:\/\//i.test(u))) { msg.className = 'on-err'; msg.textContent = 'relay 주소는 wss:// 로 시작해요.'; return; }
    saveAdvanced({ turn: urls ? { urls, username: turnUser.value.trim(), credential: turnPass.value } : null, relays: rl });
    msg.className = 'on-ok'; msg.textContent = '저장했어요. 다음 방부터 적용돼요.';
  };
  el.append(h('details', { class: 'on-adv' }, h('summary', null, '연결 고급 설정 (어른용)'),
    h('p', { class: 'on-dim on-small' }, '친구와 연결이 계속 안 될 때만 쓰세요. 보통은 비워 두면 돼요.'),
    h('label', { class: 'on-field' }, h('span', null, 'TURN 서버'), turnUrl),
    h('div', { class: 'on-row2' }, h('label', { class: 'on-field' }, h('span', null, '사용자 이름'), turnUser), h('label', { class: 'on-field' }, h('span', null, '비밀번호'), turnPass)),
    h('label', { class: 'on-field' }, h('span', null, '신호 서버(Nostr relay)'), relays),
    h('div', { class: 'on-actions-row' }, h('button', { class: 'btn btn-sm', type: 'button', onclick: save }, '저장'), msg)));
}

// ================= 'online' 입장 화면 =================
function mountOnline(el, params = {}) {
  const me = myIdentity();
  const preset = parseRoomCode(params.code || params.room || '').code || null;
  el.classList.add('on-screen');
  if (!me) {
    el.append(h('div', { class: 'on-wrap' }, h('div', { class: 'card on-center' }, h('h2', { class: 'on-h2' }, '먼저 내 아이디를 만들어요'), h('p', { class: 'on-dim' }, '온라인 대결에는 이름과 캐릭터가 필요해요.'), h('button', { class: 'btn btn-primary btn-lg', onclick: () => go('welcome') }, '아이디 만들기'))));
    return;
  }
  if (S.active) { nav('lobby'); return; }
  const codeIn = h('input', { class: 'on-input on-code-input', inputmode: 'text', autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false', maxlength: '7', placeholder: 'K7Q-2ZP', 'aria-label': '방 코드 6자리', value: preset ? formatCode(preset) : '' });
  const joinErr = h('p', { class: 'on-err', role: 'alert' });
  codeIn.addEventListener('input', () => {
    const raw = codeIn.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    codeIn.value = raw.length > 3 ? raw.slice(0, 3) + '-' + raw.slice(3) : raw; joinErr.textContent = '';
  });
  const doJoin = () => {
    const p = parseRoomCode(codeIn.value);
    if (p.error) { joinErr.textContent = p.error === 'empty' ? '방 코드를 넣어 주세요.' : p.error === 'length' ? '방 코드는 6글자예요.' : '방 코드에 없는 글자가 있어요. (0, O, 1, I 는 쓰지 않아요)'; codeIn.focus(); return; }
    N.joinRoom(p.code, me); nav('lobby');
  };
  codeIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') doJoin(); });
  const create = () => { N.createRoom(newRoomCode(), me); nav('lobby'); };
  const invited = !!preset;
  el.append(h('div', { class: 'on-wrap' },
    h('header', { class: 'on-head' }, h('h1', { class: 'on-h1' }, '온라인 대결'), h('p', { class: 'on-dim' }, '집 밖에 있는 가족·친구와 1:1로 겨뤄요.')),
    h('div', { class: 'on-grid2' },
      invited ? null : h('section', { class: 'card on-card-create' },
        h('h2', { class: 'on-h2' }, '방 만들기'), h('p', { class: 'on-dim' }, '방 코드와 링크를 친구에게 보내요. 들어오려면 내가 허락해야 해요.'),
        h('button', { class: 'btn btn-primary btn-lg btn-block on-create-btn', onclick: create }, '새 방 만들기')),
      h('section', { class: 'card on-card-join' + (invited ? ' on-invited' : '') },
        h('h2', { class: 'on-h2' }, invited ? '초대받은 방에 들어가요' : '방 코드로 들어가기'),
        h('p', { class: 'on-dim' }, invited ? '방장이 허락하면 들어가져요.' : '친구가 알려 준 6글자를 넣어요.'),
        h('div', { class: 'on-join-row' }, codeIn, h('button', { class: 'btn btn-primary on-join-btn', onclick: doJoin }, '들어가기')),
        joinErr,
        invited ? h('button', { class: 'btn btn-quiet btn-sm', onclick: () => nav('online') }, '내가 방 만들기') : null)),
    h('section', { class: 'on-safety' }, h('h3', { class: 'on-h3' }, '안심하고 놀아요'),
      h('ul', null, h('li', null, '방 코드를 아는 사람만 들어올 수 있고, 방장이 허락해야 해요.'), h('li', null, '채팅은 두 기기 사이에서만 오가고 어디에도 저장되지 않아요.'), h('li', null, '모르는 사람이 들어오려고 하면 "거절"을 눌러요.'))),
    (() => { const d = h('div', { class: 'on-adv-wrap' }); renderOnlineAdvanced(d); return d; })()));
  if (invited) setTimeout(() => codeIn.focus(), 50);
}

// ================= 'lobby' 대기실 =================
function mountLobby(el) {
  el.classList.add('on-screen');
  if (!S.active) { nav('online'); return; }
  N.setWhere('lobby');
  const offs = []; const avatars = []; let approvalModal = null; let lostModal = null;
  const top = h('div', { class: 'on-roombar card' });
  const banner = h('div', { class: 'on-banner', role: 'status', hidden: true });
  const players = h('div', { class: 'on-players' });
  const songBox = h('section', { class: 'card on-song' });
  const actions = h('div', { class: 'on-lobby-actions' });
  const connecting = h('section', { class: 'card on-connecting', hidden: true });
  const chat = chatBox();
  const main = h('div', { class: 'on-lobby-main' }, players, songBox, actions);
  el.append(h('div', { class: 'on-wrap on-lobby' }, top, banner, connecting, h('div', { class: 'on-lobby-grid' }, main, chat.el)));

  // 방 정보 줄
  const leave = async () => { if (await confirmDialog(S.isHost ? '방을 닫을까요? 친구도 방에서 나가게 돼요.' : '방에서 나갈까요?', { ok: '나가기' })) { N.leaveRoom(); nav('online'); } };
  const copyBtn = h('button', { class: 'btn btn-sm on-copy', onclick: (e) => shareLink(S.code, e.currentTarget) }, '링크 보내기');
  top.append(
    h('div', { class: 'on-codebox' }, h('span', { class: 'on-dim on-small' }, '방 코드'), h('strong', { class: 'on-code' }, formatCode(S.code))),
    h('div', { class: 'on-roombar-btns' }, copyBtn, h('button', { class: 'btn btn-sm btn-ghost on-qr-btn', onclick: () => showQR(S.code) }, 'QR'), h('button', { class: 'btn btn-sm btn-ghost on-leave', onclick: leave }, '나가기')));

  // 플레이어 카드
  const bubbles = {};
  function playerCard(slot, p) {
    if (!p) {
      return h('div', { class: 'on-pcard on-pcard-empty' }, h('div', { class: 'on-pcard-ava on-ava-empty' }, '?'),
        h('p', { class: 'on-pname' }, '친구를 기다려요'),
        h('p', { class: 'on-dim on-small' }, `${N.SLOTS.filter((k) => S.st?.[k]).length}/${N.MAX_PLAYERS}명`),
        h('p', { class: 'on-dim on-small' }, '링크나 QR을 보내 주세요.'),
        h('button', { class: 'btn btn-sm btn-primary', onclick: (e) => shareLink(S.code, e.currentTarget) }, '링크 보내기'));
    }
    const ava = h('div', { class: 'on-pcard-ava' });
    const bub = h('div', { class: 'on-bubble', hidden: true }); bubbles[slot] = bub;
    const me = slot === S.mySlot;
    const badge = slot === 'host' ? h('span', { class: 'on-badge on-badge-host' }, '방장')
      : p.where === 'result' ? h('span', { class: 'on-badge' }, '결과 보는 중')
      : p.ready ? h('span', { class: 'on-badge on-badge-ready' }, '준비 완료') : h('span', { class: 'on-badge' }, '준비 전');
    const card = h('div', { class: 'on-pcard' + (me ? ' on-pcard-me' : '') + (p.conn && p.conn !== 'ok' ? ' on-pcard-weak' : ''), dataset: { slot } },
      bub, ava, h('p', { class: 'on-pname' }, p.name, me ? h('span', { class: 'on-dim on-small' }, ' (나)') : null), badge,
      p.conn === 'unstable' ? h('span', { class: 'on-badge on-badge-warn' }, '연결 불안정') : null,
      S.isHost && slot !== 'host' ? h('button', { class: 'btn btn-quiet btn-sm on-kick', onclick: async () => { if (await confirmDialog(p.name + ' 님을 방에서 내보낼까요?', { ok: '내보내기' })) N.kick(slot); } }, '내보내기') : null);
    avatars.push(avatarIn(ava, p, 'card'));
    return card;
  }
  let lastPlayersKey = '';
  function renderPlayers() {
    const st = S.st; if (!st) return;
    const key = JSON.stringify(N.SLOTS.map((k) => st[k] && [st[k].name, st[k].character, st[k].ready, st[k].conn, st[k].where]));
    if (key === lastPlayersKey) return; lastPlayersKey = key;
    avatars.splice(0).forEach((a) => a.destroy());
    const here = N.SLOTS.filter((k) => st[k]);
    const cards = here.map((k) => playerCard(k, st[k]));
    if (here.length < N.MAX_PLAYERS) cards.push(playerCard('empty', null));
    players.classList.toggle('on-players-multi', cards.length > 2);
    // 둘이면 예전처럼 가운데 VS
    if (cards.length === 2) players.replaceChildren(cards[0], h('div', { class: 'on-vs' }, 'VS'), cards[1]);
    else players.replaceChildren(...cards);
  }
  function bubble(m) {
    const b = bubbles[m.from]; if (!b || !b.isConnected) return;
    b.textContent = m.text.length > 30 ? m.text.slice(0, 29) + '…' : m.text; b.hidden = false; b.classList.remove('on-pop'); void b.offsetWidth; b.classList.add('on-pop');
    clearTimeout(b._t); b._t = setTimeout(() => { b.hidden = true; }, 4000);
  }

  // 노래 고르기
  let songTab = 'original'; let lastSongKey = '';
  // 싱글에서 추가해 둔 유튜브 곡도 '오리지널 곡' 목록에 함께 보여요
  let libSongs = [];
  YtLib.loadYtLibrary().then((rows) => { libSongs = (rows || []).filter((y) => y && y.videoId); if (N.S.isHost && songTab === 'original') { lastSongKey = ''; renderSong(); } }).catch(() => {});
  function renderSong() {
    const st = S.st; if (!st) return;
    const key = JSON.stringify([S.isHost, st.song, st.difficulty, songTab, st.phase]);
    if (key === lastSongKey) return; lastSongKey = key;
    songBox.replaceChildren();
    if (!S.isHost) {
      songBox.append(h('h3', { class: 'on-h3' }, '방장이 고른 노래'),
        st.song ? h('div', { class: 'on-song-pick' }, h('strong', null, songTitle(st.song)), h('span', { class: 'on-chip' }, DIFF[st.difficulty] || ''), st.song.type === 'youtube' ? h('span', { class: 'on-chip' }, '유튜브 · 빠르기(BPM) ' + Math.round(st.song.bpm)) : null)
          : h('p', { class: 'on-dim' }, '방장이 노래를 고르고 있어요.'),
        st.song?.type === 'youtube' ? h('p', { class: 'on-dim on-small' }, '유튜브 곡은 각자 재생 버튼을 눌러 시작하고, 점수로 겨뤄요.') : '');
      return;
    }
    const diffSel = h('div', { class: 'on-seg', role: 'radiogroup', 'aria-label': '난이도' }, Object.entries(DIFF).map(([k, v]) => h('button', { class: 'on-seg-btn' + (st.difficulty === k ? ' on-on' : ''), role: 'radio', 'aria-checked': String(st.difficulty === k), type: 'button', onclick: () => N.setSong(st.song, k) }, v)));
    const tabs = h('div', { class: 'on-tabs' }, [['original', '오리지널 곡'], ['youtube', '유튜브 링크']].map(([k, v]) => h('button', { class: 'on-tab' + (songTab === k ? ' on-on' : ''), type: 'button', onclick: () => { songTab = k; renderSong(); } }, v)));
    songBox.append(h('h3', { class: 'on-h3' }, '노래 고르기'), tabs);
    if (songTab === 'original') {
      songBox.append(h('div', { class: 'on-songlist' }, ORIGINAL_SONGS.map((s) => {
        const sel = st.song?.type === 'original' && st.song.id === s.id;
        return h('button', { class: 'on-songbtn' + (sel ? ' on-on' : ''), type: 'button', 'aria-pressed': String(sel), onclick: () => N.setSong({ type: 'original', id: s.id, title: s.title }, st.difficulty) },
          h('strong', null, s.title), h('span', { class: 'on-dim on-small' }, [s.artist, s.bpm ? '빠르기(BPM) ' + s.bpm : '', s.level ? 'Lv ' + s.level : ''].filter(Boolean).join(' · ')));
      }), libSongs.map((y) => {
        const sel = st.song?.type === 'youtube' && st.song.videoId === y.videoId;
        return h('button', { class: 'on-songbtn' + (sel ? ' on-on' : ''), type: 'button', 'aria-pressed': String(sel), 'data-yt': y.videoId,
          onclick: () => N.setSong({ type: 'youtube', videoId: y.videoId, title: y.title || '유튜브 곡', bpm: +y.bpm || 120, firstBeat: +y.firstBeat || 0, lengthSec: +y.lengthSec || 0, envSummary: y.packedEnv || null, hardStyle: chartStyle() }, st.difficulty) },
          h('strong', null, y.title || '유튜브 곡'), h('span', { class: 'on-dim on-small' }, ['유튜브' + (y.packedEnv ? ' · 악보 저장됨' : ''), y.bpm ? '빠르기(BPM) ' + Math.round(y.bpm) : ''].filter(Boolean).join(' · ')));
      })));
    } else {
      songBox.append(youtubeForm(st));
    }
    songBox.append(h('div', { class: 'on-diff-row' }, h('span', { class: 'on-dim' }, '난이도'), diffSel));
    if (st.song) songBox.append(h('p', { class: 'on-song-now' }, '고른 노래: ', h('strong', null, songTitle(st.song)), st.song.type === 'youtube' ? ' (빠르기 ' + Math.round(st.song.bpm) + ')' : ''));
  }
  function youtubeForm(st) {
    const cur = st.song?.type === 'youtube' ? st.song : null;
    const url = h('input', { class: 'on-input', placeholder: 'https://youtu.be/...', inputmode: 'url', value: cur ? 'https://youtu.be/' + cur.videoId : '', 'aria-label': '유튜브 링크' });
    const bpm = h('input', { class: 'on-input on-bpm', type: 'number', min: '40', max: '300', step: '1', value: cur ? String(Math.round(cur.bpm)) : '', placeholder: '120', 'aria-label': '빠르기(BPM)' });
    const err = h('p', { class: 'on-err', role: 'alert' });
    const tap = new TapTempo(); const tapBtn = h('button', { class: 'btn btn-sm btn-ghost', type: 'button' }, '두드리기');
    tapBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); const r = tap.tap(performance.now()); if (r && r.bpm) { bpm.value = String(Math.round(r.bpm)); tapBtn.textContent = '두드리기 (' + r.count + ')'; } });
    url.addEventListener('input', () => {
      const id = parseYouTubeId(url.value.trim());
      const c = id ? cachedYouTubeAnalysis(id) : null;
      if (c?.bpm && !bpm.value) bpm.value = String(Math.round(c.bpm));
    });
    const use = async (e) => {
      const id = parseYouTubeId(url.value.trim());
      if (!id) { err.textContent = '유튜브 링크를 확인해 주세요.'; return; }
      const lib = libSongs.find((y) => y.videoId === id && y.packedEnv);
      const cached = cachedYouTubeAnalysis(id) || (lib ? { bpm: lib.bpm, firstBeat: +lib.firstBeat || 0, lengthSec: lib.lengthSec, packed: lib.packedEnv, title: lib.title } : null);
      if (!bpm.value && cached?.bpm) bpm.value = String(Math.round(cached.bpm));
      let b = Number(bpm.value);
      let first = cached?.firstBeat || 0;
      { const m = [cached, ...(cached?.beats || [])].find((x) => x && Math.abs(x.bpm - b) <= 0.5); if (m) { b = m.bpm; first = +m.firstBeat || 0; } } // 반올림해 보여 준 빠르기 대신 정확한 값과 그에 맞는 첫 박
      if (!(b >= 40 && b <= 300)) { err.textContent = '빠르기(BPM)를 40~300 사이로 넣어 주세요. 모르면 노래를 들으며 "두드리기"를 박자에 맞춰 눌러요.'; return; }
      err.textContent = ''; const btn = e.currentTarget; btn.disabled = true;
      let info = { title: '', lengthSec: 0 };
      try { info = await Promise.race([getVideoInfo(id), new Promise((r) => setTimeout(() => r(info), 4000))]) || info; } catch {}
      btn.disabled = false;
      const envSummary = cached?.env ? packEnv(cached.env) : (cached?.packed || null);
      N.setSong({ type: 'youtube', videoId: id, title: info.title || cached?.title || '유튜브 곡', bpm: b, firstBeat: first, lengthSec: cached?.lengthSec || info.lengthSec || 0, envSummary, hardStyle: chartStyle() }, st.difficulty);
    };
    const hasMel = !!(cur?.envSummary || (cur && cachedYouTubeAnalysis(cur.videoId)?.env));
    // 자동 분석: PC에서 게임실행.bat(로컬 실행기)이 켜져 있을 때. 결과는 곡 목록에도 저장돼요.
    const autoMsg = h('p', { class: 'on-dim on-small', 'aria-live': 'polite' });
    const autoBtn = h('button', { class: 'btn btn-sm', type: 'button' }, '자동 분석');
    let busy = false;
    autoBtn.onclick = async () => {
      if (busy) return;
      const id = parseYouTubeId(url.value.trim());
      if (!id) { err.textContent = '유튜브 링크를 먼저 넣어 주세요.'; return; }
      err.textContent = '';
      const lib = libSongs.find((y) => y.videoId === id && y.packedEnv);
      if (lib) { bpm.value = String(Math.round(lib.bpm)); autoMsg.textContent = `이미 분석해 둔 곡이에요 (빠르기 ${Math.round(lib.bpm)}). "이 곡으로 하기"를 눌러요.`; return; }
      const local = /^(localhost|127\.0\.0\.1)$/i.test(location.hostname);
      let bridge = local;
      if (!bridge) {
        try { const ac = new AbortController(); setTimeout(() => ac.abort(), 800); bridge = (await (await fetch('http://localhost:8765/__kbrg_alive', { signal: ac.signal })).text()) === 'kbrg5'; } catch { bridge = false; }
      }
      if (!bridge) { autoMsg.textContent = '자동 분석은 PC에서 게임실행.bat을 켜 둔 상태에서만 돼요. 휴대폰이면 빠르기를 "두드리기"로 맞추거나, PC의 ‘내 노래로’에서 먼저 분석해 두면 오리지널 곡 목록에 나와요.'; return; }
      busy = true; autoBtn.disabled = true;
      const stage = (st) => { autoMsg.textContent = st === 'downloading' ? '유튜브 음원을 받아 분석하는 중… (10초~3분)' : st === 'analyzing' ? '멜로디와 박자를 정리하는 중…' : autoMsg.textContent; };
      try {
        let r = null; let pickEl = null;
        const mode = getSettings()?.analysisMode || 'browser';
        if (mode !== 'browser') { try { r = await analyzeYouTubeByMode(id, mode, { onStage: stage, onFallback: () => toast('이 PC에는 C(AI)가 없어서 B로 분석해요.', { kind: 'warn' }) }); } catch (e) { if (e?.code !== 'no-local-yt') throw e; } }
        if (!r) r = await analyzeYouTubeServer(id, { onStage: stage });
        if (r.choices?.length === 2) { // 빠르기 후보가 둘이면 고른 뒤에 저장
          autoMsg.textContent = '';
          const c = await new Promise((res) => { const pk = beatPicker({ choices: r.choices, onPick: res }); autoMsg.after(pk.el); pickEl = pk.el; });
          pickEl.remove(); r = { ...r, bpm: c.bpm, firstBeat: c.firstBeat };
          if (parseYouTubeId(url.value.trim()) !== id) { autoMsg.textContent = '링크가 바뀌었어요. 자동 분석을 다시 눌러 주세요.'; return; }
        }
        cacheYouTubeAnalysis(id, r);
        bpm.value = String(Math.round(r.bpm));
        let title = '';
        try { title = (await Promise.race([getVideoInfo(id), new Promise((res) => setTimeout(() => res(null), 3000))]))?.title || ''; } catch {}
        YtLib.saveYtSong({ videoId: id, title: title || '유튜브 노래', bpm: r.bpm, firstBeat: +r.firstBeat || 0, lengthSec: r.lengthSec || 0, method: 'auto', env: r.env || null })
          .then(() => YtLib.loadYtLibrary()).then((rows) => { libSongs = (rows || []).filter((y) => y && y.videoId); }).catch(() => {});
        autoMsg.textContent = `분석 끝! 빠르기 ${Math.round(r.bpm)}. "이 곡으로 하기"를 누르면 멜로디에 맞춘 건반으로 대결해요.`;
      } catch (e) {
        autoMsg.textContent = e?.code === 'no-local-yt' ? '자동 분석은 PC에서 게임실행.bat을 켜 둔 상태에서만 돼요. (실행기를 켠 뒤 다시 눌러 주세요)' : '분석하지 못했어요: ' + (e?.message || '알 수 없는 오류');
      } finally { busy = false; autoBtn.disabled = false; }
    };
    return h('div', { class: 'on-yt' },
      h('label', { class: 'on-field' }, h('span', null, '유튜브 링크'), url),
      h('div', { class: 'on-yt-auto' }, autoBtn, autoMsg),
      h('div', { class: 'on-bpm-row' }, h('label', { class: 'on-field' }, h('span', null, '빠르기(BPM)'), bpm), tapBtn),
      h('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: use }, '이 곡으로 하기'), err,
      h('p', { class: 'on-dim on-small' }, hasMel ? '멜로디 분석 데이터가 포함돼 상대와 같은 멜로디 노트로 대결해요.' : '‘내 노래로’에서 먼저 자동 분석한 유튜브 링크를 넣으면 멜로디·박자에 맞춘 노트로 대결해요.'));
  }

  // 준비/시작
  const why = h('p', { class: 'on-why', role: 'status' });
  function renderActions() {
    const st = S.st; if (!st) return;
    actions.replaceChildren();
    if (S.isHost) {
      const c = N.canStart();
      actions.append(h('button', { class: 'btn btn-primary btn-lg on-start', disabled: !c.ok, onclick: () => { const r = N.startBattle(); if (!r.ok) why.textContent = r.why; } }, '대결 시작!'), why);
      why.textContent = c.ok ? '모두 준비됐어요. 시작해요!' : c.why;
    } else {
      const ready = !!st[S.mySlot]?.ready;
      actions.append(h('button', { class: 'btn btn-lg on-ready ' + (ready ? 'btn-ghost' : 'btn-primary'), disabled: !st.song || st.phase !== 'lobby', onclick: () => N.setReady(!ready) }, ready ? '준비 취소' : '준비!'), why);
      why.textContent = !st.song ? '방장이 노래를 고르면 준비할 수 있어요.' : ready ? '방장이 시작하기를 기다려요.' : '준비되면 눌러요.';
    }
  }

  // 연결 중 화면 (게스트)
  function renderConnecting() {
    const show = !S.isHost && S.status !== 'connected' && S.status !== 'host-lost';
    connecting.hidden = !show; el.querySelector('.on-lobby-grid').hidden = show;
    if (!show) return;
    const msg = S.status === 'waiting-approval' ? ['방장이 허락하기를 기다리고 있어요', '방장 화면에 내 이름이 떠요.'] : ['방을 찾는 중이에요', '방장 화면이 켜져 있어야 들어갈 수 있어요.'];
    connecting.replaceChildren(h('div', { class: 'on-spinner', 'aria-hidden': 'true' }), h('h2', { class: 'on-h2' }, msg[0]), h('p', { class: 'on-dim' }, msg[1]), notFoundMsg,
      h('button', { class: 'btn btn-ghost', onclick: () => { N.leaveRoom(); nav('online'); } }, '그만두기'));
  }
  const notFoundMsg = h('p', { class: 'on-err', hidden: true }, '아직 방을 찾지 못했어요. 방 코드가 맞는지, 방장 화면이 열려 있는지 확인해 주세요.');

  function renderBanner() {
    const opp = S.opp();
    if (S.status === 'host-lost') { banner.hidden = false; banner.className = 'on-banner on-banner-err'; banner.textContent = '방장 연결이 끊겼어요.'; return; }
    if (S.peerConn === 'unstable' && (opp || !S.isHost)) { banner.hidden = false; banner.className = 'on-banner on-banner-warn'; banner.textContent = '연결 불안정… 다시 연결을 기다리는 중이에요.'; return; }
    banner.hidden = true;
  }
  function renderAll() { renderConnecting(); renderBanner(); renderPlayers(); renderSong(); renderActions(); checkPhase(); }

  function checkPhase() {
    const st = S.st; if (!st) return;
    if ((st.phase === 'countdown' || st.phase === 'playing') && st.round > S.playedRound && !st.forfeit?.[S.mySlot]) { S.playedRound = st.round; nav('battle'); return; }
    if (S.lastResult && S.lastResult.round > S.resultSeenRound) { nav('battle-result'); }
  }

  // 방장: 입장 허락
  function onApproval(p) {
    approvalModal?.close(); approvalModal = null;
    if (!p) return;
    const ava = h('div', { class: 'on-approve-ava' });
    approvalModal = modal({ title: '들어오고 싶어해요', dismissible: false,
      body: h('div', { class: 'on-approve' }, ava, h('p', null, h('strong', null, p.player.name), ' 님이 방에 들어오려고 해요.'), h('p', { class: 'on-dim' }, '아는 사람일 때만 들여보내 주세요.')),
      actions: [{ label: '거절', value: false, onClick: () => { approvalModal = null; N.approve(false); } }, { label: '들여보내기', kind: 'primary', value: true, onClick: () => { approvalModal = null; N.approve(true); } }] });
    approvalModal.el.classList.add('on-approve-modal');
    avatars.push(avatarIn(ava, p.player, 'mini'));
  }

  function onStatus(s) {
    if (s === 'host-lost' && !lostModal) {
      lostModal = modal({ title: '방장 연결이 끊겼어요', body: '방장이 다시 들어오면 이어서 할 수 있어요. 기다리거나, 나가서 새 방을 만들 수 있어요.', dismissible: false,
        actions: [{ label: '나가기', value: 'leave', onClick: () => { lostModal = null; N.leaveRoom(); nav('online'); } }, { label: '조금 더 기다리기', kind: 'primary', value: 'wait', onClick: () => { lostModal = null; } }] });
    }
    if (s === 'connected' && lostModal) { lostModal.close(); lostModal = null; toast('방장과 다시 연결됐어요.', { kind: 'ok' }); }
    renderAll();
  }

  offs.push(S.on('state', renderAll), S.on('status', onStatus), S.on('conn', renderAll), S.on('chat', bubble), S.on('approval', onApproval),
    S.on('notfound', () => { notFoundMsg.hidden = false; }), S.on('result', checkPhase),
    S.on('closed', (reason) => showClosed(reason)));
  renderAll();
  if (S.pending) onApproval(S.pending);
  if (S.status === 'host-lost') onStatus('host-lost');
  return () => { offs.forEach((f) => f()); chat.destroy(); avatars.forEach((a) => a.destroy()); approvalModal?.close(); lostModal?.close(); };
}

function showClosed(reason) {
  const text = { 'host-left': '방장이 방을 닫았어요.', host: '방장이 입장을 거절했어요.', full: '방이 가득 찼어요. (최대 4명)', busy: '지금 대결 중인 방이에요. 조금 뒤에 다시 들어와 주세요.', kicked: '방장이 방에서 내보냈어요.', version: '게임 버전이 달라요. 새로고침한 뒤 다시 들어와 주세요.' }[reason] || '방이 닫혔어요.';
  const me = myIdentity();
  const show = () => modal({ title: '방에서 나왔어요', body: text, dismissible: false,
    actions: [{ label: '확인', value: 'home' }, { label: '내가 새 방 만들기', kind: 'primary', value: 'new', onClick: () => { if (me) { N.createRoom(newRoomCode(), me); setTimeout(() => nav('lobby'), 0); } } }] });
  // 화면을 옮기면 라우터가 모달을 닫으므로, 먼저 이동한 뒤 안내를 띄운다
  if (current()?.name !== 'online') nav('online').then(show); else show();
}

// ================= 'battle' 대결 =================
function mountBattle(el) {
  el.classList.add('on-screen', 'on-battle-screen');
  const st = S.st;
  if (!S.active || !st || !st.song) { nav(S.active ? 'lobby' : 'online'); return; }
  N.setWhere('battle');
  const round = st.round; const offs = [];
  const prof = Profiles.current?.();
  const me = myIdentity();
    const root = h('div', { class: 'on-battle-root' });
  const overlay = h('div', { class: 'on-wait', hidden: true });
  const netBanner = h('div', { class: 'on-banner on-banner-warn on-battle-banner', hidden: true });
  el.append(root, overlay, netBanner);

  // 상대 패널 (엔진이 sideSlot으로 자리를 주면 거기에, 아니면 화면 구석에 띄움). 여럿이면 한 줄씩
  const oppSlots = (st.inRound?.length ? st.inRound : ['host', 'guest']).filter((k) => k !== S.mySlot);
  const oppOf = (k) => st[k] || st.roundPlayers?.[k] || { name: '상대', character: CHARACTERS[0]?.id };
  let panel = null, slotGiven = false; const rows = {}; const oppAvas = [];
  const buildPanel = (host) => {
    if (panel) { host.append(panel); return; }
    const myBub = h('div', { class: 'on-mybub', hidden: true });
    const multi = oppSlots.length > 1;
    const rowEls = oppSlots.map((k) => {
      const p = oppOf(k);
      const ava = h('div', { class: 'on-opp-ava' });
      const bub = h('div', { class: 'on-bubble on-opp-bubble', hidden: true });
      const score = h('strong', { class: 'on-opp-score' }, '0');
      const combo = h('span', { class: 'on-opp-combo' }, '');
      const gauge = h('div', { class: 'on-gauge' }, h('i', { style: { width: '0%' } }));
      const face = h('span', { class: 'on-opp-face on-small' }, '');
      const status = h('span', { class: 'on-opp-status on-small' }, '');
      const avaCtl = avatarIn(ava, p, 'mini'); oppAvas.push(avaCtl);
      rows[k] = { score, combo, gauge: gauge.firstChild, face, status, bub, ava: avaCtl, mood: null };
      return h('div', { class: 'on-opp-row', dataset: { slot: k } },
        h('div', { class: 'on-opp-top' }, h('div', { class: 'on-opp-avawrap' }, bub, ava), h('div', { class: 'on-opp-info' }, h('span', { class: 'on-opp-name' }, p.name), score, combo, face, status)),
        gauge);
    });
    panel = h('aside', { class: 'on-opp' + (multi ? ' on-opp-multi' : ''), 'aria-label': '상대 상태' },
      ...rowEls,
      h('div', { class: 'on-emotes' }, EMOTES.map((e) => h('button', { class: 'on-emote-btn', type: 'button', 'aria-label': '이모트 ' + e, onclick: () => { const r = N.sendChat(e, true); if (r.ok) { myBub.textContent = e; myBub.hidden = false; clearTimeout(myBub._t); myBub._t = setTimeout(() => { myBub.hidden = true; }, 1500); } } }, e))),
      myBub);
    host.append(panel);
  };
  const sideSlot = (slotEl) => { slotGiven = true; buildPanel(slotEl); };
  const onLive = (l) => {
    const u = rows[l.slot || S.oppSlot]; if (!u) return;
    u.score.textContent = fmtScore(l.score);
    u.combo.textContent = l.combo > 1 ? l.combo + ' 콤보' : '';
    u.gauge.style.width = Math.round(l.gauge) + '%';
    u.face.textContent = MOOD_FACE[l.mood] || '';
    u.status.textContent = l.finished ? '끝났어요' : '';
    if (l.mood !== u.mood) { u.mood = l.mood; u.ava?.setMood(l.mood); }
    if (l.combo > 0 && l.combo % 50 === 0) u.ava?.pulse('combo');
  };
  const onChat = (m) => {
    const u = rows[m.from]; if (!u || m.from === S.mySlot) return; const b = u.bub;
    b.textContent = m.text.length > 16 ? m.text.slice(0, 15) + '…' : m.text; b.hidden = false; b.classList.remove('on-pop'); void b.offsetWidth; b.classList.add('on-pop');
    clearTimeout(b._t); b._t = setTimeout(() => { b.hidden = true; }, 2500);
  };
  const onConn = () => {
    const lost = S.isHost ? !S.guestSlots().length : S.status === 'host-lost';
    netBanner.hidden = !(S.peerConn === 'unstable' || lost);
    netBanner.textContent = lost ? (S.isHost ? '친구들이 나가서 기권 처리됐어요. 끝까지 하면 이겨요!' : '방장 연결이 끊겼어요. 끝까지 하면 이겨요!') : '친구 연결이 불안정해요…';
  };

  // 끝난 뒤 기다리기
  let finished = false, ctrl = null;
  function showWait(quit) {
    overlay.hidden = false;
    overlay.replaceChildren(h('div', { class: 'card on-wait-card' },
      h('h2', { class: 'on-h2' }, quit ? '이번 판은 기권했어요' : '잘했어요!'),
      h('p', { class: 'on-dim' }, '모두 끝나면 결과를 보여 줄게요.'),
      h('div', { class: 'on-spinner', 'aria-hidden': 'true' }),
      h('button', { class: 'btn btn-ghost', onclick: async () => { if (await confirmDialog('방에서 나갈까요?', { ok: '나가기' })) { N.leaveRoom(); nav('online'); } } }, '방 나가기')));
  }
  function goResult() { if (S.lastResult && S.lastResult.round === round) nav('battle-result'); }
  function onFinish(result) {
    if (finished) return; finished = true;
    if (result && !result.playId) result = { ...result, playId: opts.playId };
    N.finishMine(result, !!result?.quit);
    if (!S.isHost && S.status === 'host-lost') { N.localResultWithoutHost(); nav('battle-result'); return; }
    if (S.lastResult?.round === round) goResult(); else showWait(!!result?.quit);
  }
  function onQuit() {
    if (finished) return; finished = true;
    N.finishMine(null, true);
    if (S.lastResult?.round === round) goResult(); else showWait(true);
  }
  offs.push(S.on('live', onLive), S.on('chat', onChat), S.on('conn', onConn), S.on('status', onConn), S.on('result', goResult),
    S.on('state', (s) => { if (s.round === round && s.phase === 'lobby' && finished && !S.lastResult) nav('lobby'); onConn(); }),
    S.on('closed', (r) => { if (finished) showClosed(r); }));

  const settings = { ...(DEFAULT_SETTINGS || {}), ...(prof?.settings || {}) };
  const opts = {
    song: st.song.type === 'original' ? { type: 'original', id: st.song.id, diffCfg: st.song.diffCfg } : { type: 'youtube', videoId: st.song.videoId, title: st.song.title, bpm: st.song.bpm, firstBeat: st.song.firstBeat || 0, lengthSec: st.song.lengthSec || 0, env: st.song.envSummary ? unpackEnv(st.song.envSummary) : null, hardStyle: st.song.hardStyle, diffCfg: st.song.diffCfg },
    difficulty: st.difficulty, settings,
    avatar: me ? { character: me.character, equip: me.equip, adjust: me.adjust } : null,
    playId: 'duel:' + S.code + ':' + round + ':' + S.clientId,
    onJudge() {}, onState(s) { N.sendLive(s); }, onFinish, onQuit, sideSlot, autoPause: false,
    online: true,
  };
  if (st.song.type === 'original') {
    opts.startAtEpochMs = st.startAt;                 // 방장 시계 기준
    opts.clockOffsetMs = -S.offset;                   // 내 시계 = 방장 시계 + clockOffsetMs
  }
  // 동시 시작 측정용 표시(시험 도구가 읽음): 내 시계로 시작 시각이 되는 순간
  const localStart = st.startAt - S.offset;
  window.__onlineMarks = window.__onlineMarks || [];
  setTimeout(() => window.__onlineMarks.push({ round, kind: 'start', real: performance.timeOrigin + performance.now(), localStart }), Math.max(0, localStart - Date.now()));
  try {
    const engineStart = (window.__online && window.__onlineEngine) || startGame;   // 시험 모드(?test)에서만 가짜 엔진 주입 가능
    ctrl = engineStart(root, opts);
    if (ctrl && typeof ctrl.startAt === 'function' && opts.startAtEpochMs) ctrl.startAt(localStart);
  } catch (e) {
    console.error(e); root.append(h('p', { class: 'on-err' }, '게임을 시작하지 못했어요.'));
    onQuit();
  }
  setTimeout(() => { if (!slotGiven && el.isConnected) { const f = h('div', { class: 'on-opp-float' }); el.append(f); buildPanel(f); Object.values(S.lives || {}).forEach(onLive); } }, 400);
  onConn();
  const def = registry.battle; def._ctrl = ctrl; def._finished = () => finished; def._forfeit = () => { if (!finished) { finished = true; try { ctrl?.quit(); } catch {} N.finishMine(null, true); } };
  return () => { offs.forEach((f) => f()); try { if (!finished) ctrl?.quit(); } catch {} oppAvas.forEach((a) => a?.destroy()); def._ctrl = null; };
}

// ================= 'battle-result' =================
function mountResult(el) {
  el.classList.add('on-screen');
  const lr = S.lastResult;
  if (!lr) { nav(S.active ? 'lobby' : 'online'); return; }
  S.resultSeenRound = Math.max(S.resultSeenRound, lr.round);
  if (S.active) N.setWhere('result');
  const res = N.outcome(lr);
  const mine = S.mySlot; const all = N.resultSlots(lr); const other = all.find((k) => k !== mine) || S.oppSlot;
  const multi = all.length > 2; const place = N.placement(lr, mine);
  const avatars = []; const offs = [];
  const title = multi ? (res === 'win' ? '1등이에요!' : res === 'draw' ? '공동 1등이에요!' : place + '등이에요') : { win: '이겼어요!', lose: '아쉽게 졌어요', draw: '비겼어요' }[res];
  const sub = multi ? (lr.forfeit?.[mine] ? '이번 판은 기권 처리됐어요.' : '') : lr.forfeit?.[other] ? '상대가 ' + ({ quit: '그만둬서', reload: '새로고침해서', left: '나가서', timeout: '연결이 끊겨서' }[lr.forfeit[other]] || '나가서') + ' 기권 처리됐어요.'
    : lr.forfeit?.[mine] ? '이번 판은 기권 처리됐어요.' : '';
  const side = (slot) => {
    const p = lr[slot] || { name: '상대' }; const r = lr.results?.[slot]; const f = lr.forfeit?.[slot];
    const ava = h('div', { class: 'on-res-ava' });
    const won = N.outcome(lr, slot) === 'win';
    const el2 = h('div', { class: 'on-res-side card' + (won ? ' on-res-win' : '') + (slot === mine ? ' on-res-me' : '') },
      won ? h('span', { class: 'on-crown', 'aria-label': '승리' }, '👑') : null,
      multi ? h('span', { class: 'on-badge on-res-place' }, N.placement(lr, slot) + '등') : null, ava,
      h('p', { class: 'on-pname' }, p.name, slot === mine ? h('span', { class: 'on-dim on-small' }, ' (나)') : null),
      h('p', { class: 'on-res-score' }, r ? fmtScore(N.weightedOf(lr, slot)) : '-'),
      r ? h('p', { class: 'on-dim on-small' }, `원점수 ${fmtScore(r.score)}` + (r.keys ? ` · ${r.keys}건반` : '') + (r.dev ? ' · ' + ({ pc: 'PC', tablet: '태블릿', phone: '휴대폰' }[r.dev]) : '')) : null,
      h('dl', { class: 'on-res-dl' }, h('dt', null, '정확도'), h('dd', null, r ? r.accuracy.toFixed(1) + '%' : '-'), h('dt', null, '최대 콤보'), h('dd', null, r ? String(r.maxCombo) : '-'), h('dt', null, '등급'), h('dd', null, r ? r.rank : '-')),
      f ? h('span', { class: 'on-badge on-badge-warn' }, '기권') : null);
    avatars.push(avatarIn(ava, p, 'result'));
    avatars[avatars.length - 1].setMood(won ? 'hype' : N.outcome(lr, slot) === 'draw' ? 'happy' : 'worry');
    return el2;
  };
  // 보상: 결과 1건당 1번만
  const rewardBox = h('div', { class: 'on-reward' });
  const raw = S.myFinal && S.myFinal.round === lr.round ? S.myFinal.raw : null;
  if (raw && !S.myFinal.quit && Profiles.current?.()) {
    try {
      const reward = grantRewards(raw, { mode: 'battle', won: res === 'win' });
      if (!S.rewarded[lr.round]) S.rewarded[lr.round] = reward;
      renderRewardSummary(rewardBox, S.rewarded[lr.round] || reward);
    } catch (e) { console.error(e); }
  }
  const again = h('button', { class: 'btn btn-primary btn-lg on-again', disabled: !S.active || lr.hostLost }, '다시 하기');
  const status = h('p', { class: 'on-why', role: 'status' });
  again.onclick = () => { N.rematch(); nav('lobby'); };
  const updStatus = () => {
    if (!S.active || lr.hostLost) { again.disabled = true; status.textContent = '방이 닫혀서 다시 할 수 없어요.'; return; }
    const os = S.opps().map(([, p]) => p);
    status.textContent = !os.length ? '친구들이 방을 나갔어요.' : os.some((o) => o.where === 'lobby') ? '친구가 대기실에서 기다리고 있어요.' : '';
  };
  const leave = h('button', { class: 'btn btn-ghost btn-lg on-leave2', onclick: async () => { if (!S.active || await confirmDialog('방에서 나갈까요?', { ok: '나가기' })) { N.leaveRoom(); nav('online'); } } }, '나가기');
  const chat = S.active ? chatBox({ quick: true, compact: true }) : null;
  el.append(h('div', { class: 'on-wrap on-result on-result-' + res },
    h('header', { class: 'on-res-head' }, h('h1', { class: 'on-h1 on-res-title' }, title), sub ? h('p', { class: 'on-dim' }, sub) : null, h('p', { class: 'on-dim on-small' }, songTitle(lr.song) + ' · ' + (DIFF[lr.difficulty] || '')), h('p', { class: 'on-dim on-small' }, '승패는 건반 수·기기 배율을 곱한 순위 점수로 정해요.')),
    multi ? h('div', { class: 'on-res-grid on-res-multi' }, [...all].sort((a, b) => N.placement(lr, a) - N.placement(lr, b)).map(side)) : h('div', { class: 'on-res-grid' }, side(mine), h('div', { class: 'on-vs' }, 'VS'), side(other)),
    rewardBox,
    h('div', { class: 'on-res-actions' }, again, leave), status,
    chat ? chat.el : null));
  updStatus();
  offs.push(S.on('state', updStatus), S.on('closed', () => updStatus()));
  return () => { offs.forEach((f) => f()); chat?.destroy(); avatars.forEach((a) => a.destroy()); };
}

// ---------- 등록 ----------
const registry = {};
export function registerOnlineScreens() {
  registry.online = { mount: mountOnline };
  registry.lobby = {
    mount: mountLobby,
    async canLeave() { if (internalNav || !S.active) return true; const ok = await confirmDialog(S.isHost ? '방을 닫고 나갈까요?' : '방에서 나갈까요?', { ok: '나가기' }); if (ok) N.leaveRoom(); return ok; },
  };
  registry.battle = {
    mount: mountBattle, playMode: true,
    async canLeave() {
      if (internalNav || registry.battle._finished?.() !== false) return true;
      const ok = await confirmDialog('지금 나가면 이번 판은 기권이 돼요. 나갈까요?', { ok: '기권하고 나가기' });
      if (ok) { registry.battle._forfeit?.(); N.leaveRoom(); }
      return ok;
    },
  };
  registry['battle-result'] = {
    mount: mountResult,
    async canLeave() { if (internalNav || !S.active) return true; const ok = await confirmDialog('방에서 나갈까요?', { ok: '나가기' }); if (ok) N.leaveRoom(); return ok; },
  };
  for (const [k, v] of Object.entries(registry)) registerScreen(k, v);
}
