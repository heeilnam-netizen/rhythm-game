// [소유: 엔진 팀] 엔진 설치: 'calibrate' 화면 등록 + 공개 API 모음
import { registerScreen } from '../core/router.js';
import { calibrateScreen } from './calibrate.js';
export { ORIGINAL_SONGS } from './songs.js';
export { startGame } from './game.js';
export { analyzeFile, measureTabAudio, TapTempo } from './analyze.js';
export { parseYouTubeId, getVideoInfo, loadYouTubeApi } from './youtube.js';

import { refreshChartConfig } from './chartconfig.js';
import { installUpdateCheck } from './update.js';
export function installEngine() {
  refreshChartConfig().catch(() => {});
  installUpdateCheck();
  registerScreen('calibrate', calibrateScreen);
}
