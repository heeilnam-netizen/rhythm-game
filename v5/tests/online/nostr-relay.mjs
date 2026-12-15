// 시험용 최소 Nostr relay (NIP-01 일부: REQ/EVENT/CLOSE). 20000번대는 전달만, 30000번대(교체형)는 저장해서 REQ 때 돌려줌
// 외부 패키지 없이 WebSocket을 직접 구현한다. 사용: node tests/online/nostr-relay.mjs [port=9213]
import http from 'node:http';
import crypto from 'node:crypto';
const port = +process.argv[2] || 9213;
const clients = new Set();
const stored = new Map(); // pubkey|kind|d → event
let stats = { events: 0, reqs: 0, conns: 0 };
function frame(str) {
  const p = Buffer.from(str); let head;
  if (p.length < 126) head = Buffer.from([0x81, p.length]);
  else if (p.length < 65536) { head = Buffer.alloc(4); head[0] = 0x81; head[1] = 126; head.writeUInt16BE(p.length, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x81; head[1] = 127; head.writeBigUInt64BE(BigInt(p.length), 2); }
  return Buffer.concat([head, p]);
}
function matches(f, ev) {
  if (f.kinds && !f.kinds.includes(ev.kind)) return false;
  if (f.since && ev.created_at < f.since) return false;
  for (const k of Object.keys(f)) if (k[0] === '#') { const tag = k.slice(1); if (!ev.tags.some((t) => t[0] === tag && f[k].includes(t[1]))) return false; }
  return true;
}
function onMsg(c, txt) {
  let m; try { m = JSON.parse(txt); } catch { return; }
  if (!Array.isArray(m)) return;
  if (m[0] === 'REQ') {
    stats.reqs++; const fs = m.slice(2); c.subs.set(m[1], fs);
    for (const ev of stored.values()) if (fs.some((f) => matches(f, ev))) c.send(JSON.stringify(['EVENT', m[1], ev]));
    c.send(JSON.stringify(['EOSE', m[1]]));
  }
  else if (m[0] === 'CLOSE') c.subs.delete(m[1]);
  else if (m[0] === 'EVENT') {
    const ev = m[1]; stats.events++;
    if (ev.kind >= 30000 && ev.kind < 40000) { const d = (ev.tags.find((t) => t[0] === 'd') || [])[1] || ''; const k = ev.pubkey + '|' + ev.kind + '|' + d; const o = stored.get(k); if (!o || o.created_at <= ev.created_at) stored.set(k, ev); }
    c.send(JSON.stringify(['OK', ev.id, true, '']));
    for (const o of clients) for (const [sid, fs] of o.subs) if (fs.some((f) => matches(f, ev))) o.send(JSON.stringify(['EVENT', sid, ev]));
  }
}
const srv = http.createServer((q, s) => { s.writeHead(200, { 'content-type': 'application/json' }); s.end(JSON.stringify({ ...stats, clients: clients.size })); });
srv.on('upgrade', (req, sock) => {
  const key = req.headers['sec-websocket-key'];
  const acc = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + acc + '\r\n\r\n');
  sock.setNoDelay(true);
  const c = { subs: new Map(), send: (s) => { if (!sock.destroyed) sock.write(frame(s)); } };
  clients.add(c); stats.conns++;
  let buf = Buffer.alloc(0); let frag = [];
  sock.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      if (buf.length < 2) return;
      const fin = buf[0] & 0x80, op = buf[0] & 0x0f, masked = buf[1] & 0x80; let len = buf[1] & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      const mk = masked ? buf.subarray(off, off + 4) : null; if (masked) off += 4;
      if (buf.length < off + len) return;
      const pl = Buffer.from(buf.subarray(off, off + len)); buf = buf.subarray(off + len);
      if (mk) for (let i = 0; i < pl.length; i++) pl[i] ^= mk[i & 3];
      if (op === 8) { sock.end(Buffer.from([0x88, 0])); return; }
      if (op === 9) { sock.write(Buffer.concat([Buffer.from([0x8a, pl.length]), pl])); continue; }
      if (op === 1 || op === 0 || op === 2) { frag.push(pl); if (fin) { onMsg(c, Buffer.concat(frag).toString()); frag = []; } }
    }
  });
  const bye = () => clients.delete(c);
  sock.on('close', bye); sock.on('error', bye);
});
srv.listen(port, () => console.log('nostr relay on ws://localhost:' + port));
