import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

export interface Images { skin: (png: string, uv: [number, number][][]) => Promise<Buffer>; hair: (png: string) => Promise<Buffer>; brows: (pngs: string[]) => Promise<Buffer>; lashes: (png: string) => Promise<Buffer>; close: () => Promise<void> }
/** 사진 텍스처를 게임용 webp 로 바꾼다. 설치된 Chrome 의 캔버스를 쓴다. */
export async function openImages(): Promise<Images> {
  const browser = await chromium.launch({ channel: 'chrome' }); const page = await browser.newPage();
  const url = (f: string) => `data:image/png;base64,${readFileSync(f).toString('base64')}`; const buf = (s: string) => Buffer.from(s.slice(s.indexOf(',') + 1), 'base64');
  return {
    // 옷에 가려져 쓰이지 않는 몸 부분은 평균 피부색으로 덮는다
    skin: async (png, uv) => buf(await page.evaluate(async ({ src, uv }) => {
      const img = new Image(); img.src = src; await img.decode(); const N = 2048;
      const c = new OffscreenCanvas(N, N), g = c.getContext('2d') as OffscreenCanvasRenderingContext2D;
      g.lineWidth = 14; g.lineJoin = 'round'; g.beginPath();
      for (const t of uv) { t.forEach(([u, v], i) => { if (i) g.lineTo(u * N, v * N); else g.moveTo(u * N, v * N); }); g.closePath(); }
      g.fill(); g.stroke(); g.globalCompositeOperation = 'source-in'; g.drawImage(img, 0, 0, N, N);
      const d = g.getImageData(0, 0, N, N).data; const s = [0, 0, 0]; let n = 0; for (let i = 0; i < d.length; i += 64) if (d[i + 3] === 255) { n++; for (let k = 0; k < 3; k++) s[k] = (s[k] as number) + (d[i + k] as number); }
      g.globalCompositeOperation = 'destination-over'; g.fillStyle = `rgb(${s.map((x) => Math.round(x / n)).join(',')})`; g.fillRect(0, 0, N, N);
      const o = document.createElement('canvas'); o.width = o.height = N; o.getContext('2d')?.drawImage(c, 0, 0); return o.toDataURL('image/webp', 0.92);
    }, { src: url(png), uv })),
    // 머리색을 선수마다 곱할 수 있게 밝기만 남긴다
    hair: async (png) => buf(await page.evaluate(async (src) => {
      const img = new Image(); img.src = src; await img.decode(); const N = 1024; const o = document.createElement('canvas'); o.width = o.height = N; const g = o.getContext('2d') as CanvasRenderingContext2D;
      g.drawImage(img, 0, 0, N, N); const im = g.getImageData(0, 0, N, N); const d = im.data;
      const lum = new Float32Array(N * N); for (let i = 0; i < lum.length; i++) lum[i] = 0.3 * (d[i * 4] as number) + 0.59 * (d[i * 4 + 1] as number) + 0.11 * (d[i * 4 + 2] as number);
      let s = 0, q = 0, n = 0; for (let i = 0; i < d.length; i += 16) if ((d[i + 3] as number) > 200) { const l = lum[i / 4] as number; s += l; q += l * l; n++; }
      const mean = s / n, dev = Math.sqrt(q / n - mean * mean) || 1;
      for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = Math.max(20, Math.min(255, 140 + (((lum[i / 4] as number) - mean) / dev) * 42));
      g.putImageData(im, 0, 0); return o.toDataURL('image/webp', 0.84);
    }, url(png))),
    brows: async (pngs) => buf(await page.evaluate(async (srcs) => {
      const o = document.createElement('canvas'); o.width = 2048; o.height = 1536; const g = o.getContext('2d') as CanvasRenderingContext2D;
      for (const [i, src] of srcs.entries()) { const img = new Image(); img.src = src; await img.decode(); g.drawImage(img, (i % 4) * 512, Math.floor(i / 4) * 512, 512, 512); }
      return o.toDataURL('image/webp', 0.85);
    }, pngs.map(url))),
    lashes: async (png) => buf(await page.evaluate(async (src) => { const img = new Image(); img.src = src; await img.decode(); const o = document.createElement('canvas'); o.width = o.height = 512; o.getContext('2d')?.drawImage(img, 0, 0, 512, 512); return o.toDataURL('image/webp', 0.85); }, url(png))),
    close: () => browser.close(),
  };
}
