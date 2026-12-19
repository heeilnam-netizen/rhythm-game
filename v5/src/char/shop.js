// [소유: 캐릭터 팀] 'shop' 화면: 꾸미기 상점·옷장·위치 조정.
import { h } from '../core/dom.js';
import { bus } from '../core/bus.js';
import { go, toast, confirmDialog } from '../core/router.js';
import { Profiles } from '../data/profiles.js';
import { SLOTS, ITEMS, ITEM_BY_ID, OPTIONAL_SLOTS, DEFAULT_EQUIP, ADJUSTABLE_SLOTS, itemsOf } from './catalog.js';
import { createAvatar, charUrl, itemUrl } from './avatar.js';
import { itemIconSVG } from './art.js';
import { laneArt, LANE_THEMES, LANE_BASE_BG } from './lanes.js';

const MOOD_BTNS = [['hype', '신남'], ['happy', '웃음'], ['basic', '기본'], ['worry', '걱정'], ['cry', '울음']];
const ZERO = { x: 0, y: 0, s: 1, r: 0 };

// 건반 배경 미리보기: 실제 노트판처럼 줄·노트·판정선을 얹어 보여 줌
function laneDemo(it, big) {
  const art = laneArt(it.theme); const line = LANE_THEMES[it.theme]?.line || '34,211,238';
  const n = 5; const kind = ['w', 'b', 'c', 'b', 'w'];
  const notes = big ? [[0, 12], [2, 24], [1, 38], [4, 50], [3, 63], [0, 74]] : [[0, 18], [2, 38], [3, 58]];
  return h('div', { class: 'ch-lanedemo' + (big ? ' is-big' : ''), style: { background: LANE_BASE_BG } },
    art ? h('div', { class: 'ch-lanedemo-bg', style: { backgroundImage: `url("${art}")` } }) : null,
    ...Array.from({ length: n - 1 }, (_, i) => h('i', { class: 'ch-ld-sep', style: { left: `${(i + 1) * 100 / n}%` } })),
    ...notes.map(([l, y]) => h('i', { class: 'ch-ld-note is-' + kind[l], style: { left: `${l * 100 / n + 1.4}%`, width: `${100 / n - 2.8}%`, top: `${y}%` } })),
    h('i', { class: 'ch-ld-line', style: { background: `rgb(${line})`, boxShadow: `0 0 8px rgb(${line})` } }));
}

export const shopScreen = {
  tab: 'shop',
  mount(el, params = {}) {
    const p0 = Profiles.current();
    if (!p0) { go('profiles', {}, { replace: true }); return; }
    let slot = SLOTS.some((s) => s.id === params.slot) ? params.slot : 'outfit';
    let sel = null;           // 입어 보는 아이템 id
    let mood = 'happy';
    let draft = null;         // 위치 조정 중인 값 {itemId, a}
    const prof = () => Profiles.current();

    const preview = h('div', { class: 'ch-preview' });
    const lanePrev = h('div', { class: 'ch-laneprev', hidden: true });
    const tryBar = h('div', { class: 'ch-try', hidden: true });
    const moodBar = h('div', { class: 'ch-moodbar', role: 'group', 'aria-label': '표정 미리 보기' });
    const wallet = h('span', { class: 'ch-wallet' });
    const tabs = h('div', { class: 'ch-tabs', role: 'tablist', 'aria-label': '꾸미기 종류' });
    const grid = h('div', { class: 'ch-grid', role: 'tabpanel' });
    const adjBox = h('div', { class: 'ch-adjust', hidden: true });
    const msg = h('p', { class: 'ch-msg', role: 'status', 'aria-live': 'polite' });

    el.append(h('div', { class: 'ch-shop' },
      h('div', { class: 'ch-shop-left' }, preview, tryBar, moodBar),
      h('div', { class: 'ch-shop-right' },
        h('div', { class: 'ch-shop-head' }, h('h1', null, '꾸미기'), wallet),
        tabs, msg, adjBox, grid)));

    const av = createAvatar(preview, { character: p0.character, equip: p0.equip, adjust: p0.adjust, view: 'card', mood });
    preview.append(lanePrev);

    for (const [m, label] of MOOD_BTNS) moodBar.append(h('button', { type: 'button', class: 'btn btn-ghost btn-sm', 'data-mood': m, onclick: () => { mood = m; av.setMood(m); syncMood(); } }, label));
    function syncMood() { moodBar.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mood === mood))); }
    syncMood();

    function previewEquip(p) {
      const eq = { ...p.equip };
      if (sel) eq[ITEM_BY_ID[sel].slot] = sel;
      return eq;
    }
    function adjustOf(p) { const a = { ...p.adjust }; if (draft) a[draft.itemId] = draft.a; return a; }
    // 지금 탭에서 위치 조정할 아이템(입어 보는 것 우선)
    function adjTarget(p) {
      if (!ADJUSTABLE_SLOTS.includes(slot)) return null;
      const id = sel && ITEM_BY_ID[sel].slot === slot ? sel : p.equip[slot];
      return id || null;
    }
    function setMsg(t, kind) { msg.textContent = t || ''; msg.className = 'ch-msg' + (kind ? ' is-' + kind : ''); }

    function render() {
      const p = prof(); if (!p) return;
      wallet.replaceChildren(h('span', { class: 'ch-star', 'aria-hidden': 'true' }, '★'), `${p.stars.toLocaleString('ko-KR')}`);
      wallet.setAttribute('aria-label', `가진 별 ${p.stars}개`);
      // 탭
      tabs.replaceChildren(...SLOTS.map((s) => {
        const own = itemsOf(s.id).filter((i) => p.owned.includes(i.id) && i.price > 0).length;
        const b = h('button', { type: 'button', class: 'ch-tab', role: 'tab', 'aria-selected': String(s.id === slot), 'data-slot': s.id, onclick: () => { slot = s.id; sel = null; draft = null; setMsg(''); render(); } }, s.short, own ? h('small', null, own) : null);
        return b;
      }));
      // 카드
      grid.replaceChildren(...itemsOf(slot).map((it) => card(p, it)));
      // 미리보기
      const target = adjTarget(p);
      av.update({ character: p.character, equip: previewEquip(p), adjust: adjustOf(p), editing: target, onAdjust: (a) => { draft = { itemId: target, a }; syncSliders(); } });
      const isLane = slot === 'lane';
      lanePrev.hidden = !isLane; moodBar.hidden = isLane;
      if (isLane) lanePrev.replaceChildren(laneDemo(ITEM_BY_ID[previewEquip(p).lane], true));
      // 입어 보는 중 표시
      if (sel && !p.owned.includes(sel)) {
        const it = ITEM_BY_ID[sel]; const short = it.price - p.stars;
        tryBar.hidden = false;
        tryBar.replaceChildren(h('span', null, `${it.slot === 'lane' ? '미리 보는 중' : '입어 보는 중'}: ${it.name}`),
          h('button', { type: 'button', class: 'btn btn-primary btn-sm', disabled: short > 0 || null, onclick: () => buy(it) }, short > 0 ? `별 ${short} 부족` : `★${it.price} 사기`),
          h('button', { type: 'button', class: 'btn btn-ghost btn-sm', 'aria-label': '입어 보기 그만', onclick: () => { sel = null; draft = null; render(); } }, '✕'));
      } else tryBar.hidden = true;
      renderAdjust(p, target);
    }

    function thumb(p, it) {
      const t = h('div', { class: 'ch-thumb', 'aria-hidden': 'true' });
      if (it.slot === 'outfit') t.append(h('img', { class: 'ch-thumb-img', alt: '', src: charUrl(`${p.character}-${it.variant}-neutral`) }));
      else if (it.slot === 'lane') t.append(laneDemo(it));
      else if (it.photo || it.shop) t.append(h('img', { class: 'ch-thumb-img' + (it.slot === 'bg' ? ' ch-thumb-cover' : ''), alt: '', loading: 'lazy', src: itemUrl(it.photo || it.shop) }));
      else t.innerHTML = itemIconSVG(it);
      return t;
    }
    function card(p, it) {
      const owned = p.owned.includes(it.id);
      const on = p.equip[it.slot] === it.id;
      const short = it.price - p.stars;
      let btn;
      if (on) {
        btn = OPTIONAL_SLOTS.includes(it.slot)
          ? h('button', { type: 'button', class: 'btn btn-ghost', onclick: (e) => { e.stopPropagation(); equip(it.slot, null); } }, '빼기')
          : it.id === DEFAULT_EQUIP[it.slot] ? h('button', { type: 'button', class: 'btn btn-ghost', disabled: true }, it.slot === 'lane' ? '쓰고 있어요' : '입고 있어요')
            : h('button', { type: 'button', class: 'btn btn-ghost', onclick: (e) => { e.stopPropagation(); equip(it.slot, DEFAULT_EQUIP[it.slot]); } }, '기본으로');
      } else if (owned) btn = h('button', { type: 'button', class: 'btn btn-primary', onclick: (e) => { e.stopPropagation(); equip(it.slot, it.id); } }, it.slot === 'outfit' ? '입기' : '쓰기');
      else btn = h('button', { type: 'button', class: 'btn btn-primary', disabled: short > 0 || null, 'aria-label': `${it.name} 별 ${it.price}개에 사기`, onclick: (e) => { e.stopPropagation(); buy(it); } }, `★${it.price} 사기`);
      const c = h('div', { class: 'ch-card' + (on ? ' is-on' : '') + (sel === it.id ? ' is-sel' : ''), 'data-item': it.id, tabindex: '0', role: 'button', 'aria-label': `${it.name} ${it.slot === 'lane' ? '미리 보기' : '입어 보기'}`, onclick: () => tryOn(it), onkeydown: (e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); tryOn(it); } } },
        thumb(p, it),
        h('div', { class: 'ch-card-name' }, it.name),
        h('div', { class: 'ch-card-desc' }, it.desc),
        h('div', { class: 'ch-card-foot' },
          on ? h('span', { class: 'ch-state ch-state-on' }, it.slot === 'lane' ? '사용 중' : '착용 중') : owned ? h('span', { class: 'ch-state ch-state-own' }, it.price ? '가지고 있음' : '기본') : h('span', { class: 'ch-price' + (short > 0 ? ' is-short' : '') }, `★ ${it.price}`)),
        !owned && short > 0 ? h('div', { class: 'ch-need' }, `별 ${short}개 더 모으면 살 수 있어요`) : null,
        btn);
      return c;
    }
    function tryOn(it) {
      const p = prof();
      sel = p.equip[it.slot] === it.id ? null : it.id; draft = null; setMsg('');
      render();
    }
    function equip(s, id) {
      Profiles.update((p) => { p.equip[s] = id; });
      sel = null; draft = null; setMsg(id ? `${ITEM_BY_ID[id].name}${ITEM_BY_ID[id].slot === 'outfit' ? '을(를) 입었어요.' : '을(를) 골랐어요.'}` : '뺐어요.', 'ok');
      render();
    }
    async function buy(it) {
      const p = prof();
      if (p.owned.includes(it.id)) return;
      const price = it.price; // 확인 창이 떠 있는 동안 관리자 가격이 바뀌어도 본 가격으로
      if (p.stars < it.price) { setMsg(`별이 ${it.price - p.stars}개 부족해요.`, 'err'); return; }
      const ok = await confirmDialog(`${it.name}을(를) 별 ${it.price}개로 살까요?\n남는 별: ${p.stars - it.price}개`, { ok: '살래요', cancel: '아니요', title: '사기' });
      if (!ok) return;
      let done = false;
      Profiles.update((q) => { if (q.stars >= price && !q.owned.includes(it.id)) { q.stars -= price; q.owned.push(it.id); q.equip[it.slot] = it.id; done = true; } });
      if (done) { toast(`${it.name}을(를) 샀어요!`, { kind: 'ok' }); setMsg(`${it.name}을(를) 샀고 바로 ${it.slot === 'lane' ? '적용' : '착용'}했어요.`, 'ok'); sel = null; }
      render();
    }

    // ── 위치 조정 패널
    let sliders = null;
    function renderAdjust(p, target) {
      if (!target) { adjBox.hidden = true; sliders = null; return; }
      const it = ITEM_BY_ID[target];
      const a = draft?.itemId === target ? draft.a : { ...ZERO, ...(p.adjust[target] || {}) };
      const owned = p.owned.includes(target);
      const mk = (key, label, min, max, step, fmt) => {
        const out = h('output', null, fmt(a[key]));
        const inp = h('input', { type: 'range', min, max, step, value: a[key], 'aria-label': `${it.name} ${label}`, 'data-k': key });
        inp.addEventListener('input', () => { const cur = { ...ZERO, ...(draft?.itemId === target ? draft.a : (prof().adjust[target] || {})) }; cur[key] = +inp.value; draft = { itemId: target, a: cur }; out.textContent = fmt(cur[key]); av.update({ adjust: adjustOf(prof()), editing: target, onAdjust: (v) => { draft = { itemId: target, a: v }; syncSliders(); } }); });
        return { row: h('label', { class: 'ch-slider' }, h('span', null, label), inp, out), inp, out, key, fmt };
      };
      sliders = [
        mk('x', '좌우', -1.5, 1.5, 0.01, (v) => (v * 100).toFixed(0)),
        mk('y', '위아래', -1.5, 1.5, 0.01, (v) => (v * 100).toFixed(0)),
        mk('s', '크기', 0.4, 2.5, 0.01, (v) => Math.round(v * 100) + '%'),
        mk('r', '회전', -180, 180, 1, (v) => Math.round(v) + '°'),
      ];
      const changed = !!draft && draft.itemId === target;
      adjBox.hidden = false;
      adjBox.replaceChildren(
        h('h2', null, `위치 조정: ${it.name}`),
        h('p', null, '미리보기에서 끌어서 옮기고, 두 손가락(마우스는 휠)으로 크기를 바꿔요. 이 아이디에만 저장돼요.'),
        ...sliders.map((s) => s.row),
        h('div', { class: 'ch-adjust-actions' },
          h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { draft = { itemId: target, a: { ...ZERO } }; render(); } }, '처음 위치로'),
          h('button', { type: 'button', class: 'btn btn-primary', id: 'chAdjSave', disabled: !owned || null, onclick: () => saveAdj(target) }, owned ? (changed ? '위치 저장' : '저장됨') : '사면 저장돼요')));
    }
    function syncSliders() {
      if (!sliders || !draft) return;
      for (const s of sliders) { s.inp.value = draft.a[s.key]; s.out.textContent = s.fmt(draft.a[s.key]); }
      const b = adjBox.querySelector('#chAdjSave'); if (b && !b.disabled) b.textContent = '위치 저장';
    }
    function saveAdj(target) {
      if (!draft || draft.itemId !== target) return;
      const a = draft.a;
      Profiles.update((p) => { if (a.x === 0 && a.y === 0 && a.s === 1 && a.r === 0) delete p.adjust[target]; else p.adjust[target] = { ...a }; });
      draft = null; setMsg('위치를 저장했어요.', 'ok'); render();
    }

    const off = bus.on('profile:changed', (p) => { if (!p) go('profiles', {}, { replace: true }); });
    render();
    if (p0.hairRefund > 0) {
      setMsg(`머리 색 판매가 끝나서, 샀던 머리 색 값 별 ${p0.hairRefund.toLocaleString('ko-KR')}개를 돌려드렸어요.`, 'ok');
      Profiles.update((q) => { q.hairRefund = 0; });
    }
    return () => { off(); av.destroy(); };
  },
  // 저장 안 한 위치 조정이 있으면 확인
  canLeave: undefined,
};
