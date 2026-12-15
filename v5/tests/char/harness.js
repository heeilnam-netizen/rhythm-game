// 캐릭터 팀 시험용 진입점: 실제 앱(main.js)을 그대로 띄우고, 시험에 필요한 모듈을 window.__ch 에 노출.
import '../../src/main.js';
import { go } from '../../src/core/router.js';
import { Profiles } from '../../src/data/profiles.js';
import { grantRewards } from '../../src/data/rewards.js';
import { createAvatar } from '../../src/char/avatar.js';
import { createMoodEngine } from '../../src/char/mood.js';
import { renderRewardSummary, renderCharacterPicker } from '../../src/char/components.js';
window.__ch = { go, Profiles, grantRewards, createAvatar, createMoodEngine, renderRewardSummary, renderCharacterPicker };
