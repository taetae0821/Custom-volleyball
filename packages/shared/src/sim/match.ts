import type { Gender, MatchPlayer, MatchTeam, TeamMatchStats } from '../domain/types';
import { Rng } from '../domain/rng';
import { hasTrait } from '../domain/traits';
import {
  chooseAttacker, chooseAttackTarget, chooseServeTarget, COURT_CLAMP, defenseSpots, formationSpot, offenseSpots,
  reachDeficit, reactionTicks, SETTER_SPOT, steer, type AiView, type Spot,
} from './ai';
import { flightAt, landing, solveArc, solveDrive, timeAtHeight, velocityAt, type Flight } from './ballistics';
import {
  BALL_RADIUS, clamp, clamp01, COURT, DT, NET_HEIGHT, other, secs, signOf, TICK_RATE, type Side, type Vec3,
} from './constants';
import { BallWorld } from './physics';
import { diveReach, jumpHeight, maxSpeed, SimPlayer, standingReach, timeToPeak } from './player';
import {
  Btn, NEUTRAL_INPUT, type HitKind, type MatchState, type Phase, type PlayerInput, type PlayerSnap, type RallyReason,
  type ServeStage, type SimEvent, type Snapshot,
} from './protocol';
import {
  crossingFault, FORMATS, hasPositionFault, isFrontRow, isInCourt, liberoSlot, pointsToWin, rotationPosition, setWinner,
  slotAtPosition, SubstitutionBook, type FormatId,
} from './rules';

/** 한 명의 조작 주체. 팀당 여러 명을 넣으면 그대로 2대2~6대6 이 된다. */
export interface ControllerSpec {
  id: string;
  side: Side;
  /** 자동 전환 + 이동 보조 + 자동 받기 */
  assist: boolean;
  /** 이 컨트롤러가 다룰 수 있는 자리. 생략하면 6자리 전부 */
  slots?: number[];
}
interface Controller extends ControllerSpec {
  slot: number;
  input: PlayerInput;
  prevButtons: number;
  /** 접속이 끊긴 동안에는 AI 가 대신 조작한다 */
  connected: boolean;
  pressTick: number;
  releaseTick: number;
  /** 연타 방지 계수 */
  spam: number;
  /** 서브를 연속으로 흘려보낸 횟수. 2회 이상이면 자리 비움으로 보고 AI 가 서브를 대신한다 */
  missedServes: number;
}

export interface MatchOptions {
  seed: number;
  gender: Gender;
  format: FormatId;
  teams: [MatchTeam, MatchTeam];
  controllers: ControllerSpec[];
  /** AI 난이도 0(쉬움)~1(어려움) */
  aiLevel?: number;
}

/** 다음에 공을 다룰 선수와 지점 */
interface Plan {
  side: Side;
  slot: number;
  touch: 1 | 2 | 3;
  x: number;
  z: number;
  y: number;
  tick: number;
  startTick: number;
}
interface Attack { side: Side; slot: number; x: number; z: number; y: number; tick: number }

const FRESH_STATS = (): TeamMatchStats => ({ kills: 0, blocks: 0, aces: 0, digs: 0, errors: 0 });

/**
 * 서버 권위 배구 시뮬레이션. 60Hz 고정 틱, 시드 난수만 사용한다.
 * 게임 서버(온라인)와 브라우저(오프라인 연습)가 같은 클래스를 실행한다.
 */
export class MatchSim implements AiView {
  readonly rng: Rng;
  readonly netHeight: number;
  readonly players: [SimPlayer[], SimPlayer[]];
  tick = 0;
  phase: Phase = 'preServe';
  score: [number, number] = [0, 0];
  setsWon: [number, number] = [0, 0];
  setScores: [number, number][] = [];
  serving: Side = 0;
  winner: Side | null = null;
  stats: [TeamMatchStats, TeamMatchStats] = [FRESH_STATS(), FRESH_STATS()];

  private readonly world: BallWorld;
  private readonly gender: Gender;
  private readonly format: FormatId;
  private readonly teams: [MatchTeam, MatchTeam];
  private readonly controllers: Controller[];
  private readonly aiLevel: number;
  private rotations: [number, number] = [0, 0];
  /** 리베로를 제외한, 자리별 정규 선수 */
  private regular: [MatchPlayer[], MatchPlayer[]];
  private subs: [SubstitutionBook, SubstitutionBook] = [new SubstitutionBook(), new SubstitutionBook()];
  private firstServer: Side;
  private phaseTick = 0;
  private version = 1;
  private lastPoint: MatchState['lastPoint'] = null;
  private events: SimEvent[] = [];
  private disposed = false;

  private flight: Flight = { p: { x: 0, y: 1, z: 9 }, v: { x: 0, y: 0, z: 0 }, gScale: 1, driftX: 0 };
  private flightTick = 0;
  private ball: Vec3 = { x: 0, y: 1, z: 9 };
  private prevBall: Vec3 = { x: 0, y: 1, z: 9 };
  private live = false;

  private touches = 0;
  private touchSide: Side = 0;
  private lastToucher: SimPlayer | null = null;
  private lastKind: HitKind = 'serve';
  private lastAttackerName: string | null = null;
  private crossed = false;
  private blockTried = new Set<number>();
  private liberoFrontSet = false;
  private passQuality = 1;

  private plan: Plan | null = null;
  private attack: Attack | null = null;
  private leaveOut = false;

  private serveStage: ServeStage = 'none';
  private servePower = 0;
  private serveIdealTick = 0;
  private serveJump = false;
  private serveChargeTick = 0;
  private aiServeTick = 0;
  private aiServeError = 0;

  constructor(opts: MatchOptions) {
    this.rng = new Rng(opts.seed);
    this.gender = opts.gender;
    this.netHeight = NET_HEIGHT[opts.gender];
    this.format = opts.format;
    this.teams = opts.teams;
    this.aiLevel = clamp01(opts.aiLevel ?? 0.6);
    for (const t of opts.teams) if (t.starters.length !== 6) throw new Error('선발은 6명이어야 합니다');
    this.world = new BallWorld(this.netHeight);
    this.regular = [[...opts.teams[0].starters], [...opts.teams[1].starters]];
    const make = (side: Side) => opts.teams[side].starters.map((p, i) => new SimPlayer(side, i, p));
    this.players = [make(0), make(1)];
    this.controllers = opts.controllers.map((c) => ({
      ...c, slot: c.slots?.[0] ?? 0, input: { ...NEUTRAL_INPUT }, prevButtons: 0, connected: true,
      pressTick: -999, releaseTick: -999, spam: 1, missedServes: 0,
    }));
    this.firstServer = this.rng.next() < 0.5 ? 0 : 1;
    this.serving = this.firstServer;
    this.beginPreServe(true);
  }

  // ───────────────────────── 외부 API ─────────────────────────

  setInput(controllerId: string, input: PlayerInput): void {
    const c = this.controllers.find((x) => x.id === controllerId);
    if (c) c.input = input;
  }

  setConnected(controllerId: string, connected: boolean): void {
    const c = this.controllers.find((x) => x.id === controllerId);
    if (!c) return;
    c.connected = connected;
    c.input = { ...NEUTRAL_INPUT, seq: c.input.seq };
    c.prevButtons = 0;
  }

  setAssist(controllerId: string, assist: boolean): void {
    const c = this.controllers.find((x) => x.id === controllerId);
    if (c) c.assist = assist;
  }

  /** 선수 전환. 서브 중이거나 다른 유저가 쓰는 자리, 공중 동작 중에는 거부된다. */
  switchTo(controllerId: string, slot: number): boolean {
    const c = this.controllers.find((x) => x.id === controllerId);
    if (!c || !Number.isInteger(slot) || slot < 0 || slot > 5) return false;
    if (this.phase === 'preServe' && c.side === this.serving && this.serveStage !== 'none') return false;
    return this.assignSlot(c, slot);
  }

  /** 랠리 사이에만 가능한 선수 교체. 성공 시 null, 실패 시 사유 */
  substitute(side: Side, slot: number, incomingId: string): string | null {
    if (this.phase !== 'preServe' || this.serveStage === 'toss') return '선수 교체는 랠리 사이에만 가능합니다.';
    const current = this.regular[side][slot];
    if (!current) return '잘못된 자리입니다.';
    const team = this.teams[side];
    const incoming = [...team.bench, ...team.starters].find((p) => p.id === incomingId);
    if (!incoming || this.regular[side].some((p) => p.id === incomingId)) return '투입할 수 없는 선수입니다.';
    const err = this.subs[side].check(slot, current, incoming);
    if (err) return err;
    this.subs[side].apply(slot, current, incoming);
    this.regular[side][slot] = incoming;
    this.seatPlayers();
    this.emit({ t: 'sub', tick: this.tick, side, out: current.name, in: incoming.name });
    this.version++;
    return null;
  }

  /** 상대 이탈 등으로 경기를 즉시 끝낸다. */
  forfeit(loser: Side): void {
    if (this.phase === 'matchEnd') return;
    this.winner = other(loser);
    this.emit({ t: 'match', tick: this.tick, side: this.winner });
    this.setPhase('matchEnd');
  }

  drainEvents(): SimEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  posOf(side: Side, slot: number): number { return rotationPosition(slot, this.rotations[side]); }

  getState(): MatchState {
    return {
      version: this.version, phase: this.phase, score: [...this.score], setsWon: [...this.setsWon],
      setScores: this.setScores.map((s) => [...s] as [number, number]),
      target: pointsToWin(FORMATS[this.format], this.setsWon), serving: this.serving, rotations: [...this.rotations],
      onCourt: [this.players[0].map((p) => p.who.id), this.players[1].map((p) => p.who.id)],
      subsUsed: [this.subs[0].used, this.subs[1].used], winner: this.winner, lastPoint: this.lastPoint,
      stats: [{ ...this.stats[0] }, { ...this.stats[1] }],
    };
  }
  get stateVersion(): number { return this.version; }

  getSnapshot(): Snapshot {
    const snap = (p: SimPlayer): PlayerSnap => ({
      x: p.x, y: p.y, z: p.z, vx: p.vx, vz: p.vz, facing: p.facing, anim: p.anim,
      animAge: Math.min(2.55, (this.tick - p.animTick) * DT),
    });
    const v = this.live ? this.world.velocity : { x: 0, y: 0, z: 0 };
    let mark: Snapshot['mark'] = null;
    if (this.phase === 'preServe' && this.serveStage === 'toss') {
      const srv = this.server();
      mark = { x: srv.x, z: srv.z, tick: this.serveIdealTick, side: this.serving, slot: srv.slot };
    } else if (this.phase === 'rally' && this.plan) {
      const p = this.plan;
      mark = { x: p.x, z: p.z, tick: p.tick, side: p.side, slot: p.slot };
    }
    return {
      tick: this.tick, phase: this.phase, serveStage: this.serveStage,
      servePower: this.serveStage === 'charging' ? this.chargeLevel() : this.servePower,
      ball: { ...this.ball, vx: v.x, vy: v.y, vz: v.z, gScale: this.flight.gScale, driftX: this.flight.driftX, live: this.live },
      mark, touches: this.touches, touchSide: this.touchSide,
      controlled: this.controllers.map((c) => c.slot),
      players: [this.players[0].map(snap), this.players[1].map(snap)],
    };
  }

  /** WASM 메모리 해제 */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.world.dispose();
  }

  step(): void {
    if (this.disposed) return;
    this.tick++;
    this.phaseTick++;
    for (const c of this.controllers) this.trackButtons(c);

    switch (this.phase) {
      case 'preServe': this.stepPreServe(); break;
      case 'rally': this.stepRally(); break;
      case 'rallyEnd':
        this.idleAll();
        if (this.phaseTick > secs(2.2)) this.afterRally();
        break;
      case 'setEnd':
        this.idleAll();
        if (this.phaseTick > secs(5)) this.startNextSet();
        break;
      case 'matchEnd': this.idleAll(); break;
    }
    this.integratePlayers();
    if (this.live) this.stepBall();
    else if (this.phase === 'preServe') this.holdBall();
  }

  // ───────────────────────── 진행 관리 ─────────────────────────

  private emit(e: SimEvent): void { this.events.push(e); }

  private setPhase(p: Phase): void {
    this.phase = p;
    this.phaseTick = 0;
    this.version++;
  }

  private server(): SimPlayer {
    return this.players[this.serving][slotAtPosition(1, this.rotations[this.serving])] as SimPlayer;
  }

  /** 정규 선수 배치 후, 조건이 맞으면 후위 미들 블로커 자리에 리베로를 앉힌다. */
  private seatPlayers(): void {
    for (const side of [0, 1] as const) {
      const lib = this.teams[side].libero;
      const reg = this.regular[side];
      const slot = lib ? liberoSlot((s) => (reg[s] as MatchPlayer).position, this.rotations[side], side === this.serving) : null;
      this.players[side].forEach((p, i) => { p.who = i === slot && lib ? lib : (reg[i] as MatchPlayer); });
    }
  }

  private beginPreServe(teleport: boolean): void {
    this.live = false;
    this.touches = 0;
    this.touchSide = this.serving;
    this.lastToucher = null;
    this.plan = null;
    this.attack = null;
    this.crossed = false;
    this.liberoFrontSet = false;
    this.serveStage = 'none';
    this.servePower = 0;
    this.aiServeTick = 0;
    this.seatPlayers();
    if (teleport) {
      for (const side of [0, 1] as const) {
        for (const p of this.players[side]) {
          const spot = formationSpot(side, this.posOf(side, p.slot), side === this.serving);
          p.x = spot.x; p.z = spot.z; p.y = 0; p.vx = p.vy = p.vz = 0;
          p.facing = side === 0 ? Math.PI : 0;
        }
      }
    }
    const srv = this.server();
    for (const c of this.controllers) {
      if (c.side === this.serving && (c.slots?.includes(srv.slot) ?? true)) { c.slot = srv.slot; break; }
    }
    this.setPhase('preServe');
  }

  private endRally(side: Side, reason: RallyReason, by: string | null = null): void {
    if (this.phase !== 'rally' && this.phase !== 'preServe') return;
    this.serveStage = 'none';
    this.plan = null;
    this.attack = null;
    this.score[side]++;
    const loser = other(side);
    if (reason === 'kill') this.stats[side].kills++;
    else if (reason === 'ace') this.stats[side].aces++;
    else if (reason === 'block') this.stats[side].blocks++;
    else if (reason !== 'in') this.stats[loser].errors++;
    this.lastPoint = { side, reason, by };
    this.emit({ t: 'whistle', tick: this.tick });
    this.emit({ t: 'point', tick: this.tick, side, reason, by });
    for (const s of [0, 1] as const) {
      for (const p of this.players[s]) if (!p.airborne && this.tick >= p.lockUntil) p.replayAnim(s === side ? 'cheer' : 'sad', this.tick);
    }
    this.setPhase('rallyEnd');
  }

  private afterRally(): void {
    const w = setWinner(this.score, pointsToWin(FORMATS[this.format], this.setsWon));
    const scorer = this.lastPoint?.side ?? this.serving;
    if (w !== null) {
      this.setScores.push([...this.score]);
      this.setsWon[w]++;
      if (this.setsWon[w] >= FORMATS[this.format].setsToWin) {
        this.winner = w;
        this.emit({ t: 'match', tick: this.tick, side: w });
        this.setPhase('matchEnd');
      } else {
        this.emit({ t: 'set', tick: this.tick, side: w });
        this.setPhase('setEnd');
      }
      return;
    }
    if (scorer !== this.serving) {
      // 사이드아웃: 서브권을 얻은 팀만 한 칸 로테이션
      this.serving = scorer;
      this.rotations[scorer]++;
    }
    this.beginPreServe(false);
  }

  private startNextSet(): void {
    this.score = [0, 0];
    this.rotations = [0, 0];
    this.regular = [[...this.teams[0].starters], [...this.teams[1].starters]];
    this.subs = [new SubstitutionBook(), new SubstitutionBook()];
    this.firstServer = other(this.firstServer);
    this.serving = this.firstServer;
    this.lastPoint = null;
    this.beginPreServe(true);
  }

  // ───────────────────────── 조작 ─────────────────────────

  private trackButtons(c: Controller): void {
    const now = c.input.buttons;
    if (now & ~c.prevButtons & Btn.ACTION) {
      c.spam = this.tick - c.pressTick < secs(0.5) ? Math.max(0.2, c.spam * 0.6) : 1;
      c.missedServes = 0;
      c.pressTick = this.tick;
      c.releaseTick = -1;
    }
    if (~now & c.prevButtons & Btn.ACTION) c.releaseTick = this.tick;
  }
  private pressed(c: Controller, b: number): boolean { return (c.input.buttons & ~c.prevButtons & b) !== 0; }
  private released(c: Controller, b: number): boolean { return (~c.input.buttons & c.prevButtons & b) !== 0; }

  private assignSlot(c: Controller, slot: number): boolean {
    if (c.slots && !c.slots.includes(slot)) return false;
    if (this.controllers.some((o) => o !== c && o.side === c.side && o.slot === slot)) return false;
    c.slot = slot;
    return true;
  }

  private controllerOf(p: SimPlayer): Controller | null {
    return this.controllers.find((c) => c.connected && c.side === p.side && c.slot === p.slot) ?? null;
  }

  /** 자동 전환: 공을 받을 선수(수비 시에는 공격 지점에서 가장 가까운 전위)에게 조작을 넘긴다. */
  private autoSwitch(): void {
    for (const c of this.controllers) {
      if (!c.assist || !c.connected) continue;
      if (this.plan && this.plan.side === c.side) this.assignSlot(c, this.plan.slot);
      else if (this.attack && this.attack.side !== c.side) {
        const ax = this.attack.x;
        const front = this.players[c.side].filter((p) => isFrontRow(this.posOf(c.side, p.slot)));
        front.sort((a, b) => Math.abs(a.x - ax) - Math.abs(b.x - ax));
        if (front[0]) this.assignSlot(c, front[0].slot);
      }
    }
  }

  /** AI 숙련도. 유저가 있는 팀의 동료는 난이도와 무관하게 일정한 실력을 유지한다. */
  private skillOf(side: Side): number {
    return this.controllers.some((c) => c.side === side) ? 0.65 : this.aiLevel;
  }

  private flushButtons(): void { for (const c of this.controllers) c.prevButtons = c.input.buttons; }

  // ───────────────────────── 서브 ─────────────────────────

  private chargeLevel(): number { return clamp01(((this.tick - this.serveChargeTick) * DT) / 1.0); }

  private stepPreServe(): void {
    const srv = this.server();
    const s = signOf(this.serving);
    for (const side of [0, 1] as const) {
      for (const p of this.players[side]) {
        if (p === srv) continue;
        const c = this.controllerOf(p);
        if (c && (c.input.mx !== 0 || c.input.mz !== 0)) { p.wishX = c.input.mx; p.wishZ = c.input.mz; }
        else steer(p, formationSpot(side, this.posOf(side, p.slot), side === this.serving));
      }
    }
    const active = this.controllerOf(srv);
    const c = active && active.missedServes < 2 ? active : null;
    const depth = srv.z * s;

    if (this.serveStage === 'none') {
      steer(srv, formationSpot(this.serving, 1, true));
      const settled = this.players.every((team, side) => team.every((p) => {
        const spot = formationSpot(side as Side, this.posOf(side as Side, p.slot), side === this.serving);
        return this.controllerOf(p) !== null || Math.hypot(p.x - spot.x, p.z - spot.z) < 0.5;
      }));
      if (depth > COURT.halfLength + 0.3 && ((this.phaseTick > secs(1.2) && settled) || this.phaseTick > secs(5))) {
        this.serveStage = 'ready';
        this.phaseTick = 0;
        this.emit({ t: 'whistle', tick: this.tick });
        this.aiServeTick = this.tick + secs(this.rng.range(0.9, 1.6));
      }
      this.flushButtons();
      return;
    }

    if (this.serveStage === 'ready' || this.serveStage === 'charging') {
      if (c) {
        // 서버는 엔드라인 뒤 9m 폭 안에서만 움직일 수 있다
        srv.wishX = (srv.x > COURT.halfWidth - 0.3 && c.input.mx > 0) || (srv.x < -COURT.halfWidth + 0.3 && c.input.mx < 0) ? 0 : c.input.mx;
        srv.wishZ = (depth < COURT.halfLength + 0.55 && c.input.mz * s < 0) || (depth > 13 && c.input.mz * s > 0) ? 0 : c.input.mz;
        if (this.serveStage === 'ready' && this.pressed(c, Btn.ACTION)) {
          this.serveStage = 'charging';
          this.serveChargeTick = this.tick;
        } else if (this.serveStage === 'charging' && this.released(c, Btn.ACTION)) {
          this.tossServe(srv, this.chargeLevel());
        }
      } else {
        srv.wishX = srv.wishZ = 0;
        if (this.tick >= this.aiServeTick) {
          const jumpServe = this.rng.next() < srv.who.stats.serve / 130;
          this.aiServeError = Math.round(this.rng.gauss() * (7 - 5 * this.skillOf(this.serving)));
          this.tossServe(srv, jumpServe ? this.rng.range(0.6, 0.95) : this.rng.range(0.25, 0.45));
        }
      }
      if (this.isAwaitingServe() && this.phaseTick > secs(8)) {
        if (c) c.missedServes++;
        this.endRally(other(this.serving), 'serveTimeout', srv.who.name);
      }
      this.flushButtons();
      return;
    }

    // toss 단계: 타이밍 입력을 기다린다
    srv.wishX = srv.wishZ = 0;
    if (this.serveJump && !srv.airborne && this.tick === this.serveIdealTick - secs(timeToPeak(srv.who) * 0.95)) {
      srv.vz = -s * 2.2;
      srv.jump(this.tick, false, false);
      srv.vz = -s * 1.4;
    }
    const err = this.tick - this.serveIdealTick;
    if (c) {
      if (this.pressed(c, Btn.ACTION) && Math.abs(err) <= secs(0.25)) {
        this.hitServe(srv, 1 - Math.abs(err) / secs(0.27), { x: c.input.aimX, z: c.input.aimZ });
      } else if (err > secs(0.25)) {
        if (c.assist) this.hitServe(srv, 0.1, { x: c.input.aimX, z: c.input.aimZ });
        else { this.live = true; this.endRally(other(this.serving), 'serveError', srv.who.name); }
      }
    } else if (err >= this.aiServeError) {
      this.hitServe(srv, 1 - Math.abs(this.aiServeError) / secs(0.27), chooseServeTarget(this, this.serving));
    }
    this.flushButtons();
  }

  private isAwaitingServe(): boolean { return this.serveStage === 'ready' || this.serveStage === 'charging'; }

  private tossServe(srv: SimPlayer, power: number): void {
    this.serveStage = 'toss';
    this.servePower = Math.max(0.15, power);
    this.serveJump = this.servePower >= 0.55;
    const s = signOf(this.serving);
    const hitY = standingReach(srv.who) + (this.serveJump ? jumpHeight(srv.who) * 0.9 : 0) - 0.1;
    const from = { x: srv.x, y: 1.4, z: srv.z - s * 0.35 };
    const to = { x: srv.x, y: hitY, z: srv.z - s * (this.serveJump ? 0.9 : 0.4) };
    const arc = solveArc(from, to, hitY + (this.serveJump ? 0.6 : 0.45));
    this.launchBall(from, arc.v, 1, 0);
    this.serveIdealTick = this.tick + secs(arc.t);
    srv.replayAnim('serveToss', this.tick);
  }

  private hitServe(srv: SimPlayer, timing: number, aim: Spot): void {
    const receiving = other(this.serving);
    if (hasPositionFault(receiving, (pos) => this.players[receiving][slotAtPosition(pos, this.rotations[receiving])] as SimPlayer)) {
      this.live = true;
      this.endRally(this.serving, 'positionFault');
      return;
    }
    const st = srv.who.stats;
    const q = clamp01(0.2 + 0.4 * (st.serve / 100) + 0.45 * clamp01(timing) + this.clutchBonus(srv) + (this.serveJump && hasTrait(srv.who, 'ace') ? 0.04 : 0) + this.rng.gauss() * 0.07);
    const os = signOf(receiving);
    const target = {
      x: clamp(aim.x, -5, 5) + this.rng.gauss() * (1 - q) * (1.8 + 2.6 * this.servePower),
      z: clamp(aim.z * os, 1.5, 10) * os + this.rng.gauss() * (1 - q) * (2.4 + 4.6 * this.servePower),
    };
    if (target.z * os < 0.8) target.z = 0.8 * os;
    const power = this.genderPower();
    const speed = this.serveJump
      ? (14 + 16 * this.servePower * (st.serve / 100)) * power * (hasTrait(srv.who, 'ace') ? 1.07 : 1)
      : (10 + 8 * this.servePower) * power;
    // 빠른 서브일수록 회전이 많아야 네트를 넘고도 코트 안에 떨어진다
    const g = this.serveJump ? (hasTrait(srv.who, 'ace') ? 1.65 : 1.45) : 1;
    const clear = this.netHeight + 0.22 - this.rng.next() * (1 - q) * 1.5;
    const from = { ...this.ball };
    const sol = solveDrive(from, target, speed, g, clear);
    const drift = this.serveJump ? 0 : this.rng.range(-1, 1) * (0.5 + st.serve / 80) * (hasTrait(srv.who, 'floater') ? 1.4 : 1);
    // 흔들림이 있어도 평균적으로 조준점 근처에 떨어지도록 초기 속도로 상쇄한다
    sol.v.x -= 0.5 * drift * sol.t;
    this.launchBall(from, sol.v, g, drift);
    srv.replayAnim('serve', this.tick);
    srv.touchCooldown = this.tick + secs(0.5);
    this.serveStage = 'none';
    this.setPhase('rally');
    this.touchSide = this.serving;
    this.touches = 1;
    this.lastToucher = srv;
    this.lastKind = 'serve';
    this.lastAttackerName = srv.who.name;
    this.crossed = false;
    this.emit({ t: 'hit', tick: this.tick, kind: 'serve', side: this.serving, slot: srv.slot, q, speed: Math.hypot(sol.v.x, sol.v.y, sol.v.z) });
    this.replan();
  }

  /** 클러치: 어느 한쪽이라도 세트 종료까지 5점 이하로 남았을 때 */
  private clutchBonus(p: SimPlayer): number {
    const left = pointsToWin(FORMATS[this.format], this.setsWon) - Math.max(...this.score);
    return left <= 5 && hasTrait(p.who, 'clutch') ? 0.08 : 0;
  }

  private genderPower(): number { return this.gender === 'M' ? 1 : 0.87; }

  // ───────────────────────── 랠리 ─────────────────────────

  private stepRally(): void {
    const attackSide: Side | null = this.attack?.side ?? null;
    const plan = this.plan;
    const possession: Side = plan ? plan.side : this.touchSide;
    for (const side of [0, 1] as const) {
      const spots = side === possession
        ? offenseSpots(this, side)
        : defenseSpots(this, side, attackSide === other(side) ? (this.attack?.x ?? null) : null);
      for (const p of this.players[side]) {
        const c = this.controllerOf(p);
        const moving = c !== null && (c.input.mx !== 0 || c.input.mz !== 0);
        if (c) this.humanActions(p, c);
        if (moving && c) { p.wishX = c.input.mx; p.wishZ = c.input.mz; continue; }
        if (c && !c.assist) { p.wishX = p.wishZ = 0; continue; }
        this.aiMove(p, spots.get(p.slot) ?? { x: p.x, z: p.z }, c === null, c === null || c.assist);
      }
    }
    this.flushButtons();
  }

  /** AI(또는 보조가 켜진 조작 선수)의 이동. act=true 면 점프/스윙까지 대신하고, 닿지 않는 공에는 autoDive 로 몸을 던진다 */
  private aiMove(p: SimPlayer, home: Spot, act: boolean, autoDive: boolean): void {
    const plan = this.plan;
    const at = this.attack;
    const mine = plan !== null && plan.side === p.side && plan.slot === p.slot;

    if (at && at.side === p.side && at.slot === p.slot) {
      const s = signOf(p.side);
      const peak = secs(timeToPeak(p.who));
      const takeoff = at.tick - peak;
      const left = (takeoff - this.tick) * DT;
      const jumpSpot = { x: at.x, z: at.z + s * 0.45 };
      const run = Math.hypot(p.x - jumpSpot.x, p.z - jumpSpot.z);
      // 도움닫기: 도약 시각에 맞춰 달리기 시작한다
      if (left > run / maxSpeed(p.who) + 0.18) {
        const deep = clamp(Math.abs(at.z) + 2.6, 0, 7);
        steer(p, left > run / maxSpeed(p.who) + 0.6 ? { x: clamp(at.x * 1.08, -4.6, 4.6), z: deep * s } : { x: p.x, z: p.z });
      } else steer(p, jumpSpot);
      if (act) {
        if (this.tick === takeoff && run < 1.3) p.jump(this.tick, false, true);
        if (p.airborne && this.tick >= at.tick - 1 && p.swingTick < 0) p.swingTick = this.tick;
      }
      return;
    }

    if (mine && plan) {
      if (this.leaveOut && act) { p.wishX = p.wishZ = 0; return; }
      if (this.tick < plan.startTick) { p.wishX *= 0.8; p.wishZ *= 0.8; return; }
      const spot = { x: plan.x, z: plan.z + signOf(p.side) * 0.15 };
      steer(p, spot);
      const left = (plan.tick - this.tick) * DT;
      if (autoDive && plan.touch !== 2 && left < 0.3 && left > 0.05) {
        const d = Math.hypot(p.x - plan.x, p.z - plan.z);
        if (d - maxSpeed(p.who) * left > 0.75 && d < 3) p.dive(this.tick, plan.x - p.x, plan.z - p.z);
      }
      return;
    }

    // 블로킹: 상대 공격 지점 앞에 있는 전위만 뛴다
    if (at && at.side !== p.side && isFrontRow(this.posOf(p.side, p.slot)) && p.who.position !== 'L') {
      steer(p, home);
      if (act && Math.abs(p.x - at.x) < 1.25 && Math.abs(p.z) < 1.2 && Math.abs(at.z) < 2.2) {
        const jumpAt = at.tick + 4 - secs(timeToPeak(p.who)) + ((p.slot * 7 + at.tick) % 5) - 2;
        if (this.tick === jumpAt) p.jump(this.tick, true, true);
      }
      return;
    }
    steer(p, home);
  }

  private humanActions(p: SimPlayer, c: Controller): void {
    if (this.pressed(c, Btn.JUMP)) {
      const front = isFrontRow(this.posOf(p.side, p.slot));
      const oppBall = this.ball.z * signOf(p.side) < 0 || (this.attack !== null && this.attack.side !== p.side);
      p.manualBlock = p.jump(this.tick, oppBall && (front || Math.abs(p.z) < 1.5), c.assist) && p.blocking;
    }
    if (this.pressed(c, Btn.DIVE)) {
      const moving = c.input.mx !== 0 || c.input.mz !== 0;
      const tx = this.plan ? this.plan.x : this.ball.x;
      const tz = this.plan ? this.plan.z : this.ball.z;
      p.dive(this.tick, moving ? c.input.mx : tx - p.x, moving ? c.input.mz : tz - p.z);
    }
    if (p.airborne && !p.blocking && this.pressed(c, Btn.ACTION) && p.swingTick < 0) {
      p.swingTick = this.tick;
      p.replayAnim('spike', this.tick);
    }
  }

  private idleAll(): void {
    for (const team of this.players) for (const p of team) { p.wishX = 0; p.wishZ = 0; }
    this.flushButtons();
  }

  private integratePlayers(): void {
    for (const team of this.players) {
      for (const p of team) {
        const c = this.controllerOf(p);
        const touched = p.integrate(this.tick, c === null || this.phase !== 'rally');
        if (touched && this.phase === 'rally') {
          this.endRally(other(p.side), 'netTouch', p.who.name);
        }
        if (this.phase !== 'rallyEnd' && this.phase !== 'setEnd' && this.phase !== 'matchEnd') {
          p.updateLocomotionAnim(this.tick, this.ball.x, this.ball.z);
        }
      }
      // 같은 팀 선수끼리 겹치지 않게 살짝 밀어낸다
      for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) {
        const a = team[i] as SimPlayer; const b = team[j] as SimPlayer;
        if (a.airborne || b.airborne) continue;
        const dx = b.x - a.x; const dz = b.z - a.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.001 && d < 0.55) {
          const push = (0.55 - d) * 0.15 / d;
          a.x -= dx * push; a.z -= dz * push; b.x += dx * push; b.z += dz * push;
        }
      }
    }
  }

  // ───────────────────────── 공 ─────────────────────────

  private holdBall(): void {
    const srv = this.server();
    this.ball = { x: srv.x + 0.22 * signOf(this.serving), y: 1.15, z: srv.z - signOf(this.serving) * 0.28 };
    this.prevBall = { ...this.ball };
  }

  private launchBall(p: Vec3, v: Vec3, gScale: number, driftX: number): void {
    this.world.launch(p, v, gScale, driftX);
    this.flight = { p: { ...p }, v: { ...v }, gScale, driftX };
    this.flightTick = this.tick;
    this.ball = { ...p };
    this.prevBall = { ...p };
    this.live = true;
    this.blockTried.clear();
  }

  private stepBall(): void {
    this.prevBall = { ...this.ball };
    const hit = this.world.step();
    this.ball = this.world.position;
    if (hit.hitNet) {
      this.world.clearSpin();
      this.flight = { p: { ...this.ball }, v: this.world.velocity, gScale: 1, driftX: 0 };
      this.flightTick = this.tick;
      this.emit({ t: 'net', tick: this.tick });
      if (this.phase === 'rally') this.replan();
    }
    if (hit.hitFloor) {
      if (this.phase === 'rally') { this.onFloor(); }
      else if (this.world.velocity.y > 0.8) {
        this.emit({ t: 'floor', tick: this.tick, x: this.ball.x, z: this.ball.z, in: isInCourt(this.ball.x, this.ball.z) });
      }
      this.world.clearSpin();
      this.flight = { p: { ...this.ball }, v: this.world.velocity, gScale: 1, driftX: 0 };
      this.flightTick = this.tick;
    }
    if (this.phase !== 'rally') return;

    if (this.checkBlock()) return;
    this.checkCrossing();
    if (this.phase !== 'rally') return;
    if (this.checkAttack()) return;
    this.checkGroundTouch();
    if (this.phase === 'rally' && (Math.abs(this.ball.x) > 16 || Math.abs(this.ball.z) > 22)) {
      this.endOnFault('out');
    }
  }

  private onFloor(): void {
    const { x, z } = this.ball;
    const inside = isInCourt(x, z);
    this.emit({ t: 'floor', tick: this.tick, x, z, in: inside });
    const attacker = this.touchSide;
    const name = this.lastAttackerName;
    if (!inside) { this.endOnFault('out'); return; }
    const landed: Side = z > 0 ? 0 : 1;
    const winner = other(landed);
    if (landed === attacker) {
      if (this.lastKind === 'serve') this.endRally(winner, 'serveError', this.lastToucher?.who.name ?? null);
      else if (this.lastPointSource === 'spike') this.endRally(winner, 'kill', name);
      else if (this.lastPointSource === 'serve') this.endRally(winner, 'ace', name);
      else this.endRally(winner, 'in');
      return;
    }
    if (this.lastKind === 'serve') this.endRally(winner, 'ace', name);
    else if (this.lastKind === 'block') this.endRally(winner, 'block', this.lastToucher?.who.name ?? null);
    else if (this.lastKind === 'spike' || this.lastKind === 'tip') this.endRally(winner, 'kill', name);
    else this.endRally(winner, 'in', this.lastToucher?.who.name ?? null);
  }

  /** 수비 실패(샹크, 블록 아웃)로 끝난 랠리를 원래 공격자의 득점으로 기록하기 위한 출처 */
  private lastPointSource: 'spike' | 'serve' | null = null;

  /** 마지막으로 만진 팀의 실점. 블록 아웃과 수비 샹크는 원인을 만든 공격수/서버의 득점으로 기록한다. */
  private endOnFault(reason: 'out' | 'antenna' | 'underNet'): void {
    const scorer = other(this.touchSide);
    if (this.lastKind === 'serve') this.endRally(scorer, 'serveError', this.lastToucher?.who.name ?? null);
    else if ((this.lastKind === 'block' || this.lastKind === 'dig') && this.lastPointSource === 'spike') this.endRally(scorer, 'kill', this.lastAttackerName);
    else if (this.lastKind === 'receive' && this.lastPointSource === 'serve') this.endRally(scorer, 'ace', this.lastAttackerName);
    else this.endRally(scorer, reason, this.lastToucher?.who.name ?? null);
  }

  private checkCrossing(): void {
    if (this.prevBall.z * this.ball.z >= 0) return;
    const f = this.prevBall.z / (this.prevBall.z - this.ball.z);
    const x = this.prevBall.x + (this.ball.x - this.prevBall.x) * f;
    const y = this.prevBall.y + (this.ball.y - this.prevBall.y) * f;
    const fault = crossingFault(x, y, this.netHeight);
    if (fault) {
      this.endOnFault(fault === 'antenna' ? 'antenna' : 'underNet');
      return;
    }
    this.crossed = true;
    this.attack = null;
  }

  // ───────────────────────── 접촉 ─────────────────────────

  /** 터치 횟수/더블 컨택 규칙을 적용한다. 반칙이면 랠리를 끝내고 false */
  private registerTouch(p: SimPlayer, kind: HitKind): boolean {
    if (kind === 'block') {
      // 블로킹은 3회 터치에 포함되지 않고, 블로커가 이어서 다시 칠 수 있다
      this.touchSide = p.side;
      this.touches = 0;
      this.lastToucher = p;
      this.lastKind = 'block';
      p.touchCooldown = this.tick + secs(0.2);
      return true;
    }
    const cont = this.touchSide === p.side && !(this.lastKind === 'serve');
    if (cont && this.lastToucher === p && this.lastKind !== 'block') {
      this.endRally(other(p.side), 'doubleContact', p.who.name);
      return false;
    }
    const n = cont ? this.touches + 1 : 1;
    if (n > 3) {
      this.endRally(other(p.side), 'fourTouches', p.who.name);
      return false;
    }
    this.touches = n;
    this.touchSide = p.side;
    this.lastToucher = p;
    this.lastKind = kind;
    this.crossed = false;
    p.touchCooldown = this.tick + secs(0.35);
    return true;
  }

  private checkBlock(): boolean {
    if (Math.abs(this.ball.z) > 0.5 && this.prevBall.z * this.ball.z > 0) return false;
    const attacker = this.touchSide;
    // 토스/패스가 네트에 붙은 경우 등은 블로킹 대상이 아니다. 상대를 향해 넘어오는 공만 해당
    const vz = this.ball.z - this.prevBall.z;
    if (vz * signOf(attacker) >= 0 || this.lastKind === 'block') return false;
    const side = other(attacker);
    for (const p of this.players[side]) {
      if (!p.airborne || !p.blocking || this.blockTried.has(p.slot) || Math.abs(p.z) > 1.15) continue;
      if (this.ball.z * signOf(attacker) > 0.35) continue;
      const top = standingReach(p.who) + p.y;
      if (Math.abs(this.ball.x - p.x) > 0.48 || this.ball.y > top + 0.12 || this.ball.y < this.netHeight - 0.2) continue;
      this.blockTried.add(p.slot);
      const heightQ = clamp01(p.y / jumpHeight(p.who));
      const centerQ = 1 - Math.abs(this.ball.x - p.x) / 0.48;
      const chance = 0.18 + 0.5 * (p.who.stats.block / 100) * heightQ + 0.15 * centerQ - 0.18 * clamp01(this.attackQuality) + (p.manualBlock ? 0.15 : 0)
        + (hasTrait(p.who, 'reader') ? 0.08 : 0) - (this.attackQuick ? 0.1 : 0);
      if (this.rng.next() > chance) continue;

      if (this.lastKind === 'serve') { this.endRally(attacker, 'serveBlock', p.who.name); return true; }
      if (!isFrontRow(this.posOf(side, p.slot))) { this.endRally(attacker, 'backRowBlock', p.who.name); return true; }

      const s = signOf(side);
      const v = this.world.velocity;
      const from = { x: this.ball.x, y: Math.max(this.ball.y, this.netHeight + 0.12), z: 0.16 * s };
      const r = this.rng.next();
      const stuff = 0.27 + 0.42 * (p.who.stats.block / 100) * heightQ * (0.5 + 0.5 * centerQ) + (hasTrait(p.who, 'wall') ? 0.1 : 0);
      const speed = Math.hypot(v.x, v.y, v.z);
      this.registerTouch(p, 'block');
      this.lastPointSource = 'spike';
      let nv: Vec3;
      if (r < stuff) {
        from.z = -0.16 * s;
        nv = { x: v.x * 0.3 + this.rng.gauss() * 0.8, y: -4.5 - this.rng.next() * 3, z: -s * (2.5 + speed * 0.18) };
      } else if (r < stuff + 0.33) {
        // 유효 블로킹: 공이 죽어서 우리 코트에 뜬다
        nv = { x: this.rng.gauss() * 1.4, y: 3.6 + this.rng.next() * 2, z: s * (2 + this.rng.next() * 2.6) };
      } else {
        // 블록 아웃/굴절
        const out = this.ball.x >= p.x ? 1 : -1;
        nv = { x: out * (1.5 + this.rng.next() * 5), y: 1.5 + this.rng.next() * 3, z: s * (4 + this.rng.next() * 6) };
      }
      this.launchBall(from, nv, 1, 0);
      this.crossed = r >= stuff;
      this.emit({ t: 'hit', tick: this.tick, kind: 'block', side, slot: p.slot, q: r < stuff ? 1 : 0.5, speed });
      this.replan();
      return true;
    }
    return false;
  }

  private attackQuality = 0;
  /** 속공 마스터의 전위 공격이면 블로킹에 덜 걸린다 */
  private attackQuick = false;

  /** 공중에서의 타격 (스파이크/팁/2단 공격) */
  private checkAttack(): boolean {
    for (const team of this.players) {
      for (const p of team) {
        if (!p.airborne || p.blocking || p.swingTick < 0 || this.tick - p.swingTick > secs(0.2) || this.tick < p.touchCooldown) continue;
        const s = signOf(p.side);
        if (this.ball.z * s < -0.02) continue;
        const reach = standingReach(p.who);
        const d = Math.hypot(this.ball.x - p.x, this.ball.z - (p.z - s * 0.3));
        if (d > 0.95 || this.ball.y < reach - 0.45 || this.ball.y > reach + p.y + 0.18) continue;
        this.spike(p, d);
        return true;
      }
    }
    return false;
  }

  private spike(p: SimPlayer, dist: number): void {
    const c = this.controllerOf(p);
    const front = isFrontRow(this.posOf(p.side, p.slot));
    const aboveNet = this.ball.y > this.netHeight + BALL_RADIUS * 0.5;
    const opp = other(p.side);
    const isReception = this.touchSide !== p.side;
    if (aboveNet) {
      if (p.who.position === 'L') { this.endRally(opp, 'liberoAttack', p.who.name); return; }
      if (!front && p.jumpZ < COURT.attackLine) { this.endRally(opp, 'backRowAttack', p.who.name); return; }
      if (isReception && this.lastKind === 'serve' && Math.abs(this.ball.z) < COURT.attackLine) { this.endRally(opp, 'serveBlock', p.who.name); return; }
      if (this.liberoFrontSet && !isReception) { this.endRally(opp, 'liberoAttack', p.who.name); return; }
    }
    if (!this.registerTouch(p, 'spike')) return;

    const st = p.who.stats;
    const heightQ = clamp01(p.y / jumpHeight(p.who));
    const closeQ = 1 - dist / 0.95;
    const skill = c ? 0.5 * heightQ + 0.5 * closeQ : 0.12 + 0.3 * heightQ + 0.2 * closeQ + 0.38 * this.skillOf(p.side);
    const pipe = !front && hasTrait(p.who, 'backrow');
    const q = clamp01(0.12 + 0.42 * (st.attack / 100) + 0.42 * skill + (pipe ? 0.07 : 0) + this.clutchBonus(p) + this.rng.gauss() * 0.08);
    const os = signOf(opp);
    const aim = c ? { x: c.input.aimX, z: c.input.aimZ } : chooseAttackTarget(this, p.side, { x: this.ball.x, z: this.ball.z });
    const tz = clamp(aim.z * os, 0.8, 10);
    const tip = tz < 3.2;
    const tipper = tip && hasTrait(p.who, 'tipper');
    const err = tip ? (tipper ? 0.28 : 0.7) : hasTrait(p.who, 'line') ? 1.4 : 2.0;
    const target = {
      x: clamp(aim.x, -5.2, 5.2) + this.rng.gauss() * (1 - q) * err,
      z: Math.max(0.6, tz + this.rng.gauss() * (1 - q) * err * 1.15) * os,
    };
    const from = { ...this.ball };
    const speed = tip ? 7 : (13 + 17 * (st.attack / 100) * (0.55 + 0.45 * q)) * this.genderPower() * (hasTrait(p.who, 'cannon') ? 1.08 : 1) * (pipe ? 1.04 : 1);
    const clear = this.netHeight + 0.17 - this.rng.next() * (1 - q) * 0.55;
    const g = tip ? 1 : 1.3;
    const sol = tip ? solveArc(from, { x: target.x, y: BALL_RADIUS, z: target.z }, Math.max(from.y + (tipper ? 0.12 : 0.25), this.netHeight + (tipper ? 0.6 : 0.9))) : solveDrive(from, target, speed, g, clear);
    this.launchBall(from, sol.v, g, 0);
    this.attackQuality = q;
    this.attackQuick = front && !tip && hasTrait(p.who, 'quick');
    this.lastAttackerName = p.who.name;
    this.lastPointSource = 'spike';
    this.lastKind = tip ? 'tip' : 'spike';
    this.attack = null;
    p.swingTick = -1;
    p.replayAnim('spike', this.tick);
    this.emit({ t: 'hit', tick: this.tick, kind: tip ? 'tip' : 'spike', side: p.side, slot: p.slot, q, speed: Math.hypot(sol.v.x, sol.v.y, sol.v.z) });
    this.replan();
  }

  /** 선수 중심에서 이번 틱의 공 이동 선분까지의 최단 접근 */
  private closest(p: SimPlayer): { d: number; y: number } {
    const ax = this.prevBall.x, az = this.prevBall.z;
    const dx = this.ball.x - ax, dz = this.ball.z - az;
    const len2 = dx * dx + dz * dz;
    const t = len2 > 1e-9 ? clamp01(((p.x - ax) * dx + (p.z - az) * dz) / len2) : 1;
    return {
      d: Math.hypot(ax + dx * t - p.x, az + dz * t - p.z),
      y: this.prevBall.y + (this.ball.y - this.prevBall.y) * t,
    };
  }

  private checkGroundTouch(): void {
    const descending = this.ball.y < this.prevBall.y;
    if (!descending) return;
    let best: { p: SimPlayer; d: number; y: number; timing: number; power: number } | null = null;
    for (const side of [0, 1] as const) {
      const s = signOf(side);
      if (this.ball.z * s < -0.02) continue;
      const nextTouch = this.touchSide === side && this.lastKind !== 'serve' ? this.touches + 1 : 1;
      for (const p of this.players[side]) {
        if (p.airborne || this.tick < p.touchCooldown) continue;
        const diving = p.diving(this.tick);
        if (this.tick < p.lockUntil && !diving) continue;
        const c = this.controllerOf(p);
        const mine = this.plan?.side === side && this.plan.slot === p.slot;
        let timing = 0.35 + 0.5 * this.skillOf(side) + this.rng.gauss() * 0.1;
        let power = 0.5;
        if (c) {
          const since = (this.tick - c.pressTick) * DT;
          const held = c.releaseTick < 0 && since < 3;
          const armed = held || (since < 0.75 && c.releaseTick >= 0) || (c.releaseTick >= 0 && (this.tick - c.releaseTick) * DT < 0.35 && since < 3);
          if (armed || diving) {
            const ref = nextTouch === 2 && c.releaseTick >= 0 ? (this.tick - c.releaseTick) * DT : since;
            timing = held && nextTouch === 2 ? 0.7 : 1 - clamp01(Math.abs(ref - 0.12) / 0.45);
            timing *= c.spam;
            power = clamp01((held ? since : (c.releaseTick - c.pressTick) * DT) / 0.7);
          } else if (c.assist && mine && !(this.leaveOut)) {
            timing = 0.15;
            // 3번째 터치를 공격으로 처리할 시간을 주기 위해, 자동 처리는 낮은 공에서만
          } else continue;
        } else if (!mine || this.leaveOut) continue;

        const { d, y } = this.closest(p);
        const wantHigh = nextTouch === 2;
        const overhandTop = standingReach(p.who) - 0.12;
        // 빠른 공일수록 몸에서 먼 공을 받기 어렵다
        const pace = clamp01((Math.hypot(this.world.velocity.x, this.world.velocity.y, this.world.velocity.z) - 10) / 18);
        const radius = (diving ? diveReach(p.who) : 0.72 + 0.15 * (p.who.stats.defense / 100)) * (1 - 0.35 * pace);
        const attackPending = this.attack !== null && this.attack.side === side;
        const lowLimit = wantHigh && !diving ? overhandTop : attackPending ? 0.95 : 1.15;
        if (d > radius || y > lowLimit || y < 0.05) continue;
        if (!best || d < best.d) best = { p, d, y, timing, power };
      }
    }
    if (best) this.groundTouch(best.p, best.d, best.y, clamp01(best.timing), best.power);
  }

  private groundTouch(p: SimPlayer, dist: number, y: number, timing: number, power: number): void {
    const wasServe = this.lastKind === 'serve';
    const wasAttack = this.touchSide !== p.side && (this.lastKind === 'spike' || this.lastKind === 'tip');
    const next = this.touchSide === p.side && !wasServe ? this.touches + 1 : 1;
    const kind: HitKind = next === 1 ? (wasServe ? 'receive' : 'dig') : next === 2 ? 'toss' : 'free';
    const v = this.world.velocity;
    const inSpeed = Math.hypot(v.x, v.y, v.z);
    const diving = p.diving(this.tick);
    const incoming = this.lastKind;
    if (!this.registerTouch(p, kind)) return;
    p.facing = Math.atan2(-p.x * 0.2, -signOf(p.side));
    const closeQ = 1 - clamp01(dist / (diving ? diveReach(p.who) : 0.87));
    if (next === 1) this.playFirst(p, incoming, wasAttack, wasServe, inSpeed, closeQ, timing, diving);
    else if (next === 2) this.playSet(p, y, closeQ, timing, power, diving);
    else this.playFree(p, closeQ, timing);
  }

  private contactPoint(p: SimPlayer, minY: number): Vec3 {
    // 선수 앞쪽으로 살짝 당겨 손/팔 위치에서 출발하게 한다
    const x = this.ball.x + clamp(p.x - this.ball.x, -0.3, 0.3);
    const z = this.ball.z + clamp(p.z - signOf(p.side) * 0.3 - this.ball.z, -0.3, 0.3);
    const s = signOf(p.side);
    return { x, y: Math.max(minY, this.ball.y), z: Math.max(0.15, z * s) * s };
  }

  private playFirst(
    p: SimPlayer, _incoming: HitKind, wasAttack: boolean, wasServe: boolean, inSpeed: number, closeQ: number, timing: number, diving: boolean,
  ): void {
    const st = p.who.stats;
    const stat = (wasServe ? st.receive : st.defense * 0.7 + st.reaction * 0.3) / 100;
    const pace = clamp01((inSpeed - 8) / 22);
    const q = clamp01(
      0.18 + 0.5 * stat + 0.24 * timing + 0.14 * closeQ - pace * (wasAttack ? 0.8 : 0.62) - (diving ? (hasTrait(p.who, 'diver') ? 0.04 : 0.12) : 0)
      + (hasTrait(p.who, wasServe ? 'wall_receive' : 'digger') ? 0.07 : 0) + this.rng.gauss() * 0.1,
    );
    if (wasAttack) this.stats[p.side].digs++;
    const from = this.contactPoint(p, 0.45);
    const s = signOf(p.side);
    const goal = SETTER_SPOT(p.side);
    const spread = Math.pow(1 - q, 1.6) * 6.5;
    let to: Vec3 = { x: goal.x + this.rng.gauss() * spread, y: 2.1, z: goal.z + s * 0.2 + this.rng.gauss() * spread };
    let apex = 4.3 + this.rng.next() * 0.8;
    const shank = q < (wasAttack ? 0.33 : 0.2);
    if (shank) {
      // 샹크: 공이 엉뚱한 곳으로 튄다
      const a = this.rng.range(-1.9, 1.9);
      const r = this.rng.range(4, 9);
      to = { x: from.x + Math.sin(a) * r, y: 0.5, z: from.z + s * Math.cos(a) * r * 0.8 };
      apex = 2.5 + this.rng.next() * 2;
    }
    const sol = solveArc(from, to, apex);
    this.launchBall(from, sol.v, 1, 0);
    this.passQuality = q;
    this.attack = null;
    this.liberoFrontSet = false;
    if (!diving) p.replayAnim('receive', this.tick);
    this.lastPointSource = wasServe ? 'serve' : wasAttack ? 'spike' : shank ? this.lastPointSource : null;
    this.emit({ t: 'hit', tick: this.tick, kind: wasServe ? 'receive' : 'dig', side: p.side, slot: p.slot, q, speed: inSpeed });
    this.replan();
  }

  private playSet(p: SimPlayer, y: number, closeQ: number, timing: number, power: number, diving: boolean): void {
    const c = this.controllerOf(p);
    const s = signOf(p.side);
    // AI 리베로는 전위 존에서 언더 토스를 써서 '리베로 전위 오버핸드 토스 후 공격' 반칙을 피한다
    const overhand = y > 1.5 && !diving && !(c === null && p.who.position === 'L' && Math.abs(p.z) < COURT.attackLine);
    const st = p.who.stats;
    const q = clamp01(
      0.22 + 0.48 * (st.toss / 100) + 0.22 * timing + 0.12 * closeQ + (overhand ? 0.05 : -0.14) + (hasTrait(p.who, 'maestro') ? 0.07 : 0) + this.rng.gauss() * 0.06,
    );
    const from = this.contactPoint(p, overhand ? 1.9 : 0.6);
    const choice = chooseAttacker(this, p.side, p, overhand ? this.passQuality : 0.3);
    let hitter = this.players[p.side][choice.slot] as SimPlayer;
    let x = choice.x;
    let z = Math.abs(choice.z);
    let lift = choice.quick ? 0.3 : overhand ? 1.9 : 2.4;
    const manual = c !== null && this.tick - c.pressTick < secs(3) && c.releaseTick !== -999 && timing > 0.15;
    if (manual && c) {
      // 조준점의 좌우 = 토스 방향, 네트 거리 = 깊이, 누른 시간 = 높이
      x = clamp(c.input.aimX, -4.1, 4.1);
      z = clamp(Math.abs(c.input.aimZ), 0.8, 3.5);
      if (c.input.aimZ * s < 0) z = 0.95;
      lift = 0.35 + power * 2.6;
      const eligible = this.players[p.side].filter((h) => h !== p && !h.airborne && h.who.position !== 'L');
      const cost = (h: SimPlayer) => Math.abs(h.x - x) + (isFrontRow(this.posOf(p.side, h.slot)) ? 0 : z > 3 ? -1 : 6) + (h.who.position === 'S' ? 3 : 0);
      eligible.sort((a, b) => cost(a) - cost(b));
      if (eligible[0]) hitter = eligible[0];
      if (!isFrontRow(this.posOf(p.side, hitter.slot))) z = Math.max(z, 3.35);
    }
    const contactY = standingReach(hitter.who) + jumpHeight(hitter.who) * 0.92 - 0.06;
    const spread = Math.pow(1 - q, 1.2) * 2.4;
    const to = {
      x: COURT_CLAMP(x + this.rng.gauss() * spread), y: contactY,
      z: clamp(z + this.rng.gauss() * spread * 0.55, 0.3, 6) * s,
    };
    let apex = contactY + lift;
    // 공격수가 도착할 수 있는 최소 체공 시간을 보장한다
    const need = Math.hypot(hitter.x - to.x, hitter.z - to.z) / maxSpeed(hitter.who) + 0.2;
    let sol = solveArc(from, to, apex);
    if (!manual) for (let i = 0; i < 12 && sol.t < Math.max(need, timeToPeak(hitter.who) + 0.15); i++) sol = solveArc(from, to, (apex += 0.3));
    this.launchBall(from, sol.v, 1, 0);
    this.liberoFrontSet = p.who.position === 'L' && overhand && Math.abs(p.z) < COURT.attackLine;
    this.attack = { side: p.side, slot: hitter.slot, x: to.x, z: to.z, y: contactY, tick: this.tick + secs(sol.t) };
    p.replayAnim(overhand ? 'toss' : 'receive', this.tick);
    this.lastPointSource = null;
    this.emit({ t: 'hit', tick: this.tick, kind: 'toss', side: p.side, slot: p.slot, q, speed: Math.hypot(sol.v.x, sol.v.y, sol.v.z) });
    this.replan();
  }

  private playFree(p: SimPlayer, closeQ: number, timing: number): void {
    const c = this.controllerOf(p);
    const os = signOf(other(p.side));
    const q = clamp01(0.45 + 0.25 * (p.who.stats.receive / 100) + 0.2 * timing + 0.1 * closeQ + this.rng.gauss() * 0.08);
    const aim = c && timing > 0.15 ? { x: c.input.aimX, z: c.input.aimZ } : { x: this.rng.range(-3, 3), z: 6.8 * os };
    const spread = (1 - q) * 2.6;
    const from = this.contactPoint(p, 0.6);
    const to = {
      x: clamp(aim.x, -4.6, 4.6) + this.rng.gauss() * spread, y: BALL_RADIUS,
      z: (clamp(aim.z * os, 2, 9) + this.rng.gauss() * spread) * os,
    };
    const sol = solveArc(from, to, 5 + this.rng.next());
    this.launchBall(from, sol.v, 1, 0);
    this.attack = null;
    this.lastPointSource = null;
    p.replayAnim('receive', this.tick);
    this.emit({ t: 'hit', tick: this.tick, kind: 'free', side: p.side, slot: p.slot, q, speed: Math.hypot(sol.v.x, sol.v.y, sol.v.z) });
    this.replan();
  }

  // ───────────────────────── 다음 플레이 예측 ─────────────────────────

  /** 공이 새 궤적을 탈 때마다 어느 팀의 누가 어디서 받을지 다시 정한다. */
  private replan(): void {
    this.plan = null;
    this.leaveOut = false;
    const f = this.flight;
    const land = landing(f);
    const side: Side = land.p.z > 0 ? 0 : 1;
    // 네트에 걸릴 궤적이면 충돌 후 다시 계산된다
    const touch = this.touchSide === side && this.lastKind !== 'serve' ? this.touches + 1 : 1;
    if (touch > 3) { this.autoSwitch(); return; }

    const at = this.attack;
    if (touch === 3 && at && at.side === side) {
      this.plan = { side, slot: at.slot, touch: 3, x: at.x, z: at.z, y: at.y, tick: at.tick, startTick: this.tick };
      this.autoSwitch();
      return;
    }

    const spotAt = (h: number): { p: Vec3; t: number } | null => {
      const t = timeAtHeight(f, h);
      return t === null ? null : { p: flightAt(f, t), t };
    };
    const candidates = this.players[side].filter((p) => p !== this.lastToucher || this.lastKind === 'block');
    if (candidates.length === 0) return;
    const setter = candidates.find((p) => p.who.position === 'S');

    let chosen: SimPlayer | undefined;
    let aim = spotAt(0.85) ?? { p: land.p, t: land.t };
    if (touch === 2) {
      const pick = (p: SimPlayer) => {
        const high = spotAt(standingReach(p.who) - 0.16);
        return high && velocityAt(f, high.t).y < 0 && reachDeficit(p, { x: high.p.x, z: high.p.z }, high.t) < 0.4 ? high : null;
      };
      if (setter && reachDeficit(setter, { x: aim.p.x, z: aim.p.z }, aim.t) < 0.7) chosen = setter;
      else chosen = this.quickest(candidates, aim.p, aim.t, () => 0);
      const high = chosen ? pick(chosen) : null;
      if (high) aim = high;
    } else {
      chosen = this.quickest(candidates, aim.p, aim.t, (p) => {
        const front = isFrontRow(this.posOf(side, p.slot));
        return (p.who.position === 'S' ? 0.9 : 0) + (touch === 1 && this.lastKind === 'serve' && front ? 0.5 : 0)
          + (p.airborne ? 1.5 : 0) + (p.who.position === 'MB' ? 0.35 : 0) - p.who.stats.receive / 250;
      });
    }
    if (!chosen) return;
    this.plan = {
      side, slot: chosen.slot, touch: touch as 1 | 2 | 3, x: aim.p.x, z: aim.p.z, y: aim.p.y, tick: this.tick + secs(aim.t),
      startTick: this.tick + (touch === 1 ? reactionTicks(chosen, this.rng) + secs(0.14 * (0.65 - this.skillOf(side))) : secs(0.06)),
    };
    // 상대가 보낸 공이 확실히 나가면 받지 않는다. 능력치가 낮으면 판단이 흐려진다
    if (this.touchSide !== side) {
      const margin = 0.15 + (1 - chosen.who.stats.reaction / 100) * 1.6 * this.rng.next();
      const ox = Math.abs(land.p.x) - COURT.halfWidth;
      const oz = Math.abs(land.p.z) - COURT.halfLength;
      this.leaveOut = Math.max(ox, oz) > margin;
    }
    this.autoSwitch();
  }

  private quickest(list: SimPlayer[], spot: Vec3, t: number, penalty: (p: SimPlayer) => number): SimPlayer | undefined {
    let best: SimPlayer | undefined;
    let bestCost = Infinity;
    for (const p of list) {
      const d = Math.hypot(p.x - spot.x, p.z - spot.z);
      const cost = d + reachDeficit(p, { x: spot.x, z: spot.z }, t) * 3 + penalty(p);
      if (cost < bestCost) { bestCost = cost; best = p; }
    }
    return best;
  }

  /** 테스트/디버그용 */
  get debug() {
    return {
      tickRate: TICK_RATE, touches: this.touches, touchSide: this.touchSide, lastKind: this.lastKind,
      plan: this.plan, attack: this.attack, crossed: this.crossed, serveStage: this.serveStage, flightTick: this.flightTick,
    };
  }
}
