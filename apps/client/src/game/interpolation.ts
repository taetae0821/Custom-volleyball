import { BALL_RADIUS, clamp, DT, flightAt, velocityAt, type PlayerInput, type Snapshot } from '@cv/shared/sim';
import { emptyFrame, type ActorFrame, type RenderFrame } from './types';

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpAngle = (a: number, b: number, t: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
const MAX_EXTRAPOLATE = 0.25;

/**
 * 서버 스냅샷(30Hz) → 화면(60Hz+) 변환.
 *  - 다른 선수: 약간 과거 시점에서 두 스냅샷 사이를 보간
 *  - 공: 물리식으로 현재 시점까지 외삽하고, 접촉으로 생긴 오차는 짧게 감쇠시켜 끊김을 없앤다
 *  - 내가 조작하는 선수: 입력을 즉시 반영하고 서버 위치로 부드럽게 수렴
 */
export class SnapshotInterpolator {
  private buffer: Snapshot[] = [];
  /** 서버시간(초) - 로컬시간(초). 지연이 가장 작았던 표본을 따라간다 */
  private offset = Number.NEGATIVE_INFINITY;
  private lastArrival = 0;
  private jitter = 0.01;
  private readonly frame: RenderFrame = emptyFrame();
  private ballError = { x: 0, y: 0, z: 0 };
  private predicted: { slot: number; x: number; z: number; vx: number; vz: number } | null = null;

  constructor(private readonly side: 0 | 1, private readonly controllerIndex: number, private readonly maxSpeedOf: (slot: number) => number) {}

  push(s: Snapshot, nowMs: number, rttMs: number): void {
    const newest = this.buffer[this.buffer.length - 1];
    if (newest && s.tick <= newest.tick) return; // 순서가 뒤바뀐 패킷
    const now = nowMs / 1000;
    const before = newest ? this.ballAt(newest, this.present(now, rttMs)) : null;
    const sample = s.tick * DT - now;
    this.offset = sample > this.offset ? sample : lerp(this.offset, sample, 0.01);
    if (this.lastArrival > 0 && newest) {
      const expected = (s.tick - newest.tick) * DT;
      this.jitter = lerp(this.jitter, Math.abs(now - this.lastArrival - expected), 0.05);
    }
    this.lastArrival = now;
    this.buffer.push(s);
    while (this.buffer.length > 40) this.buffer.shift();

    if (before && newest?.ball.live && s.ball.live) {
      const after = this.ballAt(s, this.present(now, rttMs));
      this.ballError.x += before.x - after.x;
      this.ballError.y += before.y - after.y;
      this.ballError.z += before.z - after.z;
      if (Math.hypot(this.ballError.x, this.ballError.y, this.ballError.z) > 6) this.ballError = { x: 0, y: 0, z: 0 };
    } else this.ballError = { x: 0, y: 0, z: 0 };
  }

  /** 내 입력이 서버에 도착할 시점의 서버 시간 추정값 */
  private present(now: number, rttMs: number): number { return now + this.offset + Math.min(0.12, rttMs / 1000); }

  private ballAt(s: Snapshot, time: number): { x: number; y: number; z: number; t: number } {
    const t = clamp(time - s.tick * DT, 0, MAX_EXTRAPOLATE);
    if (!s.ball.live) return { x: s.ball.x, y: s.ball.y, z: s.ball.z, t: 0 };
    const p = flightAt({ p: s.ball, v: { x: s.ball.vx, y: s.ball.vy, z: s.ball.vz }, gScale: s.ball.gScale, driftX: s.ball.driftX }, t);
    return { ...p, y: Math.max(BALL_RADIUS, p.y), t };
  }

  update(nowMs: number, dt: number, rttMs: number, input: PlayerInput): RenderFrame {
    const f = this.frame;
    const newest = this.buffer[this.buffer.length - 1];
    if (!newest) return f;
    const now = nowMs / 1000;
    const present = this.present(now, rttMs);
    const delay = clamp(0.045 + this.jitter * 2, 0.05, 0.15);
    const past = now + this.offset - delay;
    f.snap = newest;
    f.tick = present / DT;

    let i = this.buffer.length - 1;
    while (i > 0 && (this.buffer[i] as Snapshot).tick * DT > past) i--;
    const a = this.buffer[i] as Snapshot;
    const b = this.buffer[Math.min(i + 1, this.buffer.length - 1)] as Snapshot;
    const span = (b.tick - a.tick) * DT;
    const u = span > 0 ? clamp((past - a.tick * DT) / span, 0, 1) : 1;
    for (const side of [0, 1] as const) {
      for (let k = 0; k < 6; k++) {
        const pa = a.players[side][k]; const pb = b.players[side][k]; const out = f.actors[side][k];
        if (!pa || !pb || !out) continue;
        out.x = lerp(pa.x, pb.x, u); out.y = lerp(pa.y, pb.y, u); out.z = lerp(pa.z, pb.z, u);
        out.vx = lerp(pa.vx, pb.vx, u); out.vz = lerp(pa.vz, pb.vz, u);
        out.facing = lerpAngle(pa.facing, pb.facing, u);
        const src = u < 0.5 ? pa : pb;
        out.anim = src.anim;
        out.animAge = src.animAge + (u < 0.5 ? past - a.tick * DT : past - b.tick * DT);
      }
    }

    const slot = newest.controlled[this.controllerIndex] ?? -1;
    const mine = f.actors[this.side][slot];
    const srv = newest.players[this.side][slot];
    if (mine && srv) this.predictSelf(mine, srv, slot, present - newest.tick * DT, dt, input);
    else this.predicted = null;

    const p = this.ballAt(newest, present);
    const decay = Math.exp(-dt / 0.05);
    this.ballError.x *= decay; this.ballError.y *= decay; this.ballError.z *= decay;
    f.ball.x = p.x + this.ballError.x;
    f.ball.y = Math.max(BALL_RADIUS, p.y + this.ballError.y);
    f.ball.z = p.z + this.ballError.z;
    const v = velocityAt({ p: newest.ball, v: { x: newest.ball.vx, y: newest.ball.vy, z: newest.ball.vz }, gScale: newest.ball.gScale, driftX: newest.ball.driftX }, p.t);
    f.ball.vx = v.x; f.ball.vy = v.y; f.ball.vz = v.z;
    f.ball.live = newest.ball.live;
    return f;
  }

  private predictSelf(out: ActorFrame, srv: ActorFrame, slot: number, age: number, dt: number, input: PlayerInput): void {
    if (!this.predicted || this.predicted.slot !== slot) this.predicted = { slot, x: out.x, z: out.z, vx: out.vx, vz: out.vz };
    const p = this.predicted;
    const t = clamp(age, 0, 0.15);
    const goalX = srv.x + srv.vx * t; const goalZ = srv.z + srv.vz * t;
    const free = srv.y < 0.01 && (srv.anim === 'run' || srv.anim === 'ready' || srv.anim === 'idle');
    if (free && (input.mx !== 0 || input.mz !== 0)) {
      const sp = this.maxSpeedOf(slot);
      const ax = input.mx * sp - p.vx; const az = input.mz * sp - p.vz;
      const k = Math.min(1, (30 * dt) / Math.max(1e-6, Math.hypot(ax, az)));
      p.vx += ax * k; p.vz += az * k;
    } else { p.vx = srv.vx; p.vz = srv.vz; }
    p.x += p.vx * dt; p.z += p.vz * dt;
    const pull = 1 - Math.exp(-dt / (free ? 0.12 : 0.05));
    p.x += (goalX - p.x) * pull; p.z += (goalZ - p.z) * pull;
    if (Math.hypot(goalX - p.x, goalZ - p.z) > 1.5) { p.x = goalX; p.z = goalZ; }
    out.x = p.x; out.z = p.z; out.vx = p.vx; out.vz = p.vz;
  }
}
