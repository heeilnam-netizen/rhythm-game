// 엔진 단독 시험 하네스(out/engine/harness.html). src/main.js 는 건드리지 않는다.
// 주소: harness.html?song=neon&diff=normal&keys=7&speed=2&avatar=1&fakeyt=1&yt=VIDEOID&bpm=120&fb=0.3&len=40&calibrate=1
import { startGame } from '../../src/engine/game.js';
import { ORIGINAL_SONGS } from '../../src/engine/songs.js';
import * as Analyze from '../../src/engine/analyze.js';
import * as YTmod from '../../src/engine/youtube.js';
import { calibrateScreen } from '../../src/engine/calibrate.js';
import { installFakeYT } from './fakeyt.js';
import { Profiles } from '../../src/data/profiles.js';

const q = new URLSearchParams(location.search);
if (q.get('fakeyt')) installFakeYT();
const H = (window.__H = { events: [], states: [], results: [], quits: 0, game: null, ctrl: null, Analyze, YT: YTmod, ORIGINAL_SONGS });
const root = document.getElementById('screenRoot');

function settings() {
  return { keys: +(q.get('keys') || 7), speed: +(q.get('speed') || 2), audioOffsetMs: +(q.get('offset') || 0), visualOffsetMs: 0, volume: +(q.get('vol') || 0.6), sfx: q.get('sfx') !== '0', effects: q.get('fx') !== '0', laneCover: +(q.get('cover') || 0) };
}
H.start = (extra = {}) => {
  H.ctrl?.quit();
  const el = document.createElement('div'); el.className = 'ui-play-root'; el.style.cssText = 'flex:1;min-height:0;display:flex;flex-direction:column;position:relative';
  root.replaceChildren(el);
  let song;
  if (extra.song) song = extra.song;
  else if (q.get('yt')) song = { type: 'youtube', videoId: q.get('yt'), title: '가짜 유튜브', bpm: +(q.get('bpm') || 120), firstBeat: +(q.get('fb') || 0.3), lengthSec: +(q.get('len') || 40) };
  else song = { type: 'original', id: q.get('song') || 'neon' };
  H.ctrl = startGame(el, {
    song, difficulty: extra.difficulty || q.get('diff') || 'normal', settings: { ...settings(), ...(extra.settings || {}) },
    avatar: q.get('avatar') === '0' ? null : { character: q.get('char') || 'ari', equip: {}, adjust: {} },
    playId: 'test-' + Date.now(),
    onJudge: (ev) => H.events.push(ev), onState: (s) => H.states.push(s), onFinish: (r) => H.results.push(r), onQuit: () => H.quits++,
    autoPause: extra.autoPause ?? true, online: extra.online, allowPause: extra.allowPause, holdStart: extra.holdStart,
    startAtEpochMs: extra.startAtEpochMs, clockOffsetMs: extra.clockOffsetMs, practice: extra.practice,
    sideSlot: q.get('slot') ? (s) => { s.innerHTML = '<div style="padding:8px;border:1px solid #fff3;border-radius:10px">상대: 테스트<br>점수 123,456</div>'; } : undefined,
    debugHook: (g) => { H.game = g; },
  });
  return true;
};
if (q.get('calibrate')) {
  if (!Profiles.current?.()) { try { Profiles.create({ name: '시험', character: 'ari' }); } catch (e) { console.warn(e); } }
  const el = document.createElement('section'); el.className = 'screen screen-calibrate'; root.replaceChildren(el);
  H.cleanup = calibrateScreen.mount(el, {});
} else if (!q.get('manual')) H.start();
