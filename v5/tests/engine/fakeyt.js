// 시험용 가짜 YouTube IFrame API (window.YT). 실제 유튜브는 이 컨테이너에서 막혀 있어서 공식 API 모양만 흉내 낸다.
// 설정: window.__FAKEYT = { duration, adSec, adMode:'otherId'|'time0', blockAutoplay, errorCode, interval(ms), startAt }
// 공식 API처럼 getCurrentTime()은 플레이어가 마지막으로 보낸 값(interval 마다 갱신)을 돌려준다(보간 없음).
export function installFakeYT() {
  const log = (window.__fakeytLog = []);
  class Player {
    constructor(el, o) {
      const cfg = { duration: 40, adSec: 0, adMode: 'otherId', blockAutoplay: false, errorCode: 0, interval: 250, startAt: 0, ...(window.__FAKEYT || {}) };
      this.cfg = cfg; this.o = o; this.videoId = o.videoId; this.events = o.events || {};
      const host = typeof el === 'string' ? document.getElementById(el) : el;
      const box = document.createElement('div');
      box.className = 'fake-yt'; box.style.cssText = 'width:100%;height:100%;background:#202020;color:#fff;display:flex;align-items:center;justify-content:center;position:relative;font:14px sans-serif';
      box.innerHTML = '<button class="fake-yt-play" style="font-size:22px;padding:10px 18px;border-radius:12px">▶</button><span class="fake-yt-st" style="position:absolute;left:6px;bottom:4px;font-size:11px;opacity:.7"></span>';
      host.replaceWith(box); this.box = box;
      this.state = -1; this.base = cfg.startAt; this.t0 = 0; this.playing = false; this.ad = cfg.adSec > 0; this.adLeft = cfg.adSec; this.reported = cfg.startAt; this.vol = 100;
      box.querySelector('.fake-yt-play').onclick = () => { log.push('user-click'); this._play(true); };
      window.__fakeyt = this;
      setTimeout(() => {
        this._set(5); this.events.onReady?.({ target: this });
        if (cfg.errorCode) setTimeout(() => this.events.onError?.({ target: this, data: cfg.errorCode }), 50);
      }, 30);
      this.timer = setInterval(() => this._tick(), cfg.interval);
    }
    _now() { return this.playing ? this.base + ((performance.now() - this.t0) / 1000) * (this.ad ? 1 : this.rate || 1) : this.base; }
    _set(s) { if (this.state === s) return; this.state = s; this.box.querySelector('.fake-yt-st').textContent = 'state ' + s + (this.ad ? ' (ad)' : ''); this.events.onStateChange?.({ target: this, data: s }); }
    _play(user) {
      if (this.cfg.errorCode) return;
      if (this.cfg.blockAutoplay && !user) { log.push('blocked'); this._set(-1); return; }
      if (this.playing) return;
      this.playing = true; this.t0 = performance.now(); this._set(this.ad ? 1 : 3);
      if (!this.ad) setTimeout(() => { if (this.playing) { this.base = this._now(); this.t0 = performance.now(); this._set(1); } }, 80);
    }
    _tick() {
      if (!this.playing) return;
      if (this.ad) { const a = this._now(); if (a - this.cfg.startAt >= this.adLeft) { this.ad = false; this.base = 0; this.t0 = performance.now(); this.reported = 0; this._set(1); } return; }
      const t = this._now();
      if (t >= this.cfg.duration) { this.base = this.cfg.duration; this.playing = false; this.reported = this.cfg.duration; this._set(0); return; }
      this.reported = t;
    }
    playVideo() { log.push('playVideo'); this._play(false); }
    pauseVideo() { log.push('pauseVideo'); if (!this.playing) return; this.base = this._now(); this.reported = this.ad ? this.reported : this.base; this.playing = false; this._set(2); }
    seekTo(s) { log.push('seekTo:' + s); this.base = s; this.t0 = performance.now(); this.reported = s; }
    getCurrentTime() { return this.ad && this.cfg.adMode === 'time0' ? 0 : this.ad ? this._now() : this.reported; }
    getPlayerState() { return this.state; }
    getDuration() { return this.ad ? 15 : this.cfg.duration; }
    getVideoData() { return { video_id: this.ad && this.cfg.adMode === 'otherId' ? 'ADVIDEO0001' : this.videoId, title: this.ad ? 'AD' : 'Fake Song', author: 'Tester' }; }
    setVolume(v) { this.vol = v; } mute() {} unMute() {}
    // 재생 속도(?ratefail=1 이면 속도 바꾸기를 거부하는 영상처럼)
    setPlaybackRate(r) { if (new URLSearchParams(location.search).get('ratefail')) return; this.base = this._now(); this.t0 = performance.now(); this.rate = r; }
    getPlaybackRate() { return this.rate || 1; }
    getIframe() { return this.box; }
    destroy() { clearInterval(this.timer); this.box.remove(); }
    // 시험 도구용: 사용자가 플레이어에서 직접 멈춤/재생
    userPause() { this.pauseVideo(); }
  }
  window.YT = { Player, PlayerState: { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 } };
}
