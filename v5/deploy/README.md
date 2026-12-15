# 배포하기 (GitHub Pages)

게임은 `dist/index.html` **한 파일**입니다. https 정적 호스팅에 올리면 끝이고, 운영할 서버는 없습니다.
온라인 대결은 기기끼리 직접(WebRTC P2P) 연결하고, 처음 만날 때만 공개 Nostr relay(시그널링)를 씁니다.

## 방법 A: 손으로 올리기 (5분)
1. GitHub에서 새 저장소를 만듭니다(예: `keyboard-rhythm`). 공개(Public)여야 무료 Pages가 됩니다.
2. `node build.mjs` 로 만든 `dist/index.html` 을 저장소 맨 위에 `index.html` 로 올립니다("Add file → Upload files").
3. 저장소 **Settings → Pages** 에서 Source = "Deploy from a branch", Branch = `main` / `(root)` → Save.
4. 1~2분 뒤 `https://<아이디>.github.io/keyboard-rhythm/` 주소가 생깁니다. 이 주소를 가족에게 보내면 됩니다.

## 방법 B: 자동 배포 (GitHub Actions)
1. 이 저장소(소스 전체)를 GitHub에 올립니다. 게임 소스가 `v5/` 폴더에 있다고 가정합니다(아니면 워크플로의 `v5` 경로를 고치세요).
2. `deploy/github-pages.yml` 을 `.github/workflows/pages.yml` 로 복사합니다.
3. **Settings → Pages → Source = "GitHub Actions"**.
4. `main` 에 push 하면 빌드 → 배포가 자동으로 됩니다.

## 꼭 알아 둘 것
- **주소를 바꾸지 마세요.** 아이디·기록은 브라우저의 그 주소(origin)에 저장됩니다. 주소가 바뀌면 "설정 → 백업 내보내기/가져오기"로 옮기세요.
- https 주소라서 휴대폰에서도 유튜브·화면 소리 공유·온라인 대결이 됩니다. `file://` 로 열면 유튜브가 안 됩니다.
- 방 링크는 `https://<주소>/#room=K7Q2ZP` 꼴입니다. `#` 뒤는 서버로 전송되지 않습니다.
- 다른 정적 호스팅(Cloudflare Pages, Netlify Drop)도 `index.html` 한 파일만 올리면 똑같이 동작합니다.

## 온라인 연결이 안 될 때 (어른용)
- 기본은 STUN만 씁니다(서버 없이 연결 정보만 교환). 회사·학교 망이나 일부 휴대폰 데이터(대칭 NAT)에서는 기기끼리 직접 연결이 막힐 수 있습니다.
- 그럴 때 게임의 **온라인 화면 → "연결 고급 설정"** 에 TURN 서버(주소·사용자 이름·비밀번호)를 넣으면 중계로 연결합니다. 무료 TURN은 가입이 필요한 곳(예: Metered, Cloudflare Realtime)이 많습니다. 값은 이 기기에만 저장됩니다.
- 공개 Nostr relay가 막힌 망이라면 같은 칸에서 다른 relay 주소(wss://…)를 넣을 수 있습니다.
- 시험용: 주소 뒤에 `?relay=ws://localhost:9213` 을 붙이면 그 relay만 씁니다(개발자 시험용, 평소엔 쓰지 마세요).
