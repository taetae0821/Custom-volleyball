import { beforeAll, describe, expect, it } from 'vitest';
import { buildAiTeam } from '../src';
import { Btn, initPhysics, MatchSim, signOf, type ControllerSpec, type PlayerInput, type SimEvent, type Side } from '../src/sim';

beforeAll(() => initPhysics());
const make = (seed: number, controllers: ControllerSpec[] = [], format: 'quick' | 'official' = 'quick', g: 'M' | 'F' = 'M', aiLevel = 0.6) =>
  new MatchSim({ seed, gender: g, format, aiLevel, teams: [buildAiTeam(g, 0.5, 1), buildAiTeam(g, 0.5, 2)], controllers });
const input = (p: Partial<PlayerInput>): PlayerInput => ({ seq: 0, mx: 0, mz: 0, aimX: 0, aimZ: 0, buttons: 0, ...p });

/** 화면의 타이밍 표시만 보고 조작하는 가상 유저 */
class Bot {
  constructor(private sim: MatchSim, private id: string, private side: Side, private index: number) {}
  update(): void {
    const s = this.sim.getSnapshot();
    const slot = s.controlled[this.index] ?? 0;
    const me = this.sim.players[this.side][slot];
    if (!me) return;
    const os = -signOf(this.side);
    let buttons = 0;
    if (s.phase === 'preServe' && this.sim.serving === this.side) {
      if (s.serveStage === 'ready') buttons = s.tick % 2 ? Btn.ACTION : 0;
      if (s.serveStage === 'charging') buttons = s.servePower < 0.8 ? Btn.ACTION : 0;
      if (s.serveStage === 'toss' && s.mark && s.tick >= s.mark.tick - 1) buttons = Btn.ACTION;
    } else if (s.phase === 'rally' && s.mark && s.mark.side === this.side && s.mark.slot === slot) {
      const left = s.mark.tick - s.tick;
      const third = s.touchSide === this.side && s.touches === 2;
      if (third) {
        if (left <= 26 && left > 20) buttons |= Btn.JUMP;
        if (left <= 1) buttons |= Btn.ACTION;
      } else if (left <= 12 && left > 2) buttons = Btn.ACTION;
    } else if (s.phase === 'rally' && s.mark && s.mark.side !== this.side && s.touchSide !== this.side && s.touches === 2) {
      // 상대 스파이크에 맞춰 블로킹
      const left = s.mark.tick - s.tick;
      if (left <= 21 && left > 16) buttons = Btn.JUMP;
    }
    // 토스는 상대 블로커가 적은 쪽으로, 공격은 수비가 빈 곳으로
    const foes = this.sim.players[this.side === 0 ? 1 : 0];
    const crowd = (x: number, z: number) => Math.min(...foes.map((f) => Math.hypot(f.x - x, f.z - z)));
    const spots = [-3.4, -1.5, 1.5, 3.4].flatMap((x) => [4.5, 6.5, 8].map((z) => ({ x, z: z * os })));
    const best = spots.reduce((a, b) => (crowd(b.x, b.z) > crowd(a.x, a.z) ? b : a));
    const wing = crowd(-3.4, 0.6 * os) > crowd(3.4, 0.6 * os) ? -3.4 : 3.4;
    this.sim.setInput(this.id, input({ aimX: s.touches === 1 ? wing : best.x, aimZ: best.z, buttons }));
  }
}

describe('MatchSim', () => {
  it('AI 경기를 규칙대로 끝까지 진행한다 (남/여)', () => {
    for (const g of ['M', 'F'] as const) {
      const m = make(11, [], 'official', g);
      let touches = 0;
      let last: Side | null = null;
      let prev = 0;
      while (m.phase !== 'matchEnd' && m.tick < 60 * 60 * 200) {
        m.step();
        for (const e of m.drainEvents()) {
          if (e.t === 'hit' && e.kind !== 'block') {
            touches = e.kind === 'serve' ? 0 : last === e.side ? touches + 1 : 1;
            last = e.side;
            expect(touches).toBeLessThanOrEqual(3);
          } else if (e.t === 'hit') { last = null; touches = 0; }
          if (e.t === 'point') { last = null; expect(m.score[0] + m.score[1]).toBe(prev + 1); }
        }
        prev = m.score[0] + m.score[1];
        expect(m.getSnapshot().ball.y).toBeGreaterThan(-0.2);
      }
      expect(m.phase).toBe('matchEnd');
      expect(Math.max(...m.setsWon)).toBe(3);
      for (const [a, b] of m.setScores) expect(Math.abs(a - b)).toBeGreaterThanOrEqual(2);
      m.dispose();
    }
  });

  it('같은 시드와 입력이면 결과가 같다 (결정론)', () => {
    const run = () => { const m = make(5); for (let i = 0; i < 6000; i++) m.step(); const r = JSON.stringify([m.getState(), m.getSnapshot()]); m.dispose(); return r; };
    expect(run()).toBe(run());
  });

  it('유저가 타이밍을 맞추면 서브·리시브·토스·스파이크를 모두 수행하고 쉬움~보통 AI를 이긴다', () => {
    let wins = 0;
    const kinds = new Set<string>();
    // 명단이 바뀌어도 결과가 흔들리지 않게 양 팀을 같은 선수로 맞춘다. 실제 승률은 약 75%
    const team = () => buildAiTeam('M', 0.5, 1);
    for (let seed = 1; seed <= 24; seed++) {
      const m = new MatchSim({ seed, gender: 'M', format: 'quick', aiLevel: 0.3, teams: [team(), team()], controllers: [{ id: 'u', side: 0, assist: true }] });
      const bot = new Bot(m, 'u', 0, 0);
      while (m.phase !== 'matchEnd' && m.tick < 60 * 60 * 40) {
        bot.update(); m.step();
        const slot = m.getSnapshot().controlled[0];
        for (const e of m.drainEvents()) if (e.t === 'hit' && e.side === 0 && e.slot === slot) kinds.add(e.kind);
      }
      if (m.winner === 0) wins++;
      m.dispose();
    }
    for (const k of ['serve', 'receive', 'toss', 'spike']) expect(kinds).toContain(k);
    expect(wins).toBeGreaterThan(12);
  });

  it('조작 품질이 결과에 반영된다: 손을 놓은 유저는 진다', () => {
    let losses = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const m = make(seed, [{ id: 'u', side: 0, assist: true }]);
      while (m.phase !== 'matchEnd' && m.tick < 60 * 60 * 40) m.step();
      if (m.winner === 1) losses++;
      m.dispose();
    }
    expect(losses).toBe(4);
  });

  it('서브 8초 초과는 상대 득점', () => {
    const m = make(3, [{ id: 'a', side: 0, assist: true }, { id: 'b', side: 1, assist: true }]);
    const seen: SimEvent[] = [];
    for (let i = 0; i < 60 * 16; i++) { m.step(); seen.push(...m.drainEvents()); }
    expect(seen.find((e) => e.t === 'point')).toMatchObject({ reason: 'serveTimeout' });
    m.dispose();
  });

  it('선수 전환은 자기 팀에서만, 다른 유저가 쓰는 자리는 불가 (2대2 확장)', () => {
    const m = make(3, [
      { id: 'a', side: 0, assist: false, slots: [0, 1, 2] }, { id: 'b', side: 0, assist: false, slots: [3, 4, 5] },
      { id: 'c', side: 1, assist: false }, { id: 'd', side: 1, assist: false, slots: [5] },
    ]);
    expect(m.switchTo('a', 2)).toBe(true);
    expect(m.switchTo('a', 4)).toBe(false);
    expect(m.switchTo('a', 9)).toBe(false);
    expect(m.switchTo('nobody', 1)).toBe(false);
    expect(m.switchTo('c', 5)).toBe(false);
    for (let i = 0; i < 3000; i++) m.step();
    m.dispose();
  });

  it('이동 입력은 최대 속도를 넘지 못하고 네트를 넘어가지 못한다', () => {
    const m = make(4, [{ id: 'u', side: 0, assist: false }]);
    let minZ = 99; let maxV = 0;
    for (let i = 0; i < 2000; i++) {
      m.setInput('u', input({ mz: -1 }));
      m.step();
      const p = m.players[0][m.getSnapshot().controlled[0] ?? 0];
      if (!p) continue;
      minZ = Math.min(minZ, p.z); maxV = Math.max(maxV, Math.hypot(p.vx, p.vz));
    }
    expect(minZ).toBeGreaterThan(0);
    expect(maxV).toBeLessThan(6.5);
    m.dispose();
  });

  it('교체는 랠리 사이에만 가능하고 코트 위 선수가 바뀐다', () => {
    const m = make(6);
    const benchId = buildAiTeam('M', 0.5, 1).bench[0]?.id as string;
    expect(m.substitute(0, 1, benchId)).toBeNull();
    expect(m.getState().onCourt[0]).toContain(benchId);
    expect(m.substitute(0, 2, benchId)).not.toBeNull();
    expect(m.substitute(0, 2, '없는선수')).not.toBeNull();
    while (m.phase !== 'rally') m.step();
    expect(m.substitute(0, 1, benchId)).toContain('랠리 사이');
    m.dispose();
  });

  it('몰수패와 접속 끊김 대행', () => {
    const m = make(7, [{ id: 'u', side: 1, assist: false }]);
    m.setConnected('u', false);
    for (let i = 0; i < 60 * 40; i++) m.step();
    expect(m.score[0] + m.score[1]).toBeGreaterThan(0);
    m.forfeit(1);
    expect(m.winner).toBe(0);
    expect(m.phase).toBe('matchEnd');
    m.dispose();
  });
});
