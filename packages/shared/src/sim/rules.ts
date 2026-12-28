import type { MatchPlayer, Position } from '../domain/types';
import { BALL_RADIUS, COURT, signOf, type Side } from './constants';

/** 물리와 분리된 순수 배구 규칙. 전부 단위 테스트 대상이다. */

export interface MatchFormat { setsToWin: number; points: number; decidingPoints: number }
export type FormatId = 'quick' | 'standard' | 'official';
export const FORMATS: Record<FormatId, MatchFormat & { label: string }> = {
  quick: { label: '퀵 (1세트 15점)', setsToWin: 1, points: 15, decidingPoints: 15 },
  standard: { label: '스탠다드 (3세트 15점)', setsToWin: 2, points: 15, decidingPoints: 15 },
  official: { label: '정식 (5세트 25점)', setsToWin: 3, points: 25, decidingPoints: 15 },
};

export function pointsToWin(f: MatchFormat, setsWon: readonly [number, number]): number {
  const deciding = setsWon[0] === f.setsToWin - 1 && setsWon[1] === f.setsToWin - 1;
  return deciding ? f.decidingPoints : f.points;
}

/** 목표 점수 도달 + 2점차 (듀스) */
export function setWinner(score: readonly [number, number], target: number): Side | null {
  const [a, b] = score;
  if (Math.max(a, b) < target || Math.abs(a - b) < 2) return null;
  return a > b ? 0 : 1;
}

/** slot(라인업 순번 0~5)의 현재 로테이션 자리 1~6. 로테이션은 시계 방향(2번→1번→6번…) */
export function rotationPosition(slot: number, rotations: number): number {
  return ((((slot - rotations) % 6) + 6) % 6) + 1;
}
export function slotAtPosition(position: number, rotations: number): number {
  return (position - 1 + rotations) % 6;
}
export const isFrontRow = (position: number): boolean => position >= 2 && position <= 4;

/** 공 일부라도 라인에 닿으면 인. 공이 눌리는 접지 반경만 인정한다. */
export function isInCourt(x: number, z: number): boolean {
  const m = BALL_RADIUS * 0.6;
  return Math.abs(x) <= COURT.halfWidth + m && Math.abs(z) <= COURT.halfLength + m;
}

/** 안테나 안쪽이면서 네트 위로 통과했는지 */
export function crossingFault(x: number, y: number, netHeight: number): 'antenna' | 'under' | null {
  if (Math.abs(x) > COURT.halfWidth - BALL_RADIUS) return 'antenna';
  if (y < netHeight - COURT.netBand + BALL_RADIUS) return 'under';
  return null;
}

/**
 * 서브 순간 포지션 폴트(로테이션 반칙) 검사.
 * 전위는 대응하는 후위보다 네트에 가깝고, 같은 줄에서는 좌-중-우 순서를 지켜야 한다.
 */
export function hasPositionFault(side: Side, at: (rotationPos: number) => { x: number; z: number }): boolean {
  const s = signOf(side);
  // 팀 시점으로 변환: depth 는 네트까지의 거리, right 는 네트를 바라볼 때 오른쪽
  const depth = (p: number) => at(p).z * s;
  const right = (p: number) => at(p).x * s;
  const tol = 0.05;
  for (const [f, b] of [[4, 5], [3, 6], [2, 1]] as const) if (depth(f) > depth(b) + tol) return true;
  for (const [l, r] of [[4, 3], [3, 2], [5, 6], [6, 1]] as const) if (right(l) > right(r) + tol) return true;
  return false;
}

/** 리베로가 자동으로 교대할 자리. 후위 미들 블로커이며, 서브 차례인 1번은 제외한다. */
export function liberoSlot(
  positionOf: (slot: number) => Position, rotations: number, teamIsServing: boolean,
): number | null {
  for (const pos of [6, 5, 1]) {
    if (pos === 1 && teamIsServing) continue;
    const slot = slotAtPosition(pos, rotations);
    if (positionOf(slot) === 'MB') return slot;
  }
  return null;
}

export const MAX_SUBS_PER_SET = 6;

/** 세트별 교체 관리: 선발은 한 번 나갔다가 자기 자리로 한 번만 돌아올 수 있다. */
export class SubstitutionBook {
  used = 0;
  private readonly pair = new Map<number, { starter: string; sub: string; returned: boolean }>();
  private readonly spent = new Set<string>();

  check(slot: number, current: MatchPlayer, incoming: MatchPlayer): string | null {
    if (this.used >= MAX_SUBS_PER_SET) return '이번 세트의 교체 횟수(6회)를 모두 사용했습니다.';
    if (incoming.position === 'L') return '리베로는 일반 교체로 투입할 수 없습니다.';
    const p = this.pair.get(slot);
    if (!p) return this.spent.has(incoming.id) ? '이 세트에서 다시 투입할 수 없는 선수입니다.' : null;
    if (p.returned) return '이 자리는 이번 세트에서 더 이상 교체할 수 없습니다.';
    if (current.id !== p.sub || incoming.id !== p.starter) return '교체로 나간 선수만 같은 자리에 복귀할 수 있습니다.';
    return null;
  }

  apply(slot: number, current: MatchPlayer, incoming: MatchPlayer): void {
    this.used++;
    const p = this.pair.get(slot);
    if (p) p.returned = true;
    else this.pair.set(slot, { starter: current.id, sub: incoming.id, returned: false });
    this.spent.add(current.id);
    this.spent.add(incoming.id);
  }
}
