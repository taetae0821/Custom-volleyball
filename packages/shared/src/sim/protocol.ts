import type { TeamMatchStats } from '../domain/types';
import type { Side } from './constants';

export const Btn = { ACTION: 1, JUMP: 2, DIVE: 4 } as const;

/** 클라이언트가 보내는 유일한 경기 입력. 위치/점수/결과는 절대 받지 않는다. */
export interface PlayerInput {
  seq: number;
  /** 월드 좌표 기준 이동 방향 -1..1 */
  mx: number;
  mz: number;
  /** 코트 위 조준점(월드 좌표) */
  aimX: number;
  aimZ: number;
  buttons: number;
}
export const NEUTRAL_INPUT: PlayerInput = { seq: 0, mx: 0, mz: 0, aimX: 0, aimZ: 0, buttons: 0 };

/** 소켓에서 온 임의의 값을 안전한 입력으로 정규화한다. 형식이 틀리면 null */
export function sanitizeInput(raw: unknown): PlayerInput | null {
  if (!Array.isArray(raw) || raw.length !== 6) return null;
  const n: number[] = [];
  for (const v of raw as unknown[]) {
    if (typeof v !== 'number' || !Number.isFinite(v)) return null;
    n.push(v);
  }
  const [seq = 0, mx0 = 0, mz0 = 0, ax = 0, az = 0, b = 0] = n;
  const len = Math.max(1, Math.hypot(mx0, mz0));
  const lim = (v: number, m: number) => Math.min(m, Math.max(-m, v));
  return { seq: seq >>> 0, mx: mx0 / len, mz: mz0 / len, aimX: lim(ax, 7), aimZ: lim(az, 12), buttons: b & 7 };
}
export const packInput = (i: PlayerInput): number[] => [
  i.seq, Math.round(i.mx * 100) / 100, Math.round(i.mz * 100) / 100,
  Math.round(i.aimX * 100) / 100, Math.round(i.aimZ * 100) / 100, i.buttons,
];

export const PHASES = ['preServe', 'rally', 'rallyEnd', 'setEnd', 'matchEnd'] as const;
export type Phase = (typeof PHASES)[number];
export const SERVE_STAGES = ['none', 'ready', 'charging', 'toss'] as const;
export type ServeStage = (typeof SERVE_STAGES)[number];

export const ANIMS = [
  'idle', 'ready', 'run', 'receive', 'toss', 'approach', 'spike', 'block', 'dive', 'serveToss', 'serve', 'cheer', 'sad',
] as const;
export type Anim = (typeof ANIMS)[number];

export type RallyReason =
  | 'kill' | 'ace' | 'block' | 'in' | 'out' | 'serveError' | 'netTouch' | 'fourTouches' | 'doubleContact'
  | 'antenna' | 'underNet' | 'positionFault' | 'backRowAttack' | 'backRowBlock' | 'liberoAttack'
  | 'serveBlock' | 'serveTimeout';
export const REASON_LABEL: Record<RallyReason, string> = {
  kill: '공격 득점', ace: '서브 에이스', block: '블로킹 득점', in: '득점', out: '아웃', serveError: '서브 범실',
  netTouch: '네트 터치', fourTouches: '포 히트', doubleContact: '더블 컨택', antenna: '안테나 반칙', underNet: '네트 아래 통과',
  positionFault: '포지션 폴트', backRowAttack: '후위 공격자 반칙', backRowBlock: '후위 블로킹 반칙',
  liberoAttack: '리베로 공격 반칙', serveBlock: '서브 블로킹 반칙', serveTimeout: '서브 8초 초과',
};

export type HitKind = 'serve' | 'receive' | 'dig' | 'toss' | 'spike' | 'tip' | 'free' | 'block';
export type SimEvent =
  | { t: 'hit'; tick: number; kind: HitKind; side: Side; slot: number; q: number; speed: number }
  | { t: 'net'; tick: number }
  | { t: 'floor'; tick: number; x: number; z: number; in: boolean }
  | { t: 'whistle'; tick: number }
  | { t: 'point'; tick: number; side: Side; reason: RallyReason; by: string | null }
  | { t: 'set'; tick: number; side: Side }
  | { t: 'match'; tick: number; side: Side }
  | { t: 'sub'; tick: number; side: Side; out: string; in: string };

/** 가끔만 바뀌는 상태. 변경될 때만 JSON 으로 보낸다. */
export interface MatchState {
  version: number;
  phase: Phase;
  score: [number, number];
  setsWon: [number, number];
  setScores: [number, number][];
  target: number;
  serving: Side;
  rotations: [number, number];
  /** 자리(slot)별 현재 코트 위 선수 ID */
  onCourt: [string[], string[]];
  subsUsed: [number, number];
  winner: Side | null;
  lastPoint: { side: Side; reason: RallyReason; by: string | null } | null;
  stats: [TeamMatchStats, TeamMatchStats];
}

export interface PlayerSnap {
  x: number; y: number; z: number; vx: number; vz: number;
  facing: number; anim: Anim;
  /** 애니메이션 시작 후 경과 시간(초, 최대 2.55) */
  animAge: number;
}
export interface Snapshot {
  tick: number;
  phase: Phase;
  serveStage: ServeStage;
  servePower: number;
  ball: { x: number; y: number; z: number; vx: number; vy: number; vz: number; gScale: number; driftX: number; live: boolean };
  /** 다음 접촉이 예상되는 지점/시각 (타이밍 링, 낙하 지점 표시용) */
  mark: { x: number; z: number; tick: number; side: Side; slot: number } | null;
  touches: number;
  touchSide: Side;
  /** 컨트롤러 순서대로 조작 중인 slot */
  controlled: number[];
  players: [PlayerSnap[], PlayerSnap[]];
}

const PLAYER_BYTES = 12;
const HEAD_BYTES = 32;
const i16 = (v: number, scale: number) => Math.max(-32768, Math.min(32767, Math.round(v * scale)));
const i8 = (v: number, scale: number) => Math.max(-128, Math.min(127, Math.round(v * scale)));

/** 스냅샷 1개 = 32 + 144 + 컨트롤러 수 바이트. JSON 대비 약 1/10 */
export function encodeSnapshot(s: Snapshot): ArrayBuffer {
  const buf = new ArrayBuffer(HEAD_BYTES + 12 * PLAYER_BYTES + s.controlled.length);
  const d = new DataView(buf);
  let o = 0;
  d.setUint32(o, s.tick); o += 4;
  d.setUint8(o++, PHASES.indexOf(s.phase));
  d.setUint8(o++, SERVE_STAGES.indexOf(s.serveStage));
  d.setUint8(o++, Math.round(s.servePower * 255));
  d.setUint8(o++, (s.ball.live ? 1 : 0) | (s.touchSide << 1) | (s.touches << 2) | (s.mark ? 32 : 0) | ((s.mark?.side ?? 0) << 6));
  for (const v of [s.ball.x, s.ball.y, s.ball.z]) { d.setInt16(o, i16(v, 1000)); o += 2; }
  for (const v of [s.ball.vx, s.ball.vy, s.ball.vz]) { d.setInt16(o, i16(v, 500)); o += 2; }
  d.setUint8(o++, Math.round(s.ball.gScale * 100));
  d.setInt8(o++, i8(s.ball.driftX, 50));
  d.setInt16(o, i16(s.mark?.x ?? 0, 1000)); o += 2;
  d.setInt16(o, i16(s.mark?.z ?? 0, 1000)); o += 2;
  d.setUint32(o, Math.max(0, s.mark?.tick ?? 0)); o += 4;
  d.setInt8(o++, s.mark?.slot ?? -1);
  d.setUint8(o++, s.controlled.length);
  for (const team of s.players) {
    for (const p of team) {
      d.setInt16(o, i16(p.x, 1000)); d.setInt16(o + 2, i16(p.y, 1000)); d.setInt16(o + 4, i16(p.z, 1000));
      d.setInt8(o + 6, i8(p.vx, 12)); d.setInt8(o + 7, i8(p.vz, 12));
      d.setInt16(o + 8, i16(p.facing, 10000));
      d.setUint8(o + 10, ANIMS.indexOf(p.anim));
      d.setUint8(o + 11, Math.min(255, Math.round(p.animAge * 100)));
      o += PLAYER_BYTES;
    }
  }
  for (const c of s.controlled) d.setInt8(o++, c);
  return buf;
}

export function decodeSnapshot(data: ArrayBuffer | Uint8Array): Snapshot {
  const d = data instanceof ArrayBuffer ? new DataView(data) : new DataView(data.buffer, data.byteOffset, data.byteLength);
  let o = 0;
  const r16 = (scale: number) => { const v = d.getInt16(o) / scale; o += 2; return v; };
  const tick = d.getUint32(o); o += 4;
  const phase = PHASES[d.getUint8(o++)] ?? 'preServe';
  const serveStage = SERVE_STAGES[d.getUint8(o++)] ?? 'none';
  const servePower = d.getUint8(o++) / 255;
  const flags = d.getUint8(o++);
  const x = r16(1000), y = r16(1000), z = r16(1000), vx = r16(500), vy = r16(500), vz = r16(500);
  const gScale = d.getUint8(o++) / 100;
  const driftX = d.getInt8(o++) / 50;
  const mx = r16(1000), mz = r16(1000);
  const mt = d.getUint32(o); o += 4;
  const slot = d.getInt8(o++);
  const nControlled = d.getUint8(o++);
  const players: [PlayerSnap[], PlayerSnap[]] = [[], []];
  for (const team of players) {
    for (let i = 0; i < 6; i++) {
      team.push({
        x: d.getInt16(o) / 1000, y: d.getInt16(o + 2) / 1000, z: d.getInt16(o + 4) / 1000,
        vx: d.getInt8(o + 6) / 12, vz: d.getInt8(o + 7) / 12, facing: d.getInt16(o + 8) / 10000,
        anim: ANIMS[d.getUint8(o + 10)] ?? 'idle', animAge: d.getUint8(o + 11) / 100,
      });
      o += PLAYER_BYTES;
    }
  }
  const controlled: number[] = [];
  for (let i = 0; i < nControlled; i++) controlled.push(d.getInt8(o++));
  return {
    tick, phase, serveStage, servePower,
    ball: { x, y, z, vx, vy, vz, gScale, driftX, live: (flags & 1) !== 0 },
    mark: flags & 32 ? { x: mx, z: mz, tick: mt, side: ((flags >> 6) & 1) as Side, slot } : null,
    touches: (flags >> 2) & 7, touchSide: ((flags >> 1) & 1) as Side, controlled, players,
  };
}
