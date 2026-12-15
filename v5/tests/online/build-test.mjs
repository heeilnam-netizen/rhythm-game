// 온라인 팀 시험용 빌드: 보통은 build.mjs 그대로. 다른 팀 파일이 빌드를 깨면(예: 정규식 안의 U+2028 글자)
// 임시 복사본에서만 그 글자를 U+2028 로 바꿔 빌드한다. 원본 파일은 건드리지 않는다.
import { execSync } from 'node:child_process';
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const out = path.join(root, 'out/online');
try { execSync('node build.mjs --dev --out=out/online', { cwd: root, stdio: 'pipe' }); console.log('build ok (원본)'); process.exit(0); }
catch (e) { console.log('원본 빌드 실패 → 임시 복사본으로 우회:\n' + String(e.stderr || e.message).split('\n').filter((l) => /ERROR|src\//.test(l)).slice(0, 4).join('\n')); }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'on-build-'));
for (const d of ['src', 'assets']) fs.cpSync(path.join(root, d), path.join(tmp, d), { recursive: true });
fs.copyFileSync(path.join(root, 'build.mjs'), path.join(tmp, 'build.mjs'));
fs.copyFileSync(path.join(root, 'package.json'), path.join(tmp, 'package.json'));
fs.symlinkSync(path.join(root, 'node_modules'), path.join(tmp, 'node_modules'));
const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (p.endsWith('.js')) { const s = fs.readFileSync(p, 'utf8'); const t = s.split(String.fromCharCode(0x2028)).join('\\u2028').split(String.fromCharCode(0x2029)).join('\\u2029'); if (t !== s) { fs.writeFileSync(p, t); console.log('우회: ' + path.relative(tmp, p)); } } } };
walk(path.join(tmp, 'src'));
execSync('node build.mjs --dev --out=out/online', { cwd: tmp, stdio: 'inherit' });
fs.mkdirSync(out, { recursive: true });
for (const f of ['index.html', 'game.html']) fs.copyFileSync(path.join(tmp, 'out/online', f), path.join(out, f));
fs.rmSync(tmp, { recursive: true, force: true });
console.log('build ok (우회)');
