// 테스트용 WAV 읽기(16bit PCM) → mono Float32Array
import fs from 'node:fs';
export function readWav(path) {
  const b = fs.readFileSync(path);
  let p = 12; let fmt = null; let data = null;
  while (p < b.length - 8) {
    const id = b.toString('ascii', p, p + 4); const size = b.readUInt32LE(p + 4);
    if (id === 'fmt ') fmt = { ch: b.readUInt16LE(p + 10), sr: b.readUInt32LE(p + 12), bits: b.readUInt16LE(p + 22) };
    if (id === 'data') data = b.subarray(p + 8, p + 8 + size);
    p += 8 + size + (size & 1);
  }
  const n = data.length / 2 / fmt.ch; const mono = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let c = 0; c < fmt.ch; c++) s += data.readInt16LE((i * fmt.ch + c) * 2); mono[i] = s / fmt.ch / 32768; }
  return { mono, sr: fmt.sr };
}
