// 하네스 빌드: node tests/engine/build-harness.mjs → out/char/harness.html
import * as esbuild from 'esbuild';
import fs from 'node:fs'; import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const outDir = path.join(root, 'out/char');
function assetsModule() {
  const out = {};
  const walk = (dir) => { for (const f of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, f.name);
    if (f.isDirectory()) walk(p); else if (/\.(webp|png|jpe?g|svg)$/i.test(f.name)) { const ext = f.name.split('.').pop().toLowerCase();
      const mime = ext === 'svg' ? 'image/svg+xml' : ext === 'jpg' ? 'image/jpeg' : 'image/' + ext;
      out[path.relative(path.join(root, 'assets'), p).split(path.sep).join('/')] = `data:${mime};base64,` + fs.readFileSync(p).toString('base64'); } } };
  walk(path.join(root, 'assets'));
  return 'export default ' + JSON.stringify(out) + ';';
}
const plugin = { name: 'assets', setup(b) {
  b.onResolve({ filter: /^virtual:assets$/ }, () => ({ path: 'assets', namespace: 'virt' }));
  b.onLoad({ filter: /.*/, namespace: 'virt' }, () => ({ contents: assetsModule(), loader: 'js' }));
  

} };
const r = await esbuild.build({ entryPoints: [path.join(root, 'tests/char/harness.js')], bundle: true, format: 'iife', target: ['es2020'], write: false, plugins: [plugin], logLevel: 'warning' });
const cssDir = path.join(root, 'src/styles');
const css = fs.readdirSync(cssDir).filter((f) => f.endsWith('.css')).sort().map((f) => fs.readFileSync(path.join(cssDir, f), 'utf8')).join('\n');
let html = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8');
html = html.replace('/*__CSS__*/', () => css).replace('/*__JS__*/', () => r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script'));
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'harness.html'), html);
console.log('built out/char/harness.html', (html.length / 1024).toFixed(0) + 'KB');
