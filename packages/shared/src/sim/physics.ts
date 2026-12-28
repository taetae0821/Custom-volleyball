import RAPIER from '@dimforge/rapier3d-compat';
import { BALL_MASS, BALL_RADIUS, COURT, DT, GRAVITY, type Vec3 } from './constants';

let ready: Promise<void> | null = null;
/** Rapier WASM 초기화. MatchSim 생성 전에 반드시 한 번 기다려야 한다. */
export function initPhysics(): Promise<void> {
  ready ??= RAPIER.init();
  return ready;
}

export interface BallStep { hitNet: boolean; hitFloor: boolean }

/** 공 강체 + 고정 충돌체(바닥, 네트, 지주). 서버와 오프라인 연습 모드가 동일하게 쓴다. */
export class BallWorld {
  private readonly world: RAPIER.World;
  private readonly events: RAPIER.EventQueue;
  private readonly body: RAPIER.RigidBody;
  private readonly floorHandle: number;
  private readonly netHandle: number;
  private readonly postHandles = new Set<number>();

  constructor(netHeight: number) {
    this.world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    this.world.timestep = DT;
    this.events = new RAPIER.EventQueue(true);

    this.floorHandle = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(40, 0.5, 40).setTranslation(0, -0.5, 0).setRestitution(0.75).setFriction(0.6),
    ).handle;
    this.netHandle = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(COURT.halfWidth + 0.25, COURT.netBand / 2, 0.02)
        .setTranslation(0, netHeight - COURT.netBand / 2, 0).setRestitution(0).setFriction(0.3),
    ).handle;
    for (const x of [-5.4, 5.4]) {
      this.postHandles.add(this.world.createCollider(
        RAPIER.ColliderDesc.cylinder((netHeight + 0.1) / 2, 0.06).setTranslation(x, (netHeight + 0.1) / 2, 0).setRestitution(0.4),
      ).handle);
    }
    this.body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setCcdEnabled(true).setCanSleep(false).setTranslation(0, 1, 5),
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.ball(BALL_RADIUS).setMass(BALL_MASS).setRestitution(0.6).setFriction(0.4)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
      this.body,
    );
  }

  launch(p: Vec3, v: Vec3, gScale: number, driftX: number): void {
    this.body.setTranslation(p, true);
    this.body.setLinvel(v, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setGravityScale(gScale, true);
    this.body.resetForces(true);
    if (driftX !== 0) this.body.addForce({ x: driftX * BALL_MASS, y: 0, z: 0 }, true);
  }

  /** 충돌 이후에는 회전/흔들림 효과를 제거해 단순 탄도로 되돌린다. */
  clearSpin(): void {
    this.body.setGravityScale(1, true);
    this.body.resetForces(true);
  }

  place(p: Vec3): void {
    this.launch(p, { x: 0, y: 0, z: 0 }, 1, 0);
  }

  step(): BallStep {
    this.world.step(this.events);
    const out: BallStep = { hitNet: false, hitFloor: false };
    this.events.drainCollisionEvents((a, b, started) => {
      if (!started) return;
      if (a === this.floorHandle || b === this.floorHandle) out.hitFloor = true;
      if (a === this.netHandle || b === this.netHandle || this.postHandles.has(a) || this.postHandles.has(b)) out.hitNet = true;
    });
    // 초당 30m 급 강타는 CCD 가 있어도 한 틱 동안 바닥에 파고들 수 있어 직접 되돌린다
    const p = this.body.translation();
    if (p.y < BALL_RADIUS - 0.01) {
      const v = this.body.linvel();
      this.body.setTranslation({ x: p.x, y: BALL_RADIUS, z: p.z }, true);
      if (v.y < 0) this.body.setLinvel({ x: v.x * 0.8, y: -v.y * 0.6, z: v.z * 0.8 }, true);
      out.hitFloor = true;
    }
    return out;
  }

  get position(): Vec3 { const t = this.body.translation(); return { x: t.x, y: t.y, z: t.z }; }
  get velocity(): Vec3 { const v = this.body.linvel(); return { x: v.x, y: v.y, z: v.z }; }

  /** WASM 메모리는 GC 대상이 아니므로 경기 종료 시 반드시 호출한다. */
  dispose(): void {
    this.events.free();
    this.world.free();
  }
}
