import { hasTrait } from '../domain/traits';
import type { MatchPlayer } from '../domain/types';
import { clamp, COURT, DT, GRAVITY, secs, signOf, type Side } from './constants';
import type { Anim } from './protocol';

/** 팔을 뻗은 높이. 신장의 약 1.33배 */
export const standingReach = (p: MatchPlayer): number => (p.heightCm / 100) * 1.33;
export const jumpHeight = (p: MatchPlayer): number => 0.42 + 0.52 * (p.stats.jump / 100) + (hasTrait(p, 'spring') ? 0.04 : 0);
export const maxSpeed = (p: MatchPlayer): number => (3.8 + 2.4 * (p.stats.speed / 100)) * (hasTrait(p, 'jet') ? 1.05 : 1);
/** 다이빙으로 닿는 거리(m) */
export const diveReach = (p: MatchPlayer): number => (hasTrait(p, 'diver') ? 1.6 : 1.35);
/** 도약 후 정점까지 걸리는 시간(초) */
export const timeToPeak = (p: MatchPlayer): number => Math.sqrt((2 * jumpHeight(p)) / GRAVITY);

/** 코트 위 한 자리(slot)의 물리 상태 */
export class SimPlayer {
  x = 0; y = 0; z = 0;
  vx = 0; vy = 0; vz = 0;
  facing = 0;
  anim: Anim = 'ready';
  animTick = 0;
  /** 이 틱까지는 새 동작을 시작할 수 없다 (착지, 다이빙 후 회복) */
  lockUntil = 0;
  /** 같은 선수의 연속 접촉 오판정을 막는 쿨다운 */
  touchCooldown = 0;
  jumpZ = 0;
  blocking = false;
  /** 유저가 직접 타이밍을 맞춘 블로킹이면 성공률 보너스 */
  manualBlock = false;
  swingTick = -1;
  diveTick = -1;
  /** 이동 의도 (정규화 속도) */
  wishX = 0;
  wishZ = 0;

  constructor(readonly side: Side, readonly slot: number, public who: MatchPlayer) {}

  get airborne(): boolean { return this.y > 0.001 || this.vy > 0; }

  setAnim(a: Anim, tick: number): void {
    if (this.anim !== a) { this.anim = a; this.animTick = tick; }
  }
  replayAnim(a: Anim, tick: number): void { this.anim = a; this.animTick = tick; }

  jump(tick: number, block: boolean, forwardAssist: boolean): boolean {
    if (this.airborne || tick < this.lockUntil) return false;
    this.vy = Math.sqrt(2 * GRAVITY * jumpHeight(this.who));
    this.jumpZ = Math.abs(this.z);
    this.blocking = block;
    this.manualBlock = false;
    this.swingTick = -1;
    // 블로킹은 수직 점프, 공격은 도움닫기 속도의 일부만 유지
    const keep = block ? 0.15 : forwardAssist ? 0.3 : 0.45;
    this.vx *= keep;
    this.vz *= keep;
    this.replayAnim(block ? 'block' : 'approach', tick);
    return true;
  }

  dive(tick: number, dx: number, dz: number): boolean {
    if (this.airborne || tick < this.lockUntil) return false;
    const len = Math.hypot(dx, dz) || 1;
    this.vx = (dx / len) * 6.5;
    this.vz = (dz / len) * 6.5;
    this.facing = Math.atan2(dx, dz);
    this.diveTick = tick;
    this.lockUntil = tick + secs(0.85);
    this.replayAnim('dive', tick);
    return true;
  }
  diving(tick: number): boolean { return this.diveTick >= 0 && tick - this.diveTick < secs(0.4); }

  /** 이동 적분. 네트 터치(공중에서 네트로 밀고 들어감)가 발생하면 true */
  integrate(tick: number, protectNet: boolean): boolean {
    const s = signOf(this.side);
    let netTouch = false;
    if (this.airborne) {
      this.y += this.vy * DT;
      this.vy -= GRAVITY * DT;
      if (this.y <= 0 && this.vy < 0) {
        this.y = 0; this.vy = 0; this.vx *= 0.3; this.vz *= 0.3;
        this.lockUntil = Math.max(this.lockUntil, tick + secs(0.12));
        this.blocking = false;
        this.swingTick = -1;
        this.setAnim('ready', tick);
      }
    } else if (tick < this.lockUntil) {
      const damp = this.diving(tick) ? 0.97 : 0.8;
      this.vx *= damp; this.vz *= damp;
    } else {
      const sp = maxSpeed(this.who);
      const ax = this.wishX * sp - this.vx;
      const az = this.wishZ * sp - this.vz;
      const need = Math.hypot(ax, az);
      const maxDv = 30 * DT;
      const k = need > maxDv ? maxDv / need : 1;
      this.vx += ax * k;
      this.vz += az * k;
    }
    this.x += this.vx * DT;
    this.z += this.vz * DT;

    const depth = this.z * s;
    if (this.airborne && !protectNet && depth < 0.16) netTouch = true;
    const minDepth = this.airborne ? 0.16 : 0.35;
    if (depth < minDepth) { this.z = minDepth * s; if (this.vz * s < 0) this.vz = 0; }
    this.x = clamp(this.x, -COURT.freeZoneX + 1, COURT.freeZoneX - 1);
    this.z = clamp(this.z, -COURT.freeZoneZ + 1, COURT.freeZoneZ - 1);
    return netTouch;
  }

  updateLocomotionAnim(tick: number, ballX: number, ballZ: number): void {
    if (this.airborne || tick < this.lockUntil) return;
    const age = tick - this.animTick;
    const oneShot = this.anim !== 'idle' && this.anim !== 'ready' && this.anim !== 'run';
    if (oneShot && age < secs(0.45)) return;
    const speed = Math.hypot(this.vx, this.vz);
    this.setAnim(speed > 0.6 ? 'run' : 'ready', tick);
    const want = speed > 3.2 ? Math.atan2(this.vx, this.vz) : Math.atan2(ballX - this.x, ballZ - this.z);
    let d = want - this.facing;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.facing += clamp(d, -0.2, 0.2);
    this.facing = Math.atan2(Math.sin(this.facing), Math.cos(this.facing));
  }
}
