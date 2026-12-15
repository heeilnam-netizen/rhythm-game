// [소유: 온라인 팀] 전송 계층: Trystero(WebRTC P2P, Nostr 시그널링) 위의 얇은 추상화.
// 다른 전송(LAN, Firebase)으로 갈아끼울 수 있게 send/onMessage/onPeer* 만 바깥에 보인다.
import { joinRoom } from 'trystero';
import { storage } from '../core/storage.js';

export const APP_ID = 'keyboard-rhythm-game.v5/duel';
const SALT = ':kbrg5-duel';

/** 연결 설정: ?relay=ws://a,ws://b (시험용) > 저장된 고급 설정 > 기본(공개 Nostr relay 여러 개) */
export function getNetConfig() {
  const adv = storage.get('online-advanced', {}) || {};
  const q = new URLSearchParams(location.search);
  let relays = null;
  if (q.get('relay')) relays = q.get('relay').split(',').map((s) => s.trim()).filter(Boolean);
  else if (Array.isArray(adv.relays) && adv.relays.length) relays = adv.relays;
  const turn = adv.turn && adv.turn.urls ? [{ urls: String(adv.turn.urls).split(/[\s,]+/).filter(Boolean), username: adv.turn.username || undefined, credential: adv.turn.credential || undefined }] : null;
  const noStun = q.get('stun') === '0';
  return { relays, turn, noStun };
}
export function saveAdvanced(adv) { storage.set('online-advanced', adv); }
export function loadAdvanced() { return storage.get('online-advanced', {}) || {}; }

const DEFAULT_STUN = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export function createTransport(code, handlers = {}) {
  const cfg = getNetConfig();
  const conf = { appId: APP_ID, password: code + SALT, relayConfig: { warnOnRelayFailure: false } };
  if (cfg.relays) conf.relayConfig.urls = cfg.relays;
  if (cfg.turn) conf.turnConfig = cfg.turn;
  conf.rtcConfig = cfg.noStun ? { iceServers: [] } : { iceServers: DEFAULT_STUN };
  const room = joinRoom(conf, 'duel-' + code);
  const [send, onMsg] = (() => { const a = room.makeAction('m'); return [a.send, a.onMessage]; })();
  const peers = new Set();
  room.onPeerJoin(({ peerId }) => { peers.add(peerId); handlers.onPeerJoin?.(peerId); });
  room.onPeerLeave(({ peerId }) => { peers.delete(peerId); handlers.onPeerLeave?.(peerId); });
  room.onError((e) => handlers.onError?.(e));
  onMsg((data, ctx) => { if (data && typeof data === 'object' && typeof data.t === 'string') handlers.onMessage?.(data, ctx.peerId); });
  let left = false;
  return {
    turnConfigured: !!cfg.turn,
    send(msg, peerId) { if (left) return; send(msg, peerId ? { target: peerId } : undefined).catch(() => {}); },
    peers: () => [...peers],
    leave() { if (left) return; left = true; try { room.leave(); } catch {} },
  };
}
