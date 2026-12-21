// [소유: UI 팀] 화면 등록과 첫 화면 결정.
import { registerScreen, hasScreen, go } from '../core/router.js';
import { h } from '../core/dom.js';
import { Profiles } from './common.js';
import { installShell } from './shell.js';
import { welcomeScreen } from './welcome.js';
import { profilesScreen } from './profiles.js';
import { homeScreen } from './home.js';
import { songsScreen } from './songs.js';
import { mysongScreen } from './mysong.js';
import { playScreen } from './play.js';
import { resultScreen } from './result.js';
import { settingsScreen } from './settings.js';
import { icon } from './icons.js';
import { installRequestServer } from './reqserve.js';

// 다른 팀 화면이 아직 없을 때만 쓰는 임시 화면(콘솔 오류 없이 "준비 중")
const PLACEHOLDER = { shop: '꾸미기', records: '기록', online: '온라인 대결', 'profile-edit': '아이디 관리', calibrate: '소리 맞추기' };

export function installUI() {
  registerScreen('welcome', welcomeScreen);
  registerScreen('profiles', profilesScreen);
  registerScreen('home', homeScreen);
  registerScreen('songs', songsScreen);
  registerScreen('mysong', mysongScreen);
  registerScreen('play', playScreen);
  registerScreen('result', resultScreen);
  registerScreen('settings', settingsScreen);
  for (const [name, title] of Object.entries(PLACEHOLDER)) {
    if (hasScreen(name)) continue;
    registerScreen(name, { mount(el) {
      el.append(h('div', { class: 'ui-page ui-center' }, h('div', { class: 'card ui-msg-card' },
        h('h2', null, title), h('p', { class: 'ui-dim' }, '곧 열려요!'),
        h('button', { type: 'button', class: 'btn btn-primary', onclick: () => go('home') }, icon('back'), '처음으로'))));
    } });
  }
  installShell();
  installRequestServer();
}

function roomFromHash() {
  const m = /[#&]room=([A-Za-z0-9_-]{3,32})/.exec(location.hash || '');
  return m ? m[1] : null;
}

export function firstScreen() {
  let list = [];
  try { list = Profiles.list() || []; } catch (e) { console.error(e); }
  const room = roomFromHash();
  const after = room && hasScreen('online') ? ['online', { room }] : null;
  if (!list.length) return ['welcome', { next: after }];
  if (!Profiles.current()) return ['profiles', {}];
  return after || ['home', {}];
}
