// 빌드: src/main.js 를 묶고 CSS·이미지를 넣어 dist/game.html 한 파일로 만든다.
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.dirname(fileURLToPath(import.meta.url));
const watch = process.argv.includes('--watch');
const outArg = process.argv.find((a) => a.startsWith('--out='));
const outDir = path.join(root, outArg ? outArg.slice(6) : 'dist');
function assetsModule() {
  // assets/**/*.{webp,png,jpg,svg} -> { 'char/idol-ari-neutral.webp': 'data:...' }
  const out = {};
  const walk = (dir) => { for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) walk(p);
    else if (/\.(webp|png|jpe?g|svg)$/i.test(f.name)) {
      const ext = f.name.split('.').pop().toLowerCase();
      const mime = ext === 'svg' ? 'image/svg+xml' : ext === 'jpg' ? 'image/jpeg' : 'image/' + ext;
      out[path.relative(path.join(root, 'assets'), p).split(path.sep).join('/')] = `data:${mime};base64,` + fs.readFileSync(p).toString('base64');
    } } };
  walk(path.join(root, 'assets'));
  return 'export default ' + JSON.stringify(out) + ';';
}
const assetsPlugin = { name: 'assets', setup(b) {
  b.onResolve({ filter: /^virtual:assets$/ }, () => ({ path: 'assets', namespace: 'virt' }));
  b.onLoad({ filter: /.*/, namespace: 'virt' }, () => ({ contents: assetsModule(), loader: 'js' }));
} };
async function once() {
  const r = await esbuild.build({ entryPoints: [path.join(root, 'src/main.js')], bundle: true, format: 'iife', target: ['es2020'], minify: !process.argv.includes('--dev'), define: { __PUBLIC_URL__: JSON.stringify(process.env.PUBLIC_URL || (fs.existsSync(path.join(root, 'deploy/public-url.txt')) ? fs.readFileSync(path.join(root, 'deploy/public-url.txt'), 'utf8').trim() : '')) }, write: false, plugins: [assetsPlugin], logLevel: 'warning', legalComments: 'none' });
  const js = r.outputFiles[0].text;
  const cssDir = path.join(root, 'src/styles');
  const css = fs.readdirSync(cssDir).filter(f => f.endsWith('.css')).sort().map(f => `/* ${f} */\n` + fs.readFileSync(path.join(cssDir, f), 'utf8')).join('\n');
  let html = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8');
  const stamp = new Date().toISOString();
  html = html.replace('<meta charset="utf-8">', () => `<meta charset="utf-8">\n<meta name="kbrg-build" content="${stamp}">`).replace('/*__CSS__*/', () => css).replace('/*__JS__*/', () => js.replace(/<\/script/gi, '<\\/script'));
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'game.html'), html);
  fs.writeFileSync(path.join(outDir, 'index.html'), html);
  fs.writeFileSync(path.join(outDir, 'version.json'), JSON.stringify({ build: stamp }));   // 새 버전 알림용(작은 파일)
  console.log('built ' + path.relative(root, outDir) + '/game.html', (html.length / 1024).toFixed(0) + 'KB');
}
await once();
if (watch) { fs.watch(path.join(root, 'src'), { recursive: true }, () => once().catch(e => console.error(e.message))); }
