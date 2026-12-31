import { crc32, deflateSync } from 'node:zlib';

/** 압축 PNG 저장. data 는 RGB 또는 RGBA 8비트 */
export function encodePng(w: number, h: number, data: Uint8Array): Buffer {
  const ch = data.length / (w * h); const stride = w * ch;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 2; // Up 필터
    for (let x = 0; x < stride; x++) raw[y * (stride + 1) + 1 + x] = ((data[y * stride + x] as number) - (y ? (data[(y - 1) * stride + x] as number) : 0)) & 255;
  }
  const chunk = (type: string, body: Buffer) => {
    const b = Buffer.concat([Buffer.from(type, 'latin1'), body]); const o = Buffer.alloc(b.length + 8);
    o.writeUInt32BE(body.length, 0); b.copy(o, 4); o.writeUInt32BE(crc32(b), b.length + 4); return o;
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = ch === 4 ? 6 : 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
