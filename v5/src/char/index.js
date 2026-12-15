// [소유: 캐릭터 팀] 화면 등록: 'shop', 'records', 'profile-edit'
import { registerScreen } from '../core/router.js';
import { shopScreen } from './shop.js';
import { recordsScreen, profileEditScreen } from './screens.js';
export { createAvatar } from './avatar.js';
export { createMoodEngine, moodForResult, MOOD_LABEL } from './mood.js';
export function installChar() {
  registerScreen('shop', shopScreen);
  registerScreen('records', recordsScreen);
  registerScreen('profile-edit', profileEditScreen);
}
