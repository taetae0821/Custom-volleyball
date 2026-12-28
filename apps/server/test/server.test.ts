import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { io, type Socket } from 'socket.io-client';
import type { AddressInfo } from 'node:net';
import type { Ack, ClientToServer, MatchEndPayload, MatchStartPayload, RoomSettings, RoomView, ServerToClient } from '@cv/shared';
import { decodeSnapshot, type MatchState } from '@cv/shared/sim';
import { MemoryGateway } from '../src/gateway/memory';
import { startGameServer, type RunningServer } from '../src/server';

type Client = Socket<ServerToClient, ClientToServer>;
let server: RunningServer;
let gateway: MemoryGateway;
let clients: Client[] = [];
const boot = async (over: { speed?: number; graceMs?: number } = {}) => {
  gateway = new MemoryGateway();
  server = await startGameServer(0, { gateway, origins: ['*'], quiet: true, graceMs: 400, lobbyGraceMs: 200, ...over });
};
const connect = (uid: string, token = `test:${uid}`): Promise<Client> => new Promise((resolve, reject) => {
  const { port } = server.http.address() as AddressInfo;
  const c: Client = io(`http://127.0.0.1:${port}`, { auth: { token }, transports: ['websocket'], forceNew: true, reconnection: false });
  clients.push(c);
  c.on('net:ping', (ack) => ack());
  c.once('connect', () => resolve(c));
  c.once('connect_error', reject);
});
const call = <T>(fn: (ack: Ack<T>) => void): Promise<T> => new Promise((res, rej) => fn((r) => (r.ok ? res(r.data) : rej(new Error(r.error)))));
const once = <T>(c: Client, ev: keyof ServerToClient): Promise<T> => new Promise((r) => (c as unknown as Socket).once(ev, (v: T) => r(v)));
const settings = (o: Partial<RoomSettings> = {}): RoomSettings => ({ name: '친선전', gender: 'M', format: 'quick', mode: 'pvp', isPrivate: false, aiLevel: 0.5, ...o });

beforeEach(() => { clients = []; });
afterEach(async () => { for (const c of clients) c.disconnect(); await server.close(); });

async function startPvp(): Promise<{ a: Client; b: Client; room: RoomView; sa: MatchStartPayload; sb: MatchStartPayload }> {
  const [a, b] = await Promise.all([connect('alice'), connect('bob')]);
  const room = await call<RoomView>((k) => a.emit('room:create', settings(), k));
  await call((k) => b.emit('room:join', room.code.toLowerCase(), k));
  await call((k) => b.emit('room:ready', true, k));
  const starts = Promise.all([once<MatchStartPayload>(a, 'game:start'), once<MatchStartPayload>(b, 'game:start')]);
  await call((k) => a.emit('room:start', k));
  const [sa, sb] = await starts;
  return { a, b, room, sa, sb };
}

describe('게임 서버', () => {
  it('잘못된 토큰은 접속을 거부한다', async () => {
    await boot();
    await expect(connect('x', 'forged')).rejects.toThrow('인증 실패');
  });

  it('방 생성 → 목록 → 코드 입장 → 준비 → 방장 시작', async () => {
    await boot();
    const [a, b, c] = await Promise.all([connect('alice'), connect('bob'), connect('carol')]);
    const room = await call<RoomView>((k) => a.emit('room:create', settings(), k));
    expect(room.code).toMatch(/^[A-Z2-9]{6}$/);
    await call<RoomView>((k) => c.emit('room:create', settings({ isPrivate: true }), k));
    const list = await call<{ code: string }[]>((k) => b.emit('room:list', k));
    expect(list.map((r) => r.code)).toEqual([room.code]);
    await expect(call((k) => b.emit('room:join', 'ZZZZZZ', k))).rejects.toThrow('찾을 수 없습니다');
    await expect(call((k) => a.emit('room:start', k))).rejects.toThrow('입장하지');
    await call((k) => b.emit('room:join', room.code, k));
    await expect(call((k) => a.emit('room:start', k))).rejects.toThrow('준비');
    await expect(call((k) => b.emit('room:start', k))).rejects.toThrow('방장');
    await expect(call((k) => b.emit('room:kick', 'alice', k))).rejects.toThrow('방장');
    await call((k) => b.emit('room:ready', true, k));
    const s = once<MatchStartPayload>(b, 'game:start');
    await call((k) => a.emit('room:start', k));
    expect((await s).controllers.map((x) => x.uid)).toEqual(['alice', 'bob']);
    await expect(call((k) => c.emit('room:join', room.code, k))).rejects.toThrow();
  });

  it('정원 초과, 라인업 없음, 방장 승계', async () => {
    await boot();
    const [a, b, c] = await Promise.all([connect('alice'), connect('bob'), connect('carol')]);
    const room = await call<RoomView>((k) => a.emit('room:create', settings(), k));
    gateway.noLineup.add('bob');
    await expect(call((k) => b.emit('room:join', room.code, k))).rejects.toThrow('편성');
    gateway.noLineup.delete('bob');
    await call((k) => b.emit('room:join', room.code, k));
    await expect(call((k) => c.emit('room:join', room.code, k))).rejects.toThrow('가득');
    const upd = once<RoomView>(b, 'room:update');
    await call((k) => a.emit('room:leave', k));
    expect((await upd).hostUid).toBe('bob');
  });

  it('두 클라이언트가 같은 스냅샷/점수를 받고, 위조 메시지로 결과를 바꿀 수 없다', async () => {
    await boot({ speed: 100 });
    const { a, b, sa, sb } = await startPvp();
    expect([sa.you, sb.you]).toEqual([0, 1]);
    const states: [MatchState[], MatchState[]] = [[], []];
    const snaps: [Map<number, string>, Map<number, string>] = [new Map(), new Map()];
    [a, b].forEach((c, i) => {
      c.on('game:state', (s) => states[i as 0 | 1].push(s));
      c.on('game:snap', (d) => { const s = decodeSnapshot(d); snaps[i as 0 | 1].set(s.tick, JSON.stringify(s)); });
    });
    // 존재하지 않는/권한 밖의 이벤트를 계속 보낸다
    const rawA = a as unknown as Socket;
    const spam = setInterval(() => {
      rawA.emit('game:state', { score: [99, 0] });
      rawA.emit('game:end', { winner: 0 });
      rawA.emit('game:input', { x: 1, score: 99 });
      rawA.emit('game:switch', -5);
    }, 50);
    const [ea, eb] = await Promise.all([once<MatchEndPayload>(a, 'game:end'), once<MatchEndPayload>(b, 'game:end')]);
    clearInterval(spam);
    expect(ea.match).toEqual(eb.match);
    expect(ea.match.reason).toBe('completed');
    const set = ea.match.setScores[0] as { home: number; away: number };
    expect(Math.max(set.home, set.away)).toBeGreaterThanOrEqual(15);
    expect(Math.max(set.home, set.away)).toBeLessThan(99);
    expect(states[0]).toEqual(states[1]);
    let shared = 0;
    for (const [t, s] of snaps[0]) { const o = snaps[1].get(t); if (o) { shared++; expect(o).toBe(s); } }
    expect(shared).toBeGreaterThan(50);
    expect(gateway.matches.size).toBe(1);
    const winnerReward = (ea.match.winner === 0 ? ea : eb).reward;
    expect(winnerReward?.coins).toBe(1200);
  });

  it('경기 중 재접속하면 같은 경기를 이어서 한다', async () => {
    await boot({ graceMs: 5000 });
    const { a, b, sb } = await startPvp();
    const dropped = once<{ uid: string; connected: boolean }>(a, 'game:peer');
    b.disconnect();
    expect(await dropped).toMatchObject({ uid: 'bob', connected: false });
    const back = once<{ connected: boolean }>(a, 'game:peer');
    const { port } = server.http.address() as AddressInfo;
    const b2: Client = io(`http://127.0.0.1:${port}`, { auth: { token: 'test:bob' }, transports: ['websocket'], forceNew: true });
    clients.push(b2);
    const resumed = await once<MatchStartPayload>(b2, 'game:start');
    expect(resumed.matchId).toBe(sb.matchId);
    expect(resumed.you).toBe(1);
    expect(await back).toMatchObject({ connected: true });
    expect(decodeSnapshot(await once<ArrayBuffer>(b2, 'game:snap')).tick).toBeGreaterThan(0);
  });

  it('유예 시간 안에 돌아오지 않으면 몰수패, 이탈자는 보상 없음', async () => {
    await boot();
    const { a, b } = await startPvp();
    const end = once<MatchEndPayload>(a, 'game:end');
    b.disconnect();
    const e = await end;
    expect(e.match).toMatchObject({ winner: 0, reason: 'forfeit' });
    expect(e.reward?.coins).toBe(1200);
  });

  it('둘 다 사라지면 기록 없이 폐기하고 방을 정리한다', async () => {
    await boot();
    const { a, b } = await startPvp();
    a.disconnect(); b.disconnect();
    await new Promise((r) => setTimeout(r, 900));
    expect(gateway.matches.size).toBe(0);
    expect(server.rooms.size).toBe(0);
  });

  it('AI 대전은 혼자 시작할 수 있다', async () => {
    await boot({ speed: 100 });
    const a = await connect('alice');
    await call((k) => a.emit('room:create', settings({ mode: 'ai' }), k));
    const end = once<MatchEndPayload>(a, 'game:end');
    await call((k) => a.emit('room:start', k));
    expect((await end).match.uids).toEqual(['alice', 'AI']);
  });

  it('친구에게만 초대와 접속 상태가 허용된다', async () => {
    await boot();
    const [a, b] = await Promise.all([connect('alice'), connect('bob')]);
    const room = await call<RoomView>((k) => a.emit('room:create', settings(), k));
    await expect(call((k) => a.emit('friend:invite', 'bob', k))).rejects.toThrow('친구');
    expect(await call((k) => a.emit('friend:presence', ['bob'], k))).toEqual({});
    gateway.friends.add('alice_bob');
    expect(await call((k) => a.emit('friend:presence', ['bob'], k))).toEqual({ bob: 'online' });
    const inv = once<{ code: string }>(b, 'friend:invited');
    await call((k) => a.emit('friend:invite', 'bob', k));
    expect((await inv).code).toBe(room.code);
  });

  it('같은 계정의 새 접속은 이전 접속을 대체한다', async () => {
    await boot();
    const a = await connect('alice');
    const room = await call<RoomView>((k) => a.emit('room:create', settings(), k));
    const replaced = once(a, 'session:replaced');
    const a2 = await connect('alice');
    await replaced;
    const joined = await call<RoomView>((k) => a2.emit('room:join', room.code, k));
    expect(joined.members[0]?.connected).toBe(true);
  });

  it('끊긴 사이 경기가 끝나면 돌아왔을 때 결과를 받는다', async () => {
    await boot({ graceMs: 5000 });
    const { a, b, sb } = await startPvp();
    b.disconnect();
    await once(a, 'game:peer');
    const ended = once(a, 'game:end');
    await call((k) => a.emit('room:leave', k));
    await ended;
    const { port } = server.http.address() as AddressInfo;
    const b2: Client = io(`http://127.0.0.1:${port}`, { auth: { token: 'test:bob' }, transports: ['websocket'], forceNew: true });
    clients.push(b2);
    const e = await once<MatchEndPayload>(b2, 'game:end');
    expect(e.match).toMatchObject({ id: sb.matchId, winner: 1, reason: 'forfeit' });
    expect(e.reward?.coins).toBe(1200);
  });

  it('입장 처리 중 방이 사라지면 입장을 거절한다', async () => {
    await boot();
    const [a, b] = await Promise.all([connect('alice'), connect('bob')]);
    const room = await call<RoomView>((k) => a.emit('room:create', settings(), k));
    const load = gateway.loadTeam.bind(gateway);
    gateway.loadTeam = async (uid, g) => { await new Promise((r) => setTimeout(r, 200)); return load(uid, g); };
    const joining = expect(call((k) => b.emit('room:join', room.code, k))).rejects.toThrow('찾을 수 없습니다');
    await new Promise((r) => setTimeout(r, 50));
    await call((k) => a.emit('room:leave', k));
    await joining;
    await call<RoomView>((k) => b.emit('room:create', settings(), k));
  });

  it('종료할 때 저장 중인 경기 결과를 기다린다', async () => {
    await boot();
    const { a } = await startPvp();
    const save = gateway.saveMatch.bind(gateway);
    gateway.saveMatch = async (m, f) => { await new Promise((r) => setTimeout(r, 300)); return save(m, f); };
    await call((k) => a.emit('room:leave', k));
    await server.close();
    expect(gateway.matches.size).toBe(1);
  });

  it('상태 확인 주소는 Cloud Run 예약 경로(z 로 끝남)를 피한다', async () => {
    await boot();
    const { port } = server.http.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/health`);
    expect(await res.json()).toMatchObject({ ok: true });
  });
});
