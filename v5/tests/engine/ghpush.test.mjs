// 곡을 지우고 바로 다시 올려도 목록에 남는지: node tests/engine/ghpush.test.mjs (가짜 GitHub, 실제로 보내지 않음)
import assert from 'node:assert/strict';
const mem = new Map([['sb5:gh-auth', JSON.stringify({ repo: 'heeilnam-netizen/rhythm-game', branch: 'main', token: 'FAKE', user: 'heeilnam-netizen' })]]);
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), key: () => null, length: 0 };
globalThis.location = { protocol: 'https:', hostname: 'x.test', search: '' };
const b64 = (s) => Buffer.from(s).toString('base64');
let sha = 1; let file = JSON.stringify({ songs: [] }); let cached = null; let conflicts = 0; let puts = 0; let allNoStore = true; let race = 0;
globalThis.fetch = async (u, o = {}) => {
  u = String(u); if (!u.includes('api.github.com')) return new Response('', { status: 404 });
  if (o.method === 'PUT') {
    puts++; const b = JSON.parse(o.body);
    if (race-- > 0) sha++; // 다른 기기가 먼저 올림
    if (b.sha !== 's' + sha) { conflicts++; return new Response('{"message":"does not match"}', { status: 409 }); }
    sha++; file = Buffer.from(b.content, 'base64').toString(); return new Response('{}', { status: 200 });
  }
  if (o.cache !== 'no-store') { allNoStore = false; if (cached) return new Response(cached); }
  cached = JSON.stringify({ sha: 's' + sha, content: b64(file) }); return new Response(cached);
};
const L = await import('../../src/engine/ytlibrary.js');
const song = { videoId: 'fRmO3CGaeWQ', title: 'New Face', bpm: 132, firstBeat: 0.312, lengthSec: 194 };
const has = () => JSON.parse(file).songs.some((s) => s.videoId === song.videoId);
const a = await L.saveYtSong(song); assert.ok(a.ghSync?.ok, JSON.stringify(a.ghSync)); assert.ok(has());
await L.deleteYtSong(song.videoId); assert.ok(!has());
await new Promise((r) => setTimeout(r, 5));
const c = await L.saveYtSong(song); assert.ok(c.ghSync?.ok, JSON.stringify(c.ghSync)); assert.ok(has()); assert.equal(conflicts, 0); assert.ok(allNoStore);
race = 1; const d = await L.saveYtSong({ ...song, title: 'New Face 2' }); assert.ok(d.ghSync?.ok); assert.equal(conflicts, 1); assert.ok(has());
console.log('곡 다시 올리기: 모두 통과');
