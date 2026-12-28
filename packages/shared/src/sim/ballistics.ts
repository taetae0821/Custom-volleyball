import { BALL_RADIUS, DT, GRAVITY, type Vec3 } from './constants';

/** 접촉 사이의 공은 순수 탄도 운동이다. 서버 AI, 클라이언트 보간/예측이 이 식을 공유한다. */
export interface Flight {
  p: Vec3;
  v: Vec3;
  /** 톱스핀은 중력 배율로 표현 (1 = 무회전) */
  gScale: number;
  /** 플로터 서브의 횡방향 흔들림 가속도 */
  driftX: number;
}

/** Rapier 의 semi-implicit Euler 적분과 일치하는 이산 해 */
export function flightAt(f: Flight, t: number): Vec3 {
  const h = 0.5 * t * (t + DT);
  return {
    x: f.p.x + f.v.x * t + f.driftX * h,
    y: f.p.y + f.v.y * t - GRAVITY * f.gScale * h,
    z: f.p.z + f.v.z * t,
  };
}

export function velocityAt(f: Flight, t: number): Vec3 {
  return { x: f.v.x + f.driftX * t, y: f.v.y - GRAVITY * f.gScale * t, z: f.v.z };
}

/** 하강하면서 높이 y 를 지나는 시각. 도달하지 못하면 null */
export function timeAtHeight(f: Flight, y: number): number | null {
  const g = GRAVITY * f.gScale;
  const b = f.v.y - 0.5 * g * DT;
  const disc = b * b + 2 * g * (f.p.y - y);
  if (disc < 0) return null;
  const t = (b + Math.sqrt(disc)) / g;
  return t >= 0 ? t : null;
}

export function landing(f: Flight): { t: number; p: Vec3 } {
  const t = timeAtHeight(f, BALL_RADIUS) ?? 0;
  return { t, p: flightAt(f, t) };
}

/** 정점 높이를 지정해 목표점(하강 중 통과)으로 보내는 속도 */
export function solveArc(from: Vec3, to: Vec3, apexY: number, gScale = 1): { v: Vec3; t: number } {
  const g = GRAVITY * gScale;
  const apex = Math.max(apexY, from.y + 0.05, to.y + 0.05);
  const vy = Math.sqrt(2 * g * (apex - from.y));
  const t = vy / g + Math.sqrt((2 * (apex - to.y)) / g);
  return { v: { x: (to.x - from.x) / t, y: vy + 0.5 * g * DT, z: (to.z - from.z) / t }, t };
}

/**
 * 강타/서브용: 수평 속도를 기준으로 바닥 목표점까지 보내되, 네트 위 여유 높이를 만족할 때까지 속도를 낮춘다.
 */
export function solveDrive(
  from: Vec3, to: { x: number; z: number }, speed: number, gScale: number, clearHeight: number,
): { v: Vec3; t: number } {
  const g = GRAVITY * gScale;
  const d = Math.hypot(to.x - from.x, to.z - from.z);
  let t = Math.max(0.12, d / Math.max(4, speed));
  const crosses = from.z * to.z < 0;
  const frac = crosses ? from.z / (from.z - to.z) : 0;
  for (let i = 0; i < 60; i++) {
    const vy = (BALL_RADIUS - from.y) / t + 0.5 * g * t;
    const tn = frac * t;
    const yn = from.y + vy * tn - 0.5 * g * tn * tn;
    if (!crosses || yn >= clearHeight) break;
    t *= 1.05;
  }
  const vy = (BALL_RADIUS - from.y) / t + 0.5 * g * t;
  return { v: { x: (to.x - from.x) / t, y: vy + 0.5 * g * DT, z: (to.z - from.z) / t }, t };
}
