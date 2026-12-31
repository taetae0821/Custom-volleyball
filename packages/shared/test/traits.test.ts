import { beforeAll, describe, expect, it } from 'vitest';
import { buildAiTeam, type MatchTeam, type TraitId } from '../src';
import { initPhysics, MatchSim } from '../src/sim';
import { diveReach, jumpHeight, maxSpeed } from '../src/sim/player';

beforeAll(() => initPhysics());

const withTraits = (team: MatchTeam, traits: TraitId[]): MatchTeam => {
  const f = (p: MatchTeam['starters'][number]) => ({ ...p, traits });
  return { ...team, starters: team.starters.map(f), libero: team.libero && f(team.libero), bench: team.bench.map(f) };
};

/** 능력치가 같은 두 팀을 붙이고 홈팀에만 특성을 줘서 접촉 품질을 비교한다 */
function measure(traits: TraitId[]) {
  const sum: Record<string, { n: number; q: number; v: number }> = {};
  const wins: [number, number] = [0, 0];
  for (let seed = 1; seed <= 6; seed++) {
    const base = buildAiTeam('M', 0.6, 1);
    const m = new MatchSim({ seed, gender: 'M', format: 'quick', aiLevel: 0.6, teams: [withTraits(base, traits), withTraits(base, [])], controllers: [] });
    while (m.phase !== 'matchEnd' && m.tick < 60 * 60 * 60) {
      m.step();
      for (const e of m.drainEvents()) if (e.t === 'hit') {
        const s = (sum[`${e.kind === 'serve' && m['serveJump'] ? 'jumpServe' : e.kind}${e.side}`] ??= { n: 0, q: 0, v: 0 });
        s.n++; s.q += e.q; s.v += e.speed;
      }
    }
    wins[m.setsWon[0] > m.setsWon[1] ? 0 : 1]++;
    m.dispose();
  }
  const mean = (kind: string, side: 0 | 1, key: 'q' | 'v') => { const s = sum[`${kind}${side}`]; return s ? s[key] / s.n : 0; };
  return { gain: (kind: string, key: 'q' | 'v') => mean(kind, 0, key) - mean(kind, 1, key), wins };
}

describe('선수 특성', () => {
  it('공격·서브 특성은 해당 플레이를 강하게 한다', () => {
    const r = measure(['cannon', 'ace']);
    expect(r.gain('spike', 'v')).toBeGreaterThan(0.8);
    expect(r.gain('jumpServe', 'v')).toBeGreaterThan(0.8);
  });
  it('수비·토스 특성은 정확도를 높인다', () => {
    const r = measure(['wall_receive', 'digger', 'maestro']);
    expect(r.gain('receive', 'q')).toBeGreaterThan(0.03);
    expect(r.gain('dig', 'q')).toBeGreaterThan(0.02);
    expect(r.gain('toss', 'q')).toBeGreaterThan(0.03);
  });
  it('블로킹 특성은 바로 떨어지는 블로킹을 늘린다', () => {
    expect(measure(['wall', 'reader']).gain('block', 'q')).toBeGreaterThan(0.02);
  });
  it('신체 특성은 점프, 이동 속도, 다이빙 거리에만 작용한다', () => {
    const p = { ...(buildAiTeam('M', 0.6, 1).starters[0] as MatchTeam['starters'][number]), traits: [] as TraitId[] };
    const q = { ...p, traits: ['spring', 'jet', 'diver'] as TraitId[] };
    expect(jumpHeight(q) - jumpHeight(p)).toBeCloseTo(0.04);
    expect(maxSpeed(q) / maxSpeed(p)).toBeCloseTo(1.05);
    expect(diveReach(q) / diveReach(p)).toBeCloseTo(1.185, 2);
  });
});
