// [소유: 엔진 팀] 유튜브: 공식 IFrame Player API(https://www.youtube.com/iframe_api) 만 사용.
// 다운로드·추출·광고 차단 없음. 시험할 때는 window.YT 를 흉내 낸 가짜를 먼저 넣으면 그대로 쓴다.

const ID_RE = /^[A-Za-z0-9_-]{11}$/;
/** 여러 형식의 주소에서 영상 ID(11자) 꺼내기. 못 찾으면 null */
export function parseYouTubeId(input) {
  const s = String(input ?? '').trim();
  if (!s) return null;
  if (ID_RE.test(s)) return s;
  let u;
  try { u = new URL(/^[a-z]+:\/\//i.test(s) ? s : 'https://' + s.replace(/^\/\//, '')); } catch { return null; }
  const host = u.hostname.replace(/^(www|m|music)\./, '').toLowerCase();
  const parts = u.pathname.split('/').filter(Boolean);
  let id = null;
  if (host === 'youtu.be') id = parts[0];
  else if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
    if (u.searchParams.get('v')) id = u.searchParams.get('v');
    else if (['embed', 'shorts', 'live', 'v', 'e'].includes(parts[0])) id = parts[1];
    else if (parts[0] === 'watch' && parts[1]) id = parts[1];
    else if (u.searchParams.get('vi')) id = u.searchParams.get('vi');
  }
  if (id) id = id.slice(0, 11);
  return id && ID_RE.test(id) ? id : null;
}

let apiPromise = null;
/** 공식 API 불러오기 → Promise<YT>. 15초 안에 준비되지 않으면 code 'api-timeout' */
export function loadYouTubeApi({ timeoutMs = 15000 } = {}) {
  if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    const timer = setTimeout(() => { apiPromise = null; const e = new Error('유튜브에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.'); e.code = 'api-timeout'; reject(e); }, timeoutMs);
    window.onYouTubeIframeAPIReady = () => { clearTimeout(timer); try { prev?.(); } catch {} resolve(window.YT); };
    if (!document.querySelector('script[data-yt-api]')) {
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api'; s.async = true; s.dataset.ytApi = '1';
      s.onerror = () => { clearTimeout(timer); apiPromise = null; s.remove(); const e = new Error('유튜브에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.'); e.code = 'api-load'; reject(e); };
      document.head.append(s);
    }
  });
  return apiPromise;
}

/** 오류 코드 → 쉬운 안내 */
export function youtubeErrorMessage(code) {
  if (location.protocol === 'file:') return '파일로 연 게임에서는 유튜브가 안 돼요. 웹 주소(https)로 열어 주세요.';
  switch (Number(code)) {
    case 2: return '영상 주소가 올바르지 않아요. 주소를 다시 확인해 주세요.';
    case 5: return '이 기기에서 영상을 재생하지 못했어요. 다른 영상을 골라 주세요.';
    case 100: return '영상을 찾을 수 없어요. 지워졌거나 비공개 영상이에요.';
    case 101: case 150: return '이 영상은 주인이 다른 곳에서 재생하지 못하게 막아 두었어요. 다른 영상을 골라 주세요.';
    case 153: return location.protocol === 'file:' ? '파일을 직접 열면 유튜브가 안 돼요. 게임실행.bat으로 열거나 웹 주소로 열어 주세요.' : '유튜브가 게임 주소를 확인하지 못했어요. 게임실행.bat(또는 웹 주소)으로 다시 열어 주세요.';
    default: return '영상을 재생하지 못했어요. 잠시 뒤 다시 해 주세요.';
  }
}

export function playerVars(extra = {}) {
  const v = { playsinline: 1, rel: 0, controls: 1, fs: 0, iv_load_policy: 3, disablekb: 1, enablejsapi: 1, ...extra };
  if (/^https?:$/.test(location.protocol)) v.origin = location.origin;
  return v;
}

/** 플레이어 만들기 → Promise<player> (onReady 뒤). events 의 onStateChange/onError 는 그대로 전달
 *  오류 153(Referer 없음)을 막기 위해 iframe을 직접 만들어 referrerpolicy를 src보다 먼저 지정한 뒤 YT.Player에 넘긴다. */
export async function createPlayer(el, videoId, { width = '100%', height = '100%', vars = {}, events = {}, readyTimeoutMs = 15000 } = {}) {
  if (!/^https?:$/.test(location.protocol)) {
    const e = new Error(youtubeErrorMessage(153)); e.code = 153; throw e;
  }
  const YT = await loadYouTubeApi();
  const iframe = document.createElement('iframe');
  iframe.referrerPolicy = 'strict-origin-when-cross-origin';
  iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
  iframe.allow = 'autoplay; encrypted-media; picture-in-picture';
  iframe.setAttribute('frameborder', '0');
  iframe.title = '유튜브 영상';
  iframe.style.width = typeof width === 'number' ? width + 'px' : width;
  iframe.style.height = typeof height === 'number' ? height + 'px' : height;
  if (el.id) iframe.id = el.id;
  const pv = playerVars(vars); pv.widget_referrer = location.href;
  const qs = new URLSearchParams(Object.entries(pv).map(([k, v]) => [k, String(v)])).toString();
  iframe.src = `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?${qs}`;
  el.replaceWith(iframe);
  return new Promise((resolve, reject) => {
    let done = false;
    const timer = setTimeout(() => { if (!done) { done = true; const e = new Error('유튜브 플레이어가 준비되지 않았어요. 잠시 뒤 다시 해 주세요.'); e.code = 'ready-timeout'; reject(e); } }, readyTimeoutMs);
    const player = new YT.Player(iframe, {
      events: {
        onReady: (e) => { if (!done) { done = true; clearTimeout(timer); resolve(player); } events.onReady?.(e); },
        onStateChange: (e) => events.onStateChange?.(e),
        onError: (e) => { events.onError?.(e); if (!done) { done = true; clearTimeout(timer); const err = new Error(youtubeErrorMessage(e.data)); err.code = e.data; reject(err); } },
      },
    });
  });
}

/** 영상 정보: {title, lengthSec, author}. 보이지 않는 작은 플레이어를 잠깐 띄워 getVideoData/getDuration 으로 읽는다. 실패하면 빈 값 */
export async function getVideoInfo(videoId, { timeoutMs = 10000 } = {}) {
  const box = document.createElement('div');
  Object.assign(box.style, { position: 'fixed', left: '-10000px', top: '0', width: '200px', height: '200px', opacity: '0', pointerEvents: 'none' });
  const host = document.createElement('div'); box.append(host); document.body.append(box);
  let player = null;
  try {
    player = await createPlayer(host, videoId, { width: 200, height: 200, vars: { mute: 1, autoplay: 0 }, readyTimeoutMs: timeoutMs });
    const t0 = performance.now(); let title = ''; let lengthSec = 0; let author = '';
    while (performance.now() - t0 < timeoutMs) {
      try {
        const d = player.getVideoData?.() || {}; title = d.title || title; author = d.author || author;
        lengthSec = Math.round(player.getDuration?.() || 0) || lengthSec;
      } catch {}
      if (title && lengthSec) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    return { title, lengthSec, author };
  } catch (e) {
    if (typeof e.code === 'number') throw e; // 임베드 금지 등은 알려 준다
    return { title: '', lengthSec: 0, author: '' };
  } finally {
    try { player?.destroy?.(); } catch {}
    box.remove();
  }
}
