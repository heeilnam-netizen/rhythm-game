// 진입점. 각 팀의 install()을 호출한 뒤 첫 화면으로 간다. (소유: 리드. 팀은 수정하지 말 것)
import { installUI, firstScreen } from './ui/index.js';
import { installEngine } from './engine/index.js';
import { installOnline } from './online/index.js';
import { installChar } from './char/index.js';
import { installData } from './data/index.js';
import { go } from './core/router.js';

async function boot() {
  installData();
  installChar();
  installEngine();
  installOnline();
  installUI();
  const [name, params] = firstScreen();
  await go(name, params, { replace: true });
}
window.addEventListener('DOMContentLoaded', () => boot().catch((e) => { console.error(e); document.body.append('시작 중 오류: ' + e.message); }));
