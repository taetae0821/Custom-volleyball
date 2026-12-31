/** 선수 카드에 쓰는 3D 상반신 이미지를 굽는다. 실행: npm run portraits (설치된 Chrome 필요) */
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

// 확인용: npm run portraits -- --out <폴더> --query 'n=24&full' 이면 일부만 다른 폴더에 만든다
const arg = (n: string) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const OUT = arg('--out') ?? 'apps/client/public/portraits';
async function main(): Promise<void> {
  // 켜 둔 개발 서버와 포트, 캐시가 겹치지 않게 한다
  const server = await createServer({ root: 'apps/client', configFile: 'apps/client/vite.config.ts', cacheDir: '../../node_modules/.vite-portraits', logLevel: 'error', server: { port: 5199, strictPort: false, hmr: false } });
  await server.listen();
  const browser = await chromium.launch({ channel: 'chrome', args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : [] });
  try {
    const page = await browser.newPage({ viewport: { width: 400, height: 400 } });
    const made = new Map<string, Buffer>(); const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.exposeFunction('savePortrait', (key: string, url: string) => { made.set(key, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')); });
    await page.goto(`${server.resolvedUrls?.local[0] ?? ''}portraits.html?${arg('--query') ?? ''}`);
    await page.waitForFunction('window.portraitsDone === true', undefined, { timeout: 240_000 }).catch((e: unknown) => { throw new Error(`${made.size}장에서 멈췄습니다. ${errors.join('\n')}\n${String(e)}`); });
    const expected = await page.evaluate('window.portraitCount');
    if (made.size !== expected) throw new Error(`${String(expected)}장 중 ${made.size}장만 만들었습니다.`);
    // 전부 성공한 뒤에만 바꾼다. 명단에서 빠진 선수의 이미지는 지운다
    mkdirSync(OUT, { recursive: true });
    for (const f of readdirSync(OUT)) if (f.endsWith('.webp') && !made.has(f.slice(0, -5))) rmSync(`${OUT}/${f}`);
    let bytes = 0; for (const [key, b] of made) { writeFileSync(`${OUT}/${key}.webp`, b); bytes += b.length; }
    console.log(`카드 이미지 ${made.size}장, ${(bytes / 1024 / 1024).toFixed(1)}MB`);
  } finally { await browser.close(); await server.close(); }
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
