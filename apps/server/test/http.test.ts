import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApiError } from '../src/api';
import { MemoryGateway } from '../src/gateway/memory';
import { startGameServer, type RunningServer } from '../src/server';

describe('게임 서버 HTTP', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-http-'));
  let server: RunningServer;
  let port = 0;
  beforeAll(async () => {
    mkdirSync(join(dir, 'client/assets'), { recursive: true });
    writeFileSync(join(dir, 'client/index.html'), '<title>게임</title>');
    writeFileSync(join(dir, 'client/assets/app-1a2b.js'), 'console.log(1)');
    writeFileSync(join(dir, 'secret.txt'), 'SECRET');
    server = await startGameServer(0, {
      gateway: new MemoryGateway(), origins: ['https://game.example'], quiet: true, host: '127.0.0.1', clientDir: join(dir, 'client'),
      api: {
        echo: async (uid, data) => ({ uid, data }),
        deny: async () => { throw new ApiError('failed-precondition', '게임 머니가 부족합니다.'); },
        crash: async () => { throw new Error('db password'); },
      },
    });
    port = (server.http.address() as AddressInfo).port;
  });
  afterAll(async () => { await server.close(); rmSync(dir, { recursive: true }); });

  const post = (name: string, body = '{}', headers: Record<string, string> = {}) =>
    fetch(`http://127.0.0.1:${port}/api/${name}`, { method: 'POST', body, headers: { authorization: 'Bearer test:alice', ...headers } });
  /** fetch 는 ../ 를 미리 정리하므로 주소를 그대로 보낸다 */
  const raw = (path: string): Promise<{ status: number; body: string }> => new Promise((res, rej) => {
    request({ host: '127.0.0.1', port, path }, (r) => {
      let body = ''; r.on('data', (c: Buffer) => { body += c.toString(); }); r.on('end', () => res({ status: r.statusCode ?? 0, body }));
    }).on('error', rej).end();
  });

  it('API: 본인 uid 로 실행하고, 내부 오류 내용은 숨긴다', async () => {
    expect(await (await post('echo', '{"uid":"bob"}')).json()).toEqual({ data: { uid: 'alice', data: { uid: 'bob' } } });
    expect((await post('echo', '{}', { authorization: 'Bearer forged' })).status).toBe(401);
    expect((await post('constructor')).status).toBe(404);
    expect((await post('echo', '{')).status).toBe(400);
    expect((await post('echo', JSON.stringify('x'.repeat(20_000)))).status).toBe(400);
    expect(await (await post('deny')).text()).toContain('부족');
    const crash = await post('crash');
    expect(crash.status).toBe(500);
    expect(await crash.text()).not.toContain('password');
  });
  it('API: 허용한 출처에만 CORS 를 연다', async () => {
    const allow = async (origin: string) => (await post('echo', '{}', { origin })).headers.get('access-control-allow-origin');
    expect(await allow('https://game.example')).toBe('https://game.example');
    expect(await allow('https://evil.example')).toBeNull();
  });
  it('API: 한 사람이 너무 많이 부르면 막는다', async () => {
    const res = await Promise.all(Array.from({ length: 125 }, () => post('echo', '{}', { authorization: 'Bearer test:spammer' })));
    expect(res.filter((r) => r.status === 429).length).toBe(5);
    expect((await post('echo')).status).toBe(200);
  });
  it('웹 화면: 화면 주소는 index.html, 없는 파일은 404', async () => {
    for (const p of ['/', '/rooms/ABC234']) expect((await raw(p)).body).toContain('게임');
    const js = await fetch(`http://127.0.0.1:${port}/assets/app-1a2b.js`);
    expect([js.headers.get('content-type'), js.headers.get('content-encoding'), await js.text()]).toEqual(['text/javascript', 'gzip', 'console.log(1)']);
    expect((await raw('/assets/old.js')).status).toBe(404);
  });
  it('웹 화면: 폴더 밖의 파일은 읽을 수 없다', async () => {
    for (const p of ['/../secret.txt', '/%2e%2e/secret.txt', '/assets/..%2f..%2fsecret.txt', '/%00', '/%zz']) {
      expect((await raw(p)).body, p).not.toContain('SECRET');
    }
  });
});
