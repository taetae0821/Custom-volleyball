import type { Gender } from '../domain/types';

export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;
export const GRAVITY = 9.81;

/** 좌표계: 네트가 z=0 평면, 팀0(홈)은 +z, 팀1(원정)은 -z. 단위 m */
export const COURT = {
  halfWidth: 4.5,
  halfLength: 9,
  attackLine: 3,
  freeZoneX: 9,
  freeZoneZ: 15,
  /** 네트 그물 폭 */
  netBand: 1,
} as const;
export const BALL_RADIUS = 0.105;
export const BALL_MASS = 0.27;
export const NET_HEIGHT: Record<Gender, number> = { M: 2.43, F: 2.24 };

export const secs = (s: number): number => Math.round(s * TICK_RATE);

export type Side = 0 | 1;
export const other = (s: Side): Side => (s === 0 ? 1 : 0);
/** 해당 팀 진영의 z 부호 */
export const signOf = (s: Side): 1 | -1 => (s === 0 ? 1 : -1);

export interface Vec3 { x: number; y: number; z: number }
export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const clamp01 = (v: number): number => clamp(v, 0, 1);
