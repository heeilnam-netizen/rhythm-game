# v5 개발 약속 (4개 팀 공통) — 반드시 지킬 것

## 0. 목표와 결정
- v4(`/home/user/game/game.html`, 읽기용 `/tmp/claude-0/s/991681933278/scratchpad/game_stripped.html`)를 **전면 재설계**. 살릴 것만 옮겨 온다: 판정 경계(±45/90/145ms), 오리지널 3곡 합성 음악·채보, 캐릭터 이미지, 보상 공식 골격.
- 점검 보고서: `/home/user/game/reports/종합보고서.md` 와 `ui.md`, `gameplay.md`, `online.md`, `progression.md`. 지적된 문제를 v5에서 **모두** 해결하는 것이 목표. 요구사항 원문: `/home/user/game/요구사항.md`.
- 제목: "건반 리듬게임". 대상: 한국 가족(부모 + 초등~10대). 문구는 짧은 해요체, 한 화면 한 메시지. 개발자용 진단 문구·Muse 잔재 금지. 용어: BPM은 "빠르기(BPM)", 박자 두드리기는 "두드리기", 브라우저 탭 소리 공유는 "화면 소리 공유".
- **배포 모델**: `dist/index.html` 한 파일을 https 정적 호스팅(GitHub Pages 등)에 올려 쓰는 것이 기본. 보조로 Windows 실행 파일(launcher)로 `http://localhost`에서도 동작. `file://`로 열면 유튜브가 안 된다는 안내만 1줄.
- **온라인**: 자체 서버 없음. Trystero(WebRTC P2P, 공개 Nostr 시그널링 기본) — online.md 4-3 설계. 같은 방 2명(1:1). 집 밖에서도 링크/방 코드로 접속.
- **유튜브**: 공식 IFrame Player API(`https://www.youtube.com/iframe_api`, `YT.Player`)만 사용. 다운로드·추출·광고 차단·우회 금지(기존 결정 유지). BPM 자동 측정은 "화면 소리 공유"(getDisplayMedia 오디오)로 재생 중 소리만 분석.
- 캐릭터: 오리지널 가상의 성인 K팝 아이돌 6명. 실존 인물 닮게 금지, 노출 없는 의상.

## 1. 폴더와 소유권 (자기 폴더 밖 파일은 수정 금지. 필요하면 리드에게 보고서로 요청)
| 팀 | 소유 |
|---|---|
| UI 팀 | `src/ui/**`, `src/core/router.js`, `src/styles/00-base.css`, `src/styles/10-ui.css`, `src/index.html`(마크업 골격만) |
| 엔진 팀 | `src/engine/**`, `src/styles/20-engine.css` |
| 온라인 팀 | `src/online/**`, `src/styles/30-online.css`, `launcher/**`(새로 만들기), `deploy/**` |
| 캐릭터 팀 | `src/char/**`, `src/data/**`, `src/styles/40-char.css`, `assets/**`, `tools/assets/**` |
| 리드 | `src/main.js`, `src/core/{bus,dom,assets,storage}.js`, `build.mjs`, `CONTRACT.md` |
- 테스트는 `tests/<팀>/`에, 스크린샷은 `tests/<팀>/shots/`에. 보고서는 `tests/<팀>/REPORT.md`.
- 빌드: **팀마다 출력 폴더를 따로** 쓸 것: `cd /home/user/game/v5 && node build.mjs --dev --out=out/<팀>` → `out/<팀>/index.html`. 서빙: `node tools/serve.mjs <port> out/<팀>`. (`dist/`는 리드 전용) 포트: UI 9201, 엔진 9202, 온라인 9203(+9213), 캐릭터 9204.
- **여러 팀이 같은 저장소에서 동시에 작업한다.** git commit은 자기 폴더 파일만 `git add <경로>`로 골라서. `git add -A`, `git checkout .`, `git stash`, `git reset` 금지. 다른 팀 파일이 빌드를 깨면 그 팀 파일을 고치지 말고 REPORT.md에 적고, 필요하면 자기 테스트에서만 임시로 우회.
- CSS 클래스는 팀 접두사: `ui-`, `en-`, `on-`, `ch-` (공통 `.btn`, `.btn-primary`, `.btn-ghost`, `.card`, `.modal*`, `.toast*` 는 UI 팀이 00-base.css에 정의).
- 외부 라이브러리: npm 패키지를 import 하면 esbuild가 묶는다(이미 설치: trystero). 추가 설치가 필요하면 `npm i <pkg>` 후 보고. CDN `<script>` 금지(유튜브 iframe_api 하나만 예외).

## 2. 모듈 인터페이스 (이름·시그니처를 바꾸지 말 것. 확장은 선택 필드로)

### core (리드/UI)
- `bus.on/off/emit(name, data)` 이벤트: `profile:changed`(profile), `screen:changed`({name,params}), `settings:changed`(settings), `reward:granted`(reward)
- `router`: `registerScreen(name, {mount(el, params) → cleanup?, canLeave?() → Promise<bool>, playMode?: bool})`, `go(name, params, {replace})`, `back(fallback)`, `current()`, `toast(text, {kind:'info'|'ok'|'warn'|'err'})`, `modal({title, body, actions:[{label, kind, value, onClick}], dismissible, onClose}) → {close, el}`, `confirmDialog(text, opts) → Promise<bool>`, `setPlayMode(bool)` (플레이 중 셸 머리글·탭 숨김, 전체화면 사용)
- `dom.h(tag, attrs, ...children)`, `esc`, `$`, `$$` / `assets.asset('char/xxx.webp')` / `storage.get/set/remove` (키 접두사 sb5:)

### data (캐릭터 팀) — `src/data/profiles.js`, `src/data/rewards.js`
- `Profiles.list()`, `current()`, `create({name, character}) → profile` (오류 시 `Error` with `.code` = 'empty'|'dup'|'long'), `select(id)`, `rename(id, name)`, `remove(id)`, `update(fn)` (현재 프로필을 고치고 저장 + `profile:changed`), `exportJSON() → string`, `importJSON(str) → {added, replaced}`
- profile: `{id, name, character, createdAt, level, xp, stars, owned:[itemId], equip:{outfit, hair, inear, mic, acc, light, bg}, adjust:{[itemId]:{x,y,s,r}}, settings, records:{[songKey]:{best, rank, maxCombo, accuracy, plays, clears}}, achievements:[id], stats:{plays, clears, notes}}`
- `settings`: `{keys:5|7, speed:1.0~4.0, audioOffsetMs:-300~300, visualOffsetMs, volume:0~1, sfx:true, effects:true, laneCover:0}` — `DEFAULT_SETTINGS` export.
- `grantRewards(result, {mode:'solo'|'battle', won?}) → reward {stars, xp, levelUp:{from,to}|null, bonusStars, achievements:[{id,title,stars}], decayPct, breakdown:[{label, stars}]}` — 결과 1건당 정확히 1번만 지급(같은 result.playId 재호출 시 0). 현재 프로필에 반영 + `reward:granted`.

### char (캐릭터 팀) — `src/char/*.js`
- `CHARACTERS: [{id, name, desc, gender}]`, `ITEMS: [{id, slot:'outfit'|'hair'|'inear'|'mic'|'acc'|'light'|'bg', name, desc, price, ...}]`
- `createAvatar(el, {character, equip, adjust, view:'stage'|'card'|'mini'|'result'}) → {setMood(mood), pulse(kind:'perfect'|'combo'|'miss'), update(opts), destroy()}` — el의 크기를 꽉 채워 그림. mood: `'hype'|'happy'|'basic'|'worry'|'cry'`.
- `createMoodEngine() → {onJudge(judgeEvent), tick(nowMs) → mood, readonly mood, reset(), snapshot(), restore(snap)}` — 한 번의 판정으로 표정이 바뀌지 않게(요구사항 4.5).
- `renderCharacterPicker(el, {value, onChange})`, `renderRewardSummary(el, reward)` (결과 화면용)
- 화면 등록: `'shop'`(꾸미기 상점·옷장·위치 조정), `'records'`(기록·업적), `'profile-edit'`(이름 변경·캐릭터 변경·삭제·백업 내보내기/가져오기)

### engine (엔진 팀) — `src/engine/*.js`
- `ORIGINAL_SONGS: [{id, title, artist, bpm, level, lengthSec, difficulties:['easy','normal','hard']}]`
- `startGame(root, opts) → controller`
  - opts: `{song, difficulty:'easy'|'normal'|'hard', settings, avatar:{character, equip, adjust}|null, playId, onJudge(ev), onState(state), onFinish(result), onQuit(), sideSlot(el)?:void, autoPause:true}`
  - song: `{type:'original', id}` | `{type:'file', file:Blob, isVideo, title, bpm, firstBeat, lengthSec, key}` | `{type:'youtube', videoId, title, bpm, firstBeat, lengthSec}`
  - 엔진이 root 안에 플레이 화면 전체(노트판·HUD·아바타 무대·일시정지 메뉴·유튜브 플레이어)를 그리고 반응형(휴대폰 가로/세로 포함) 책임. 아바타는 `createAvatar`, 감정은 `createMoodEngine` 사용.
  - `sideSlot(el)`: 온라인 대결 시 상대 정보 패널을 넣을 자리를 엔진이 만들어 콜백으로 넘김.
  - judge 이벤트: `{judge:'perfect'|'great'|'good'|'miss'|'break'|'empty', deltaMs, lane, combo, score, gauge, accuracy, t}`
  - state(250ms마다): `{t, lengthSec, score, combo, maxCombo, accuracy, gauge, mood, phase:'ready'|'countdown'|'waiting-media'|'playing'|'paused'|'ended'}`
  - result: `{playId, songKey, title, songType, difficulty, score(0~1,000,000 정규화), maxCombo, accuracy(0~100), counts:{perfect,great,good,miss,break,empty}, totalNotes, rank:'S'|'A'|'B'|'C'|'D'|'F', cleared, durationSec, quit:false}`
  - controller: `{pause(), resume(), quit(), getState(), startAt?(epochMs)}` — 온라인 동시 시작용 `opts.startAtEpochMs`(+ `opts.clockOffsetMs`)가 있으면 그 시각에 카운트다운 끝나게 시작(오리지널 곡). 유튜브는 각자 재생 버튼.
- `analyze.js`: `analyzeFile(file, {onProgress, signal}) → {bpm, firstBeat, confidence(0~1), candidates:[bpm], lengthSec}`, `measureTabAudio({onStage, signal, seconds}) → {bpm, confidence, candidates}`, `class TapTempo{tap(t)→{bpm,count}|null, reset()}`
- `youtube.js`: `parseYouTubeId(url)`, `getVideoInfo(videoId) → {title, lengthSec}` (가능하면), `loadYouTubeApi() → Promise<YT>`
- 화면 등록: `'calibrate'` (오디오 싱크 보정. 끝나면 settings.audioOffsetMs 저장)

### UI (UI 팀) — `src/ui/*.js`
- `installUI()`, `firstScreen() → [name, params]`
- 화면: `'welcome'`(첫 실행·아이디 만들기, `renderCharacterPicker` 사용), `'profiles'`(아이디 선택·전환), `'home'`(메인), `'songs'`(곡 선택 + 난이도·건반수·배속을 같은 화면 위쪽에), `'mysong'`(내 노래 3단계 마법사: 소스(파일/유튜브) → 빠르기(자동/두드리기/숫자/화면 소리 공유) → 확인·시작), `'play'`(params: {song, difficulty} → `startGame` 호출, 끝나면 `grantRewards` 후 `'result'`), `'result'`, `'settings'`
- 셸 머리글: 아이디 이름·레벨·별 포인트·탭(플레이/꾸미기/기록/온라인/설정). 플레이 중에는 숨김(playMode).
- 메인에서 온라인 진입: `go('online')`

### online (온라인 팀) — `src/online/*.js`
- 화면 등록: `'online'`(방 만들기/코드로 입장/링크로 입장), `'lobby'`(참가자·채팅·방장 노래 선택·준비·시작), `'battle'`(playMode, `startGame` + `sideSlot`로 상대 패널), `'battle-result'`
- URL `#room=CODE` 로 열면 자동으로 입장 화면.
- 대결 결과도 `grantRewards(result, {mode:'battle', won})`.

## 3. 품질 기준 (모든 팀)
- 데스크톱 1366×768, iPhone 13 세로·가로, iPad 에서 Playwright 스크린샷으로 직접 확인(Read로 이미지 보기). 콘솔 오류 0.
- 버튼 터치 영역 44px 이상. 오류 문구는 누른 버튼 근처에.
- 실제 네트워크 제약: 이 컨테이너는 youtube.com, 공개 Nostr relay 등이 막혀 있음 → 가짜/로컬 대체물로 시험하고, 실기기에서 확인 필요한 항목은 REPORT.md에 명확히.
- 끝나면 `tests/<팀>/REPORT.md`: 구현한 것, 해결한 v4 문제(보고서 ID), 시험한 것, 못 한 것, 다른 팀에 요청할 것.
