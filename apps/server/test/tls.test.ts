import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { connect as tcp, type AddressInfo, type Socket as TcpSocket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type Server } from 'node:tls';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io, type Socket } from 'socket.io-client';
import type { Ack, ClientToServer, MatchStartPayload, RoomView, ServerToClient } from '@cv/shared';
import { decodeSnapshot } from '@cv/shared/sim';
import { MemoryGateway } from '../src/gateway/memory';
import { startGameServer, type RunningServer } from '../src/server';

type Client = Socket<ServerToClient, ClientToServer>;
const call = <T>(fn: (ack: Ack<T>) => void): Promise<T> => new Promise((res, rej) => fn((r) => (r.ok ? res(r.data) : rej(new Error(r.error)))));
const once = <T>(c: Client, ev: keyof ServerToClient | 'connect' | 'disconnect'): Promise<T> => new Promise((r) => (c as unknown as Socket).once(ev, (v: T) => r(v)));

/** 운영 호스팅처럼 앞단에서 TLS 를 풀고 게임 서버에는 평문으로 넘긴다. */
describe('HTTPS/WSS 프록시 뒤의 게임 서버', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-tls-'));
  const live = new Map<TcpSocket, number>();
  const clients: Client[] = [];
  let game: RunningServer;
  let proxy: Server;
  let ca: Buffer;
  let url = '';
  beforeAll(async () => {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost',
      '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem')], { stdio: 'ignore' });
    ca = readFileSync(join(dir, 'cert.pem'));
    game = await startGameServer(0, { gateway: new MemoryGateway(), origins: ['https://localhost'], quiet: true, graceMs: 8000 });
    const { port } = game.http.address() as AddressInfo;
    let n = 0;
    proxy = createServer({ key: readFileSync(join(dir, 'key.pem')), cert: ca }, (s) => {
      const up = tcp(port, '127.0.0.1');
      live.set(s, n++);
      s.on('close', () => { live.delete(s); up.destroy(); }).on('error', () => up.destroy());
      up.on('close', () => s.destroy()).on('error', () => s.destroy());
      s.pipe(up).pipe(s);
    });
    await new Promise<void>((r) => { proxy.listen(0, r); });
    url = `https://localhost:${(proxy.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    for (const c of clients) c.disconnect();
    proxy.close();
    await game.close();
    rmSync(dir, { recursive: true });
  });
  const connect = async (uid: string): Promise<Client> => {
    const c = io(url, { auth: { token: `test:${uid}` }, transports: ['websocket'], forceNew: true, ca: ca.toString(), reconnectionDelay: 200 } as Parameters<typeof io>[1]) as Client;
    clients.push(c);
    c.on('net:ping', (ack) => ack());
    await once(c, 'connect');
    return c;
  };

  it('wss 로 대전하고, 회선이 끊기면 자동으로 다시 붙어 같은 경기를 잇는다', async () => {
    const a = await connect('alice');
    const b = await connect('bob');
    expect((b.io.engine.transport as unknown as { ws: { url: string } }).ws.url).toMatch(/^wss:/);
    const room = await call<RoomView>((k) => a.emit('room:create', { name: '친선전', gender: 'M', format: 'quick', mode: 'pvp', isPrivate: true, aiLevel: 0.5 }, k));
    await call((k) => b.emit('room:join', room.code, k));
    await call((k) => b.emit('room:ready', true, k));
    const started = once<MatchStartPayload>(b, 'game:start');
    await call((k) => a.emit('room:start', k));
    const { matchId } = await started;
    const before = decodeSnapshot(await once<ArrayBuffer>(b, 'game:snap')).tick;

    const away = once<{ connected: boolean }>(a, 'game:peer');
    const resumed = once<MatchStartPayload>(b, 'game:start');
    // 두 번째로 연 회선(bob)만 강제로 끊는다. 클라이언트 코드는 아무것도 하지 않는다
    [...live].find(([, i]) => i === 1)?.[0].destroy();
    expect((await away).connected).toBe(false);
    expect((await resumed).matchId).toBe(matchId);
    expect(decodeSnapshot(await once<ArrayBuffer>(b, 'game:snap')).tick).toBeGreaterThan(before);
  });
});
