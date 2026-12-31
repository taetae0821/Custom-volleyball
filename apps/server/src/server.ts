import { randomInt } from 'node:crypto';
import { createServer, type Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { ROOM_CODE_CHARS, ROOM_CODE_LENGTH, sanitizeRoomSettings, type Ack } from '@cv/shared';
import { DT, initPhysics } from '@cv/shared/sim';
import type { Api } from './api';
import { UserError, type DataGateway } from './gateway/types';
import { createHttpHandler } from './http';
import { Room, type GameServer, type GameSocket, type RoomHooks } from './room';

export interface ServerOptions {
  gateway: DataGateway;
  origins: string[];
  api?: Api;
  clientDir?: string;
  /** 받을 주소. 비우면 모든 네트워크에서 받는다 */
  host?: string;
  graceMs?: number;
  lobbyGraceMs?: number;
  /** 테스트에서 경기 시간을 빨리 감기 위한 배속 */
  speed?: number;
  quiet?: boolean;
}
export interface RunningServer { http: HttpServer; io: GameServer; rooms: ReadonlyMap<string, Room>; close: () => Promise<void> }

/** 초당 허용 횟수를 넘는 메시지는 버린다. */
class RateLimiter {
  private windowStart = 0;
  private count = 0;
  constructor(private readonly perSecond: number) {}
  allow(now = Date.now()): boolean {
    if (now - this.windowStart >= 1000) { this.windowStart = now; this.count = 0; }
    return ++this.count <= this.perSecond;
  }
}

export async function startGameServer(port: number, opts: ServerOptions): Promise<RunningServer> {
  await initPhysics();
  const log = (msg: string, err?: unknown) => { if (!opts.quiet) console.log(`[game] ${msg}`, err ?? ''); };
  const rooms = new Map<string, Room>();
  const roomOf = new Map<string, Room>();
  const online = new Map<string, GameSocket>();
  const saving = new Set<Promise<unknown>>();

  const http = createServer(createHttpHandler({
    gateway: opts.gateway, origins: opts.origins, api: opts.api, clientDir: opts.clientDir, log,
    health: () => ({ ok: true, rooms: rooms.size, online: online.size }),
  }));
  const io: GameServer = new Server(http, {
    cors: { origin: opts.origins }, maxHttpBufferSize: 16 * 1024, perMessageDeflate: false, pingInterval: 5000, pingTimeout: 5000,
  });

  const hooks: RoomHooks = {
    gateway: opts.gateway, log, graceMs: opts.graceMs, lobbyGraceMs: opts.lobbyGraceMs,
    onEmpty: (r) => { rooms.delete(r.code); r.dispose(); },
    onMemberGone: (uid) => { roomOf.delete(uid); },
    onSaving: (p) => { saving.add(p); void p.finally(() => saving.delete(p)); },
  };

  const newCode = (): string => {
    for (;;) {
      const code = Array.from({ length: ROOM_CODE_LENGTH }, () => ROOM_CODE_CHARS[randomInt(ROOM_CODE_CHARS.length)]).join('');
      if (!rooms.has(code)) return code;
    }
  };

  io.use(async (socket, next) => {
    try {
      const token: unknown = socket.handshake.auth.token;
      if (typeof token !== 'string') throw new UserError('로그인이 필요합니다.');
      const id = await opts.gateway.verifyToken(token);
      (socket as GameSocket).data = id;
      next();
    } catch (e) {
      log('auth rejected', e instanceof Error ? e.message : e);
      next(new Error(e instanceof UserError ? e.message : '인증에 실패했습니다. 다시 로그인하세요.'));
    }
  });

  io.on('connection', (raw) => {
    const socket = raw as GameSocket;
    const { uid } = socket.data;
    const commands = new RateLimiter(20);
    const inputs = new RateLimiter(120);

    // 계정당 접속 1개. 새 접속이 기존 접속을 대체한다
    const old = online.get(uid);
    online.set(uid, socket);
    if (old && old !== socket) { old.emit('session:replaced'); old.disconnect(true); }
    const current = roomOf.get(uid);
    if (current) current.reconnect(socket);
    else socket.emit('room:update', null);

    /** 공통 처리: 속도 제한, 오류 → ack 변환 */
    const run = <T>(ack: Ack<T>, fn: () => T | Promise<T>): void => {
      if (typeof ack !== 'function') return;
      if (!commands.allow()) { ack({ ok: false, error: '요청이 너무 많습니다. 잠시 후 다시 시도하세요.' }); return; }
      void (async () => {
        try { ack({ ok: true, data: await fn() }); }
        catch (e) {
          if (!(e instanceof UserError)) log('command failed', e);
          ack({ ok: false, error: e instanceof UserError ? e.message : '서버 오류가 발생했습니다.' });
        }
      })();
    };
    const myRoom = (): Room => {
      const r = roomOf.get(uid);
      if (!r) throw new UserError('참가 중인 방이 없습니다.');
      return r;
    };
    const enter = async (room: Room) => {
      if (roomOf.has(uid)) throw new UserError('이미 다른 방에 참가 중입니다.');
      roomOf.set(uid, room); // 동시 요청으로 두 방에 들어가는 것을 막기 위해 먼저 점유
      try {
        await room.join(socket);
        if (!socket.connected) room.disconnected(uid);
      } catch (e) { roomOf.delete(uid); throw e; }
    };

    socket.on('room:list', (ack) => run(ack, () =>
      [...rooms.values()].filter((r) => !r.settings.isPrivate && r.settings.mode === 'pvp' && r.size > 0).map((r) => r.listItem()).slice(0, 100)));

    socket.on('room:create', (rawSettings, ack) => run(ack, async () => {
      const settings = sanitizeRoomSettings(rawSettings);
      if (!settings) throw new UserError('방 설정이 올바르지 않습니다.');
      const room = new Room(newCode(), settings, hooks);
      rooms.set(room.code, room);
      try { await enter(room); } catch (e) { rooms.delete(room.code); throw e; }
      return room.view();
    }));

    socket.on('room:join', (code, ack) => run(ack, async () => {
      const room = typeof code === 'string' ? rooms.get(code.trim().toUpperCase()) : undefined;
      if (!room) throw new UserError('방을 찾을 수 없습니다. 코드를 확인하세요.');
      if (!room.has(uid)) await enter(room);
      return room.view();
    }));
    socket.on('room:leave', (ack) => run(ack, () => { roomOf.get(uid)?.leave(uid); return null; }));
    socket.on('room:ready', (ready, ack) => run(ack, () => { myRoom().setReady(uid, ready === true); return null; }));
    socket.on('room:settings', (s, ack) => run(ack, async () => {
      const settings = sanitizeRoomSettings(s);
      if (!settings) throw new UserError('방 설정이 올바르지 않습니다.');
      await myRoom().updateSettings(uid, settings);
      return null;
    }));
    socket.on('room:kick', (target, ack) => run(ack, () => { myRoom().kick(uid, String(target)); return null; }));
    socket.on('room:start', (ack) => run(ack, async () => { await myRoom().start(uid); return null; }));

    socket.on('friend:presence', (uids, ack) => run(ack, async () => {
      const out: Record<string, 'online' | 'playing' | 'offline'> = {};
      const list = Array.isArray(uids) ? [...new Set(uids.filter((u): u is string => typeof u === 'string'))].slice(0, 100) : [];
      await Promise.all(list.map(async (u) => {
        if (!(await opts.gateway.areFriends(uid, u))) return;
        out[u] = !online.has(u) ? 'offline' : roomOf.get(u)?.playing ? 'playing' : 'online';
      }));
      return out;
    }));
    socket.on('friend:invite', (target, ack) => run(ack, async () => {
      const room = myRoom();
      if (typeof target !== 'string' || !(await opts.gateway.areFriends(uid, target))) throw new UserError('친구에게만 초대를 보낼 수 있습니다.');
      const peer = online.get(target);
      if (!peer) throw new UserError('친구가 접속 중이 아닙니다. 방 코드를 공유하세요.');
      peer.emit('friend:invited', { fromUid: uid, fromName: socket.data.name, code: room.code, roomName: room.settings.name });
      return null;
    }));

    socket.on('game:input', (i) => { if (inputs.allow()) roomOf.get(uid)?.input(uid, i); });
    socket.on('game:switch', (slot) => { if (commands.allow()) roomOf.get(uid)?.switchSlot(uid, slot); });
    socket.on('game:assist', (on) => { if (commands.allow()) roomOf.get(uid)?.setAssist(uid, on === true); });
    socket.on('game:sub', (slot, incoming, ack) => run(ack, () => { myRoom().substitute(uid, slot, incoming); return null; }));

    const measure = () => {
      const t = performance.now();
      socket.timeout(4000).emit('net:ping', (err: Error | null) => {
        if (!err) roomOf.get(uid)?.setRtt(uid, Math.round(performance.now() - t));
      });
    };
    const pinger = setInterval(measure, 2000);
    socket.on('disconnect', () => {
      clearInterval(pinger);
      if (online.get(uid) === socket) {
        online.delete(uid);
        roomOf.get(uid)?.disconnected(uid);
      }
    });
  });

  // 고정 60Hz 루프. 타이머가 밀리면 최대 0.25초까지만 따라잡는다
  let last = performance.now();
  let acc = 0;
  const speed = opts.speed ?? 1;
  const loop = setInterval(() => {
    const now = performance.now();
    acc = Math.min(acc + ((now - last) / 1000) * speed, 0.25 * speed);
    last = now;
    while (acc >= DT) {
      acc -= DT;
      for (const r of rooms.values()) {
        try { r.step(); } catch (e) { log(`room ${r.code} step failed`, e); }
      }
    }
  }, 1000 / 120);

  await new Promise<void>((resolve) => http.listen(port, opts.host, resolve));
  let closing: Promise<void> | null = null;
  return {
    http, io, rooms,
    close: () => closing ??= (async () => {
      clearInterval(loop);
      // 저장 중인 결과를 잃지 않게 기다린다. Cloud Run 은 SIGTERM 10초 뒤 강제 종료한다
      if (saving.size > 0) await Promise.race([Promise.allSettled([...saving]), new Promise((r) => setTimeout(r, 8000))]);
      await io.close();
      for (const r of rooms.values()) r.dispose();
      rooms.clear();
    })(),
  };
}
