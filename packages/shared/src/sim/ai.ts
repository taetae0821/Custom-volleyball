import { hasTrait } from '../domain/traits';
import type { Rng } from '../domain/rng';
import { clamp, COURT, other, secs, signOf, type Side } from './constants';
import type { SimPlayer } from './player';
import { maxSpeed } from './player';
import { isFrontRow } from './rules';

/** AI 가 읽는 경기 상황. MatchSim 이 구현하며, AI 는 이동 의도와 선택만 결정한다. */
export interface AiView {
  readonly rng: Rng;
  readonly players: readonly [readonly SimPlayer[], readonly SimPlayer[]];
  posOf(side: Side, slot: number): number;
}

export interface Spot { x: number; z: number }

/** 서브 리시브 대형: 포지션 폴트가 없는 W 대형 (팀0 기준, 네트를 바라볼 때 +x 가 오른쪽) */
const RECEPTION: Record<number, Spot> = {
  1: { x: 2.4, z: 7.0 }, 2: { x: 3.2, z: 4.3 }, 3: { x: 0.3, z: 2.2 },
  4: { x: -3.2, z: 4.3 }, 5: { x: -2.4, z: 7.0 }, 6: { x: 0, z: 7.6 },
};
const SERVING: Record<number, Spot> = {
  1: { x: 2.2, z: 9.9 }, 2: { x: 2.6, z: 1.3 }, 3: { x: 0, z: 1.1 },
  4: { x: -2.6, z: 1.3 }, 5: { x: -2.8, z: 6.6 }, 6: { x: 0, z: 7.8 },
};

export function formationSpot(side: Side, rotationPos: number, serving: boolean): Spot {
  const base = (serving ? SERVING : RECEPTION)[rotationPos] ?? { x: 0, z: 6 };
  const s = signOf(side);
  return { x: base.x * s, z: base.z * s };
}

/** 전위 3명을 역할에 맞는 레인(왼쪽 OH / 가운데 MB / 오른쪽 OP·S)에 배정한다. */
export function frontLanes(view: AiView, side: Side): Map<number, -1 | 0 | 1> {
  const front = view.players[side].filter((p) => isFrontRow(view.posOf(side, p.slot)));
  const pref = (p: SimPlayer) => (p.who.position === 'OH' ? -1 : p.who.position === 'MB' ? 0 : 1);
  const sorted = [...front].sort((a, b) => pref(a) - pref(b) || view.posOf(side, b.slot) - view.posOf(side, a.slot));
  return new Map(sorted.map((p, i) => [p.slot, (i - 1) as -1 | 0 | 1]));
}
function backLanes(view: AiView, side: Side): Map<number, -1 | 0 | 1> {
  const back = view.players[side].filter((p) => !isFrontRow(view.posOf(side, p.slot)));
  const pref = (p: SimPlayer) => (p.who.position === 'L' ? -1 : p.who.position === 'OH' || p.who.position === 'MB' ? 0 : 1);
  const sorted = [...back].sort((a, b) => pref(a) - pref(b) || a.slot - b.slot);
  return new Map(sorted.map((p, i) => [p.slot, (i - 1) as -1 | 0 | 1]));
}

/** 우리 팀이 공을 가졌을 때, 공을 다루지 않는 선수의 위치 */
export function offenseSpots(view: AiView, side: Side): Map<number, Spot> {
  const s = signOf(side);
  const out = new Map<number, Spot>();
  for (const [slot, lane] of frontLanes(view, side)) {
    const isSetter = view.players[side][slot]?.who.position === 'S';
    out.set(slot, isSetter ? { x: 0.8 * s, z: 1.2 * s } : { x: lane * 3.7 * s, z: (lane === 0 ? 3 : 3.9) * s });
  }
  for (const [slot, lane] of backLanes(view, side)) {
    const isSetter = view.players[side][slot]?.who.position === 'S';
    out.set(slot, isSetter ? { x: 0.8 * s, z: 1.4 * s } : { x: lane * 2.6 * s, z: 6 * s });
  }
  return out;
}

/** 상대가 공격할 때 위치. attackX 를 알면 블로커 두 명이 그쪽으로 모인다. */
export function defenseSpots(view: AiView, side: Side, attackX: number | null): Map<number, Spot> {
  const s = signOf(side);
  const out = new Map<number, Spot>();
  const lanes = frontLanes(view, side);
  for (const [slot, lane] of lanes) out.set(slot, { x: lane * 2.5 * s, z: 0.75 * s });
  if (attackX !== null) {
    const ax = clamp(attackX, -3.9, 3.9);
    const near = [...lanes.keys()].sort((a, b) =>
      Math.abs((view.players[side][a]?.x ?? 0) - ax) - Math.abs((view.players[side][b]?.x ?? 0) - ax));
    const [first, second, third] = near;
    const inward = ax > 0 ? -1 : 1;
    if (first !== undefined) out.set(first, { x: ax + inward * 0.1, z: 0.55 * s });
    if (second !== undefined) out.set(second, { x: ax + inward * 0.85, z: 0.55 * s });
    if (third !== undefined) out.set(third, { x: clamp(-ax * 0.6, -3, 3), z: 3 * s });
  }
  for (const [slot, lane] of backLanes(view, side)) {
    const shift = attackX === null ? 0 : attackX * 0.12;
    out.set(slot, { x: lane * 3 * s + shift, z: (lane === 0 ? 7.7 : 6) * s });
  }
  return out;
}

/** 지점까지 t초 안에 도달하지 못하는 거리(m). 0 이면 여유롭게 도착 */
export function reachDeficit(p: SimPlayer, spot: Spot, t: number): number {
  const d = Math.hypot(p.x - spot.x, p.z - spot.z);
  return Math.max(0, d - maxSpeed(p.who) * Math.max(0, t - 0.12));
}

export interface SetChoice { slot: number; x: number; z: number; quick: boolean }

/** 세터의 공격수 선택. 패스가 좋으면 속공도 고려한다. */
export function chooseAttacker(view: AiView, side: Side, setter: SimPlayer, passQuality: number): SetChoice {
  const s = signOf(side);
  const options: { c: SetChoice; w: number }[] = [];
  for (const [slot, lane] of frontLanes(view, side)) {
    const p = view.players[side][slot];
    if (!p || slot === setter.slot || p.who.position === 'S' || p.airborne) continue;
    const atk = Math.pow(p.who.stats.attack / 70, 2);
    if (p.who.position === 'MB') {
      const good = passQuality > 0.55 && Math.abs(setter.z) < 3;
      if (good) options.push({ c: { slot, x: clamp(setter.x - 1.1 * s, -3.5, 3.5), z: 0.85 * s, quick: true }, w: atk * (hasTrait(p.who, 'quick') ? 1.1 : 0.8) });
    } else {
      options.push({ c: { slot, x: (lane === 0 ? 0.5 : lane * 3.6) * s, z: 0.95 * s, quick: false }, w: atk });
    }
  }
  for (const p of view.players[side]) {
    if (isFrontRow(view.posOf(side, p.slot)) || p.slot === setter.slot) continue;
    if (p.who.position === 'OP' || p.who.position === 'OH') {
      options.push({
        c: { slot: p.slot, x: (p.who.position === 'OP' ? 2.6 : 0) * s, z: 3.35 * s, quick: false },
        w: Math.pow(p.who.stats.attack / 70, 2) * (options.length === 0 ? 1 : hasTrait(p.who, 'backrow') ? 0.55 : 0.35),
      });
    }
  }
  if (options.length === 0) {
    const p = view.players[side].find((x) => x.slot !== setter.slot && x.who.position !== 'L') ?? setter;
    return { slot: p.slot, x: p.x, z: 3.35 * s, quick: false };
  }
  let r = view.rng.next() * options.reduce((sum, o) => sum + o.w, 0);
  for (const o of options) { r -= o.w; if (r <= 0) return o.c; }
  return (options[options.length - 1] as { c: SetChoice }).c;
}

/** 수비 빈 공간을 찾아 공격 코스를 고른다. */
export function chooseAttackTarget(view: AiView, side: Side, from: Spot): Spot {
  const opp = other(side);
  const os = signOf(opp);
  let best: Spot = { x: 0, z: 7 * os };
  let bestScore = -Infinity;
  const blockers = view.players[opp].filter((p) => p.airborne && p.blocking);
  for (let i = 0; i < 9; i++) {
    const c = { x: view.rng.range(-4, 4), z: view.rng.range(3.5, 8.4) * os };
    let nearest = 9;
    for (const d of view.players[opp]) {
      if (d.airborne) continue;
      nearest = Math.min(nearest, Math.hypot(d.x - c.x, d.z - c.z));
    }
    const f = from.z / (from.z - c.z);
    const netX = from.x + (c.x - from.x) * f;
    const blocked = blockers.some((b) => Math.abs(b.x - netX) < 0.5);
    const score = nearest - (blocked ? 2.2 : 0) + view.rng.next() * 2.4;
    if (score > bestScore) { bestScore = score; best = c; }
  }
  return best;
}

export function chooseServeTarget(view: AiView, side: Side): Spot {
  const os = signOf(other(side));
  return { x: view.rng.range(-3.3, 3.3), z: view.rng.range(6, 8.2) * os };
}

/** 목표를 향한 이동 의도. 가까워지면 감속해 떨림을 막는다. */
export function steer(p: SimPlayer, spot: Spot): void {
  const dx = spot.x - p.x;
  const dz = spot.z - p.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.06) { p.wishX = 0; p.wishZ = 0; return; }
  const k = Math.min(1, d / 0.45) / d;
  p.wishX = dx * k;
  p.wishZ = dz * k;
}

/** 반응 속도에 따른 판단 지연(틱) */
export function reactionTicks(p: SimPlayer, rng: Rng): number {
  return secs(0.26 - 0.18 * (p.who.stats.reaction / 100) + rng.next() * 0.06);
}

export const SETTER_SPOT = (side: Side): Spot => ({ x: 0.8 * signOf(side), z: 1.3 * signOf(side) });
export const COURT_CLAMP = (v: number): number => clamp(v, -COURT.halfWidth + 0.3, COURT.halfWidth - 0.3);
