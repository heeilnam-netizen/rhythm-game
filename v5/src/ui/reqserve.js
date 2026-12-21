// [소유: UI 팀] 휴대폰 분석 신청 — 집 PC(관리자 + 실행기)에서 받는 쪽을 켜고, 새 기기 허락 창을 띄움.
import { h } from '../core/dom.js';
import { current, modal, toast } from '../core/router.js';
import { bus } from '../core/bus.js';
import * as Analyze from '../engine/analyze.js';
import * as YtLib from '../engine/ytlibrary.js';
import * as Req from '../online/requests.js';
import { DEVICE_LABEL } from '../online/scores.js';
import { hasLauncher } from './compare.js';

const playing = () => current()?.name === 'play';
let asking = false; const later = new Set();

/** 처음 보는 기기: 게임 중이 아니면 바로 묻고, 게임 중이면 끝난 뒤에 */
function askDevice(job) {
  if (playing() || asking) { later.add(job.pubkey); return; }
  const d = Req.devices()[job.pubkey]; if (!d || d.state !== 'wait') return;
  asking = true;
  modal({
    title: '새 기기에서 분석 신청',
    body: h('div', null,
      h('p', null, h('b', null, job.name || '이름 모름'), ` (${DEVICE_LABEL[job.dev] || '기기 모름'})에서 처음으로 분석을 신청했어요.`),
      h('p', { class: 'ui-dim' }, '곡: ' + job.title),
      h('p', { class: 'ui-hint' }, '허락하면 이 기기의 신청은 다음부터 자동으로 분석해요. 설정 → 관리자 → 휴대폰 분석 신청에서 바꿀 수 있어요.')),
    actions: [{ label: '나중에', kind: 'ghost', value: 'later' }, { label: '거절', kind: 'ghost', value: 'deny' }, { label: '허락', kind: 'primary', value: 'allow' }],
    onClose: (v) => {
      asking = false;
      if (v === 'allow' || v === 'deny') { Req.setDevice(job.pubkey, v); toast(v === 'allow' ? '허락했어요. 곧 분석을 시작해요.' : '거절했어요.', { kind: v === 'allow' ? 'good' : 'info' }); }
      next();
    },
  });
}
function next() {
  const dv = Req.devices();
  for (const pk of later) { later.delete(pk); const job = Req.recentJobs().find((j) => j.pubkey === pk); if (job && dv[pk]?.state === 'wait') { askDevice(job); return; } }
}

/** 관리자이고 이 PC 에 실행기가 켜져 있으면 신청 받기 시작 */
export async function maybeStartRequestServer() {
  if (Req.serverRunning() || !YtLib.isAdmin() || !Req.serveEnabled()) return false;
  if (!(await hasLauncher())) return false;
  Req.startRequestServer({
    analyze: (videoId, o) => Analyze.analyzeYouTubeByMode(videoId, 'ai', o),
    save: async (song) => {
      const saved = await YtLib.saveYtSong(song);
      if (saved?.ghSync && !saved.ghSync.ok) throw new Error('모두의 목록에 올리지 못했어요: ' + (saved.ghSync.error || ''));
      toast(`분석 신청한 곡 "${song.title}"을(를) 목록에 올렸어요.`, { kind: 'good', ms: 4000 });
      return saved;
    },
    has: async (videoId) => (await YtLib.loadYtLibrary()).some((s) => s.videoId === videoId && s.packedEnv),
    busy: playing,
    onNewDevice: askDevice,
    announce: (pk) => YtLib.setSharedReqKey(pk).catch(() => {}),
  });
  // 예전에 묻다 만 기기
  setTimeout(() => { for (const [pk, d] of Object.entries(Req.devices())) if (d.state === 'wait') later.add(pk); next(); }, 8000);
  return true;
}

export function installRequestServer() {
  setTimeout(() => maybeStartRequestServer().catch(() => {}), 4000);
  bus.on('screen:changed', () => { if (!playing()) setTimeout(next, 800); });
}
