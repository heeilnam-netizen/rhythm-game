import { scanYouTubeAudio } from '../../src/engine/analyze.js';
import { buildCustomChart, detectMusicSpans } from '../../src/engine/chart.js';
import { synthLive } from './synth.mjs';
window.T = { scanYouTubeAudio, buildCustomChart, detectMusicSpans, synthLive };
