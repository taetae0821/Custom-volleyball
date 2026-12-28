import { beforeAll, describe, expect, it } from 'vitest';
import { buildAiTeam } from '@cv/shared';
import { decodeSnapshot, encodeSnapshot, initPhysics, MatchSim, NEUTRAL_INPUT, type Snapshot } from '@cv/shared/sim';
import { SnapshotInterpolator } from '../src/game/interpolation';

beforeAll(() => initPhysics());

/** 실제 시뮬레이션을 지연/지터/손실이 있는 네트워크로 흘려보내고 화면 오차를 잰다. */
function run(oneWayMs: number, jitterMs: number, loss: number) {
  const sim = new MatchSim({ seed: 9, gender: 'M', format: 'quick', teams: [buildAiTeam('M', 0.5, 1), buildAiTeam('M', 0.5, 2)], controllers: [{ id: 'a', side: 0, assist: true }] });
  const interp = new SnapshotInterpolator(0, 0, () => 5);
  const wire: { at: number; s: Snapshot }[] = [];
  let r = 1;
  const rand = () => { r = (r * 16807) % 2147483647; return r / 2147483647; };
  const errors: number[] = []; let maxStep = 0; let prev: { x: number; y: number; z: number } | null = null; let lastArrive = 0;
  for (let i = 1; i <= 60 * 60; i++) {
    sim.step();
    const now = (i * 1000) / 60;
    const hit = sim.drainEvents().some((e) => e.t === 'hit' || e.t === 'net');
    if ((hit || i % 2 === 0) && (hit || rand() >= loss)) {
      lastArrive = Math.max(lastArrive, now + oneWayMs + rand() * jitterMs); // TCP: 순서 보장
      wire.push({ at: lastArrive, s: decodeSnapshot(encodeSnapshot(sim.getSnapshot())) });
    }
    while (wire[0] && wire[0].at <= now) interp.push((wire.shift() as { s: Snapshot }).s, now, oneWayMs * 2);
    const f = interp.update(now, 1 / 60, oneWayMs * 2, NEUTRAL_INPUT);
    if (sim.phase === 'rally' && f.snap?.phase === 'rally' && i > 120) {
      const b = sim.getSnapshot().ball;
      errors.push(Math.hypot(f.ball.x - b.x, f.ball.y - b.y, f.ball.z - b.z));
      if (prev) maxStep = Math.max(maxStep, Math.hypot(f.ball.x - prev.x, f.ball.y - prev.y, f.ball.z - prev.z));
      prev = { x: f.ball.x, y: f.ball.y, z: f.ball.z };
    } else prev = null;
  }
  sim.dispose();
  errors.sort((a, b) => a - b);
  return { median: errors[Math.floor(errors.length / 2)] as number, p90: errors[Math.floor(errors.length * 0.9)] as number, maxStep, n: errors.length };
}

describe('스냅샷 보간', () => {
  it('국내 지연(편도 20ms, 지터 10ms, 손실 5%)에서 공 위치 오차가 작고 순간이동이 없다', () => {
    const r = run(20, 10, 0.05);
    expect(r.n).toBeGreaterThan(500);
    expect(r.median).toBeLessThan(0.3);
    expect(r.p90).toBeLessThan(0.9);
    expect(r.maxStep).toBeLessThan(1.3); // 30m/s 공의 한 프레임 이동 0.5m + 오차 감쇠
  });
  it('나쁜 회선(편도 80ms, 지터 40ms, 손실 15%)에서도 궤적을 따라간다', () => {
    const r = run(80, 40, 0.15);
    expect(r.median).toBeLessThan(0.8);
    expect(r.maxStep).toBeLessThan(3);
  });
  it('오래된 패킷은 무시한다', () => {
    const interp = new SnapshotInterpolator(0, 0, () => 5);
    const sim = new MatchSim({ seed: 1, gender: 'M', format: 'quick', teams: [buildAiTeam('M', 0.5, 1), buildAiTeam('M', 0.5, 2)], controllers: [] });
    for (let i = 0; i < 10; i++) sim.step();
    const old = sim.getSnapshot();
    for (let i = 0; i < 10; i++) sim.step();
    interp.push(sim.getSnapshot(), 100, 0);
    interp.push(old, 110, 0);
    expect(interp.update(120, 1 / 60, 0, NEUTRAL_INPUT).snap?.tick).toBe(20);
    sim.dispose();
  });
});
