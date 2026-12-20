// 사이트 자동 배포: node tools/deploy-site.mjs [-m "커밋 메시지"] [--dry] [--site=경로]
//   (npm run deploy -- -m "...")
// 사이트 저장소(기본: 이 폴더 안 site/)를 최신으로 받고, 곡 목록을 가져오고, 빌드해서
// index.html·version.json·v5/ 소스·PC 실행기 zip 을 맞춘 뒤 커밋·push 하고, 사이트에 반영됐는지 확인한다.
// - 게임 내용이 그대로면 index.html·version.json 은 건드리지 않는다(업데이트 알림이 괜히 뜨지 않게).
// - --dry: 커밋·push 없이 준비만.
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const DRY = args.includes('--dry');
const MSG = opt('-m');
const P = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const S = path.resolve(args.find((a) => a.startsWith('--site='))?.slice(7) || path.join(P, 'site'));
const SITE_URL = 'https://heeilnam-netizen.github.io/rhythm-game/';

const run = (cmd, a, cwd = P) => execFileSync(cmd, a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
const same = (a, b) => fs.existsSync(b) && fs.readFileSync(a).equals(fs.readFileSync(b));
const copy = (a, b) => { fs.mkdirSync(path.dirname(b), { recursive: true }); fs.copyFileSync(a, b); };
const step = (s) => console.log('\n■ ' + s);
const BUILD_META = /<meta name="kbrg-build" content="[^"]*">/;
const gameBody = (f) => fs.existsSync(f) ? fs.readFileSync(f, 'utf8').replace(BUILD_META, '') : null;
const buildOf = (f) => (fs.readFileSync(f, 'utf8').match(/<meta name="kbrg-build" content="([^"]*)">/) || [])[1] || '';

if (!fs.existsSync(path.join(S, '.git'))) { console.error('사이트 저장소가 없어요: ' + S); process.exit(1); }
if (run('git', ['status', '--porcelain'], S).trim()) { console.error('사이트 저장소에 커밋 안 된 변경이 있어요. 먼저 정리해 주세요:\n' + run('git', ['status', '--short'], S)); process.exit(1); }

step('1. 사이트 저장소 최신으로 받기 (관리자 업로드 자동 커밋 포함)');
console.log(run('git', ['pull', '--ff-only'], S).trim());

step('2. 공유 곡 목록 가져오기 (사이트 → deploy/yt-library.json)');
const lib = path.join(S, 'yt-library.json'), myLib = path.join(P, 'deploy', 'yt-library.json');
if (same(lib, myLib)) console.log('같음'); else { copy(lib, myLib); console.log('새 곡 목록을 가져왔어요'); }

step('3. 빌드');
console.log(run('node', ['build.mjs']).trim());

step('4. 게임 파일 → 사이트 루트 (게임 내용이 바뀌었을 때만)');
const distIndex = path.join(P, 'dist', 'index.html');
const gameChanged = gameBody(distIndex) !== gameBody(path.join(S, 'index.html'));
if (gameChanged) {
  for (const f of ['index.html', 'version.json']) copy(path.join(P, 'dist', f), path.join(S, f));
  console.log('바뀜 → 새 버전 ' + buildOf(distIndex));
} else {
  run('git', ['checkout', '--', 'dist']); // 빌드 시각만 바뀐 것은 되돌림
  console.log('게임 내용 그대로 → 올리지 않음');
}

step('5. 소스 → 사이트 v5/ (바뀐 파일만)');
const skip = (f) => /^(docs\/|dist\/|CLAUDE\.md$|\.gitignore$|deploy\/rhythm-game-pc\.zip$)/.test(f) || /^tests\/.*results?\.json$/.test(f); // 시험 결과 파일은 올리지 않음
// 아직 커밋 안 한 새 파일도 포함(--others, .gitignore 된 것은 제외)
const files = run('git', ['-c', 'core.quotepath=false', 'ls-files', '-z', '--cached', '--others', '--exclude-standard']).split('\0').filter((f) => f && !skip(f));;
let n = 0;
for (const f of files) { const a = path.join(P, f), b = path.join(S, 'v5', f); if (fs.existsSync(a) && !same(a, b)) { copy(a, b); console.log('  ' + f); n++; } }
if (!same(myLib, path.join(S, 'v5', 'deploy', 'yt-library.json'))) { copy(myLib, path.join(S, 'v5', 'deploy', 'yt-library.json')); console.log('  deploy/yt-library.json'); n++; }
console.log(n ? `${n}개 바뀜` : '바뀐 소스 없음');

step('6. PC 실행기 zip (게임·곡 목록·실행기 파일)');
const zip = path.join(S, 'rhythm-game-pc.zip');
const L = (f) => path.join(P, 'launcher', f);
console.log(run('python', ['-I', path.join(P, 'tools', 'update-pc-zip.py'), zip,
  `건반리듬게임/index.html=${path.join(S, 'index.html')}`,
  `건반리듬게임/yt-library.json=${myLib}`,
  `건반리듬게임/게임실행.bat=${L('게임실행.bat')}`,
  `건반리듬게임/읽어주세요.txt=${L('읽어주세요.txt')}`,
  `건반리듬게임/analyze_audio.py=${L('analyze_audio.py')}`,
  `건반리듬게임/analyze_ai.py=${L('analyze_ai.py')}`,
]).trim());
copy(zip, path.join(P, 'deploy', 'rhythm-game-pc.zip'));

step('사이트 저장소에서 바뀐 것');
const changes = run('git', ['status', '--short'], S);
console.log(changes || '(없음)');
if (!changes.trim()) { console.log('올릴 것이 없어요.'); process.exit(0); }
if (DRY) { console.log('--dry: 커밋·push 는 하지 않았어요.'); process.exit(0); }

step('7. 커밋·push');
run('git', ['add', '-A'], S);
run('git', ['commit', '-q', '-m', MSG || (gameChanged ? '게임 업데이트' : '소스·PC 실행기 정리')], S);
const push = () => { try { execFileSync('git', ['push', '-q'], { cwd: S, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); return ''; } catch (e) { return String(e.stderr || e.message); } };
let err = push();
if (/rejected|fetch first|non-fast-forward/i.test(err)) { console.log('그 사이 관리자 업로드가 있었어요. 받아서 다시 올려요.'); run('git', ['pull', '--rebase', '-q'], S); err = push(); }
if (err) {
  if (/Username|terminal prompts|Authentication|403|could not read/i.test(err)) console.error(`GitHub 로그인이 필요해요. 터미널에서 한 번만 실행하세요(로그인 창이 뜸):\n  git -C "${S}" push\n커밋은 사이트 저장소에 저장돼 있어서, 로그인 후 push 하거나 다음 배포 때 같이 올라가요.`);
  else console.error(err);
  process.exit(1);
}
console.log(run('git', ['log', '--oneline', '-1'], S).trim());

if (gameChanged) {
  step('8. 사이트 반영 확인 (최대 5분)');
  const want = buildOf(path.join(S, 'index.html'));
  for (let i = 0; i < 20; i++) {
    try { const r = await fetch(SITE_URL + 'version.json?t=' + Date.now(), { cache: 'no-store' }); const v = r.ok ? (await r.json()).build : ''; if (v === want) { console.log('사이트에 새 버전이 올라갔어요: ' + v); process.exit(0); } } catch {}
    await new Promise((r) => setTimeout(r, 15000));
  }
  console.log('5분 안에 사이트 반영을 확인하지 못했어요. GitHub Pages 가 늦을 수 있으니 잠시 뒤 다시 확인하세요.');
  process.exit(2);
}
