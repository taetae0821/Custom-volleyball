import { randomInt, randomUUID } from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import {
  AWAY_COLORS, buildAiTeam, HOME_COLORS, LOBBY_GRACE_MS, RECONNECT_GRACE_MS, SNAPSHOT_EVERY_TICKS,
  type ClientToServer, type MatchDoc, type MatchEndPayload, type MatchReward, type MatchStartPayload, type MatchTeam, type RoomListItem, type RoomSettings,
  type RoomView, type ServerToClient,
} from '@cv/shared';
import { encodeSnapshot, MatchSim, sanitizeInput, type Side } from '@cv/shared/sim';
import { UserError, type DataGateway } from './gateway/types';

export type GameServer = Server<ClientToServer, ServerToClient>;
export type GameSocket = Socket<ClientToServer, ServerToClient, Record<string, never>, { uid: string; name: string }>;

interface Member {
  uid: string;
  name: string;
  side: Side;
  ready: boolean;
  socket: GameSocket | null;
  teamName: string;
  teamOverall: number;
  team: MatchTeam | null;
  rtt: number | null;
  assist: boolean;
  dropTimer: NodeJS.Timeout | null;
  /** 아직 클라이언트가 받았다고 확인하지 않은 경기 결과 */
  pendingEnd: MatchEndPayload | null;
}

interface LiveMatch {
  id: string;
  sim: MatchSim;
  start: Omit<MatchStartPayload, 'you' | 'state' | 'assist'>;
  startedAt: number;
  sentVersion: number;
  forfeitedBy: string | null;
  finishing: boolean;
}

export interface RoomHooks {
  gateway: DataGateway;
  /** 방이 비어 삭제될 때 */
  onEmpty: (room: Room) => void;
  onMemberGone: (uid: string) => void;
  log: (msg: string, err?: unknown) => void;
  /** 결과 저장 작업. 서버는 종료하기 전에 끝나기를 기다린다 */
  onSaving?: (saving: Promise<unknown>) => void;
  graceMs?: number;
  lobbyGraceMs?: number;
}

/** 방 1개 = 대기실 + 경기. 경기의 모든 판정은 이 안의 MatchSim 이 내린다. */
export class Room {
  readonly perSide = 1;
  hostUid = '';
  private readonly members = new Map<string, Member>();
  private match: LiveMatch | null = null;
  private starting = false;
  private closed = false;

  constructor(readonly code: string, public settings: RoomSettings, private readonly hooks: RoomHooks) {}

  get capacity(): number { return this.settings.mode === 'ai' ? 1 : this.perSide * 2; }
  get size(): number { return this.members.size; }
  get playing(): boolean { return this.match !== null; }
  has(uid: string): boolean { return this.members.has(uid); }

  view(): RoomView {
    return {
      code: this.code, hostUid: this.hostUid, status: this.match ? 'playing' : 'waiting', settings: this.settings, perSide: this.perSide,
      members: [...this.members.values()].map((m) => ({
        uid: m.uid, name: m.name, side: m.side, ready: m.ready, connected: m.socket !== null,
        teamName: m.teamName, teamOverall: m.teamOverall, ping: m.rtt,
      })),
    };
  }
  listItem(): RoomListItem {
    return {
      code: this.code, name: this.settings.name, hostName: this.members.get(this.hostUid)?.name ?? '', gender: this.settings.gender,
      format: this.settings.format, players: this.members.size, capacity: this.capacity, status: this.match ? 'playing' : 'waiting',
    };
  }

  private broadcast(notice?: string): void {
    const v = this.view();
    for (const m of this.members.values()) m.socket?.emit('room:update', v, notice);
  }

  // ── 입장/퇴장 ──

  async join(socket: GameSocket): Promise<void> {
    const { uid, name } = socket.data;
    if (this.match || this.starting) throw new UserError('이미 경기가 진행 중인 방입니다.');
    if (this.members.size >= this.capacity) throw new UserError('방이 가득 찼습니다.');
    const loaded = await this.hooks.gateway.loadTeam(uid, this.settings.gender);
    // loadTeam 을 기다리는 동안 상태가 바뀌었을 수 있다
    if (this.closed) throw new UserError('방을 찾을 수 없습니다. 코드를 확인하세요.');
    if (this.match || this.starting || this.members.size >= this.capacity) throw new UserError('방이 가득 찼습니다.');
    const home = [...this.members.values()].filter((m) => m.side === 0).length;
    this.members.set(uid, {
      uid, name, side: home < this.perSide ? 0 : 1, ready: false, socket, teamName: loaded.team.name, teamOverall: loaded.overall,
      team: loaded.team, rtt: null, assist: true, dropTimer: null, pendingEnd: null,
    });
    if (!this.hostUid) this.hostUid = uid;
    this.broadcast();
  }

  leave(uid: string, notice?: string): void {
    const m = this.members.get(uid);
    if (!m) return;
    if (this.match && !this.match.finishing) {
      this.match.forfeitedBy = uid;
      this.match.sim.forfeit(m.side);
      void this.finish();
    }
    this.remove(m, notice);
  }

  private remove(m: Member, notice?: string): void {
    if (m.dropTimer) clearTimeout(m.dropTimer);
    this.members.delete(m.uid);
    this.hooks.onMemberGone(m.uid);
    m.socket?.emit('room:update', null, notice);
    if (this.hostUid === m.uid) this.hostUid = this.members.keys().next().value ?? '';
    if (this.members.size === 0) {
      if (this.match && !this.match.finishing) this.disposeMatch();
      this.hooks.onEmpty(this);
    } else this.broadcast(`${m.name} 님이 나갔습니다.`);
  }

  // ── 연결 끊김/재접속 ──

  disconnected(uid: string): void {
    const m = this.members.get(uid);
    if (!m) return;
    m.socket = null;
    m.rtt = null;
    const grace = this.match ? (this.hooks.graceMs ?? RECONNECT_GRACE_MS) : (this.hooks.lobbyGraceMs ?? LOBBY_GRACE_MS);
    if (this.match) {
      this.match.sim.setConnected(uid, false);
      this.notifyPeer(uid, false, grace);
    } else m.ready = false;
    if (m.dropTimer) clearTimeout(m.dropTimer);
    m.dropTimer = setTimeout(() => this.graceExpired(uid), grace);
    this.broadcast();
  }

  private graceExpired(uid: string): void {
    const m = this.members.get(uid);
    if (!m || m.socket) return;
    const anyoneHere = [...this.members.values()].some((x) => x.socket);
    if (this.match && !this.match.finishing && !anyoneHere) {
      // 아무도 없는 경기는 결과를 기록하지 않고 폐기한다
      this.hooks.log(`match ${this.match.id} abandoned`);
      this.disposeMatch();
    }
    this.leave(uid);
  }

  reconnect(socket: GameSocket): void {
    const m = this.members.get(socket.data.uid);
    if (!m) return;
    if (m.dropTimer) clearTimeout(m.dropTimer);
    m.dropTimer = null;
    m.socket = socket;
    if (this.match) {
      this.match.sim.setConnected(m.uid, true);
      this.sendStart(m);
      this.notifyPeer(m.uid, true, 0);
    } else this.deliverEnd(m); // 끊긴 사이 끝난 경기의 결과
    this.broadcast();
  }

  /** 받았다는 확인이 올 때까지 결과를 보관한다. 확인이 없으면 재접속할 때 다시 보낸다. */
  private deliverEnd(m: Member): void {
    const payload = m.pendingEnd;
    if (!payload) return;
    m.socket?.timeout(5000).emit('game:end', payload, (err: Error | null) => {
      if (!err && m.pendingEnd === payload) m.pendingEnd = null;
    });
  }

  private notifyPeer(uid: string, connected: boolean, graceMs: number): void {
    for (const o of this.members.values()) if (o.uid !== uid) o.socket?.emit('game:peer', { uid, connected, graceMs });
  }

  setRtt(uid: string, rtt: number): void {
    const m = this.members.get(uid);
    if (!m) return;
    m.rtt = rtt;
    const all: Record<string, number> = {};
    for (const x of this.members.values()) if (x.rtt !== null) all[x.uid] = x.rtt;
    for (const x of this.members.values()) x.socket?.emit('net:rtt', all);
  }

  // ── 대기실 ──

  setReady(uid: string, ready: boolean): void {
    const m = this.members.get(uid);
    if (!m || this.match) return;
    m.ready = ready;
    this.broadcast();
  }

  private requireHost(uid: string): void {
    if (uid !== this.hostUid) throw new UserError('방장만 할 수 있습니다.');
    if (this.match || this.starting) throw new UserError('경기 중에는 할 수 없습니다.');
  }

  async updateSettings(uid: string, s: RoomSettings): Promise<void> {
    this.requireHost(uid);
    if (s.mode !== this.settings.mode) throw new UserError('대전 방식은 바꿀 수 없습니다.');
    if (s.gender !== this.settings.gender) {
      const loaded = await Promise.all([...this.members.values()].map(async (m) => {
        try { return { m, t: await this.hooks.gateway.loadTeam(m.uid, s.gender) }; }
        catch (e) { throw e instanceof UserError ? new UserError(`${m.name}: ${e.message}`) : e; }
      }));
      for (const { m, t } of loaded) { m.team = t.team; m.teamName = t.team.name; m.teamOverall = t.overall; }
    }
    this.settings = s;
    for (const m of this.members.values()) m.ready = false;
    this.broadcast('방 설정이 변경되었습니다.');
  }

  kick(uid: string, target: string): void {
    this.requireHost(uid);
    const m = this.members.get(target);
    if (!m || target === uid) throw new UserError('내보낼 수 없는 대상입니다.');
    this.remove(m, '방장이 내보냈습니다.');
  }

  async start(uid: string): Promise<void> {
    this.requireHost(uid);
    if (this.members.size < this.capacity) throw new UserError('상대가 아직 입장하지 않았습니다.');
    for (const m of this.members.values()) {
      if (!m.socket) throw new UserError(`${m.name} 님의 연결이 끊겨 있습니다.`);
      if (m.uid !== uid && !m.ready) throw new UserError('모든 참가자가 준비를 완료해야 합니다.');
    }
    this.starting = true;
    try {
      // 대기 중 라인업을 바꿨을 수 있으므로 시작 직전에 다시 읽는다
      for (const m of [...this.members.values()]) {
        const t = await this.hooks.gateway.loadTeam(m.uid, this.settings.gender);
        m.team = t.team; m.teamName = t.team.name; m.teamOverall = t.overall;
      }
      if (this.members.size < this.capacity) throw new UserError('참가자가 나가 경기를 시작할 수 없습니다.');
      this.beginMatch();
    } finally { this.starting = false; }
  }

  private beginMatch(): void {
    const seed = randomInt(2 ** 31);
    const list = [...this.members.values()].sort((a, b) => a.side - b.side);
    const teamOf = (side: Side): MatchTeam => {
      const t = list.find((m) => m.side === side)?.team;
      if (t) return { ...t, ...(side === 0 ? HOME_COLORS : AWAY_COLORS) };
      return buildAiTeam(this.settings.gender, this.settings.aiLevel, seed);
    };
    const teams: [MatchTeam, MatchTeam] = [teamOf(0), teamOf(1)];
    const sim = new MatchSim({
      seed, gender: this.settings.gender, format: this.settings.format, teams,
      controllers: list.map((m) => ({ id: m.uid, side: m.side, assist: m.assist })),
      aiLevel: this.settings.mode === 'ai' ? this.settings.aiLevel : 0.5,
    });
    const id = randomUUID();
    this.match = {
      id, sim, startedAt: Date.now(), sentVersion: 0, forfeitedBy: null, finishing: false,
      start: {
        matchId: id, gender: this.settings.gender, format: this.settings.format, mode: this.settings.mode, teams,
        controllers: list.map((m) => ({ uid: m.uid, name: m.name, side: m.side })),
      },
    };
    // 시작 처리 도중 끊긴 유저가 있을 수 있다
    for (const m of list) { m.pendingEnd = null; if (!m.socket) sim.setConnected(m.uid, false); this.sendStart(m); }
    this.broadcast();
  }

  private sendStart(m: Member): void {
    if (!this.match) return;
    const { start, sim } = this.match;
    m.socket?.emit('game:start', { ...start, you: start.controllers.findIndex((c) => c.uid === m.uid), assist: m.assist, state: sim.getState() });
  }

  // ── 경기 입력 (값은 모두 검증 후 사용) ──

  input(uid: string, raw: unknown): void {
    const i = sanitizeInput(raw);
    if (i) this.match?.sim.setInput(uid, i);
  }
  switchSlot(uid: string, slot: unknown): void {
    if (typeof slot === 'number') this.match?.sim.switchTo(uid, slot);
  }
  setAssist(uid: string, on: boolean): void {
    const m = this.members.get(uid);
    if (!m) return;
    m.assist = on;
    this.match?.sim.setAssist(uid, on);
  }
  substitute(uid: string, slot: unknown, incoming: unknown): void {
    const m = this.members.get(uid);
    if (!m || !this.match) throw new UserError('진행 중인 경기가 없습니다.');
    if (typeof slot !== 'number' || typeof incoming !== 'string') throw new UserError('잘못된 요청입니다.');
    const err = this.match.sim.substitute(m.side, slot, incoming);
    if (err) throw new UserError(err);
  }

  /** 60Hz 로 호출된다. */
  step(): void {
    const match = this.match;
    if (!match || match.finishing) return;
    const { sim } = match;
    sim.step();
    const events = sim.drainEvents();
    const sockets = [...this.members.values()].flatMap((m) => (m.socket ? [m.socket] : []));
    // 접촉이 일어난 틱은 주기와 상관없이 바로 보내 공 궤적 오차를 줄인다
    const hit = events.some((e) => e.t === 'hit' || e.t === 'net');
    if (hit || sim.tick % SNAPSHOT_EVERY_TICKS === 0) {
      const data = Buffer.from(encodeSnapshot(sim.getSnapshot())) as unknown as ArrayBuffer;
      for (const s of sockets) (hit ? s : s.volatile).emit('game:snap', data);
    }
    if (events.length > 0) for (const s of sockets) s.emit('game:events', events);
    if (sim.stateVersion !== match.sentVersion) {
      match.sentVersion = sim.stateVersion;
      const state = sim.getState();
      for (const s of sockets) s.emit('game:state', state);
    }
    if (sim.phase === 'matchEnd') void this.finish();
  }

  private async finish(): Promise<void> {
    const match = this.match;
    if (!match || match.finishing) return;
    match.finishing = true;
    const { sim } = match;
    const winner = sim.winner ?? 0;
    const at = (side: Side) => match.start.controllers.find((c) => c.side === side);
    const state = sim.getState();
    const setScores = state.setScores.map(([home, away]) => ({ home, away }));
    if (match.forfeitedBy) setScores.push({ home: state.score[0], away: state.score[1] });
    const doc: MatchDoc = {
      id: match.id, uids: [at(0)?.uid ?? 'AI', at(1)?.uid ?? 'AI'],
      names: [match.start.teams[0].name, match.start.teams[1].name], gender: match.start.gender, mode: match.start.mode,
      setScores, setsWon: state.setsWon, winner, reason: match.forfeitedBy ? 'forfeit' : 'completed', stats: state.stats,
      startedAt: match.startedAt, endedAt: Date.now(),
    };
    const recipients = [...this.members.values()];
    const saving = this.save(doc, match.forfeitedBy);
    this.hooks.onSaving?.(saving);
    const rewards = await saving;
    for (const m of recipients) {
      m.pendingEnd = { match: doc, reward: rewards?.[m.uid] ?? null, saved: rewards !== null };
      this.deliverEnd(m);
    }
    this.disposeMatch();
    for (const m of [...this.members.values()]) {
      m.ready = false;
      if (!m.socket && !m.dropTimer) this.leave(m.uid);
    }
    if (this.members.size > 0) this.broadcast();
  }

  /** saveMatch 는 멱등이므로 일시적인 장애에는 안전하게 재시도한다 */
  private async save(doc: MatchDoc, forfeitedBy: string | null): Promise<Record<string, MatchReward> | null> {
    for (let i = 0; i < 4; i++) {
      try { return await this.hooks.gateway.saveMatch(doc, forfeitedBy); }
      catch (e) {
        this.hooks.log(`saveMatch ${doc.id} attempt ${i + 1} failed`, e);
        if (i < 3) await new Promise((r) => setTimeout(r, 300 * 2 ** i));
      }
    }
    this.hooks.log(`UNSAVED_MATCH ${JSON.stringify(doc)}`);
    return null;
  }

  private disposeMatch(): void {
    this.match?.sim.dispose();
    this.match = null;
  }

  dispose(): void {
    this.closed = true;
    for (const m of this.members.values()) if (m.dropTimer) clearTimeout(m.dropTimer);
    this.disposeMatch();
    this.members.clear();
  }
}
