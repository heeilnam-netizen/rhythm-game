// 개발용 정적 서버: node tools/serve.mjs [port]  -> dist/ 를 서빙
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const port = +process.argv[2] || 9200; const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', process.argv[3] || 'dist');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.webm': 'video/webm' };
http.createServer((q, s) => { let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html';
  const f = path.join(dir, p); if (!f.startsWith(dir) || !fs.existsSync(f)) { s.writeHead(404); return s.end('not found'); }
  s.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Cache-Control': 'no-store' }); fs.createReadStream(f).pipe(s);
}).listen(port, () => console.log('serving dist on http://localhost:' + port));
