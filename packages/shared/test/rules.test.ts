import { describe, expect, it } from 'vitest';
import { getCatalog, toMatchPlayer, type Position } from '../src';
import {
  crossingFault, decodeSnapshot, encodeSnapshot, FORMATS, hasPositionFault, isInCourt, liberoSlot, pointsToWin, rotationPosition, sanitizeInput,
  setWinner, slotAtPosition, solveArc, flightAt, timeAtHeight, solveDrive, SubstitutionBook, type Snapshot,
} from '../src/sim';

describe('점수/세트', () => {
  it('25점, 2점차 듀스', () => {
    expect(setWinner([24, 20], 25)).toBeNull();
    expect(setWinner([25, 23], 25)).toBe(0);
    expect(setWinner([25, 24], 25)).toBeNull();
    expect(setWinner([30, 32], 25)).toBe(1);
  });
  it('파이널 세트만 15점', () => {
    expect(pointsToWin(FORMATS.official, [2, 1])).toBe(25);
    expect(pointsToWin(FORMATS.official, [2, 2])).toBe(15);
  });
});

describe('로테이션', () => {
  it('시계 방향: 2번이 1번으로, 1번이 6번으로', () => {
    expect(rotationPosition(1, 0)).toBe(2);
    expect(rotationPosition(1, 1)).toBe(1);
    expect(rotationPosition(0, 1)).toBe(6);
    for (let r = 0; r < 13; r++) for (let p = 1; p <= 6; p++) expect(rotationPosition(slotAtPosition(p, r), r)).toBe(p);
  });
  it('포지션 폴트: 전후/좌우 순서', () => {
    const legal: Record<number, { x: number; z: number }> = {
      1: { x: 3, z: 7 }, 2: { x: 3, z: 3 }, 3: { x: 0, z: 3 }, 4: { x: -3, z: 3 }, 5: { x: -3, z: 7 }, 6: { x: 0, z: 7 },
    };
    const at = (o: typeof legal) => (p: number) => o[p] as { x: number; z: number };
    expect(hasPositionFault(0, at(legal))).toBe(false);
    expect(hasPositionFault(0, at({ ...legal, 2: { x: 3, z: 8 } }))).toBe(true);
    expect(hasPositionFault(0, at({ ...legal, 3: { x: -4, z: 3 } }))).toBe(true);
    const mirrored = Object.fromEntries(Object.entries(legal).map(([k, v]) => [k, { x: -v.x, z: -v.z }]));
    expect(hasPositionFault(1, at(mirrored))).toBe(false);
  });
  it('리베로는 후위 미들 블로커와 교대하고 서브 자리는 제외', () => {
    const pos: Position[] = ['MB', 'OH', 'OP', 'MB', 'S', 'OH'];
    const of = (s: number) => pos[s] as Position;
    expect(liberoSlot(of, 0, true)).toBeNull();
    expect(liberoSlot(of, 0, false)).toBe(0);
    expect(liberoSlot(of, 1, true)).toBe(0);
  });
});

describe('라인/네트 판정', () => {
  it('라인에 닿으면 인', () => {
    expect(isInCourt(4.5, 9)).toBe(true);
    expect(isInCourt(4.55, 0)).toBe(true);
    expect(isInCourt(4.6, 0)).toBe(false);
    expect(isInCourt(0, -9.2)).toBe(false);
  });
  it('안테나 밖/네트 아래 통과', () => {
    expect(crossingFault(0, 3, 2.43)).toBeNull();
    expect(crossingFault(4.6, 3, 2.43)).toBe('antenna');
    expect(crossingFault(0, 1, 2.43)).toBe('under');
  });
});

describe('선수 교체', () => {
  const [a, b, c] = getCatalog().cards.filter((x) => x.position === 'OH' && x.season === '25-26').map((x) => toMatchPlayer(x, 1));
  it('선발은 같은 자리에 한 번만 복귀할 수 있다', () => {
    if (!a || !b || !c) throw new Error('fixture');
    const book = new SubstitutionBook();
    expect(book.check(0, a, b)).toBeNull();
    book.apply(0, a, b);
    expect(book.check(0, b, c)).not.toBeNull();
    expect(book.check(1, c, a)).not.toBeNull();
    expect(book.check(0, b, a)).toBeNull();
    book.apply(0, b, a);
    expect(book.check(0, a, b)).not.toBeNull();
  });
});

describe('탄도', () => {
  it('solveArc 은 목표점을 지난다', () => {
    const from = { x: 1, y: 1, z: 7 };
    const to = { x: -2, y: 3, z: 1 };
    const { v, t } = solveArc(from, to, 5);
    const p = flightAt({ p: from, v, gScale: 1, driftX: 0 }, t);
    expect(p.x).toBeCloseTo(to.x, 5); expect(p.y).toBeCloseTo(to.y, 5); expect(p.z).toBeCloseTo(to.z, 5);
    expect(timeAtHeight({ p: from, v, gScale: 1, driftX: 0 }, 3)).toBeCloseTo(t, 3);
  });
  it('solveDrive 는 네트 여유 높이를 지킨다', () => {
    const from = { x: 0, y: 3, z: 1 };
    const { v } = solveDrive(from, { x: 1, z: -5 }, 28, 1.3, 2.6);
    const tNet = 1 / -v.z;
    expect(flightAt({ p: from, v, gScale: 1.3, driftX: 0 }, tNet).y).toBeGreaterThan(2.5);
  });
});

describe('네트워크 코덱', () => {
  it('스냅샷 왕복 오차가 1cm 미만이고 크기가 작다', () => {
    const player = { x: -3.217, y: 0.512, z: -7.77, vx: 5.1, vz: -2, facing: -3.1, anim: 'spike' as const, animAge: 0.42 };
    const s: Snapshot = {
      tick: 123456, phase: 'rally', serveStage: 'toss', servePower: 0.5, touches: 2, touchSide: 1, controlled: [3, 5],
      ball: { x: 1.234, y: 3.456, z: -8.9, vx: -20.5, vy: 9.1, vz: 30.2, gScale: 1.45, driftX: -1.2, live: true },
      mark: { x: 2, z: -4, tick: 123500, side: 1, slot: 4 }, players: [Array(6).fill(player), Array(6).fill(player)],
    };
    const buf = encodeSnapshot(s);
    expect(buf.byteLength).toBeLessThan(200);
    const d = decodeSnapshot(new Uint8Array(buf));
    expect(d).toMatchObject({ tick: 123456, phase: 'rally', serveStage: 'toss', touches: 2, touchSide: 1, controlled: [3, 5] });
    expect(d.mark).toMatchObject({ side: 1, slot: 4, tick: 123500 });
    expect(d.ball.vz).toBeCloseTo(30.2, 2);
    expect(d.players[1][5]?.x).toBeCloseTo(-3.217, 2);
    expect(d.players[0][0]?.anim).toBe('spike');
  });
  it('조작 입력은 정규화되고 비정상 값은 거부된다', () => {
    expect(sanitizeInput([1, 100, 0, 999, -999, 255])).toEqual({ seq: 1, mx: 1, mz: 0, aimX: 7, aimZ: -12, buttons: 7 });
    for (const bad of [null, {}, [1, 2], [1, NaN, 0, 0, 0, 0], ['1', 0, 0, 0, 0, 0]]) expect(sanitizeInput(bad)).toBeNull();
  });
});
