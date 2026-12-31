import { describe, expect, it } from 'vitest';
import {
  autoLineup, buildAiTeam, getCatalog, GRADES, grownStats, kstDate, levelForXp, rollGrade, sanitizeRoomSettings, SCOUT_PACKS, starterCards,
  STAT_KEYS, TRAIT_IDS, TRAITS, validateLineup, xpForLevel, type LineupInput,
} from '../src';

const { cards, players, teams } = getCatalog();
const byId = new Map(cards.map((c) => [c.id, c]));
const look = (id: string) => byId.get(id);

describe('카탈로그', () => {
  it('남녀 모두 전 포지션·전 시즌을 포함하고 ID가 유일하다', () => {
    expect(new Set(cards.map((c) => c.id)).size).toBe(cards.length);
    for (const g of ['M', 'F'] as const) for (const p of ['S', 'OH', 'OP', 'MB', 'L'] as const) {
      expect(cards.filter((c) => c.gender === g && c.position === p).length).toBeGreaterThan(10);
    }
  });
  it('V-리그 등록 선수로 이루어지고 사진은 쓰지 않는다', () => {
    expect(players.every((p) => !p.fictional && p.photoUrl === null && p.heightCm > 150)).toBe(true);
    expect(cards.find((c) => c.name === '한선수' && c.season === '26-27')).toMatchObject({ teamName: '대한항공', position: 'S', gender: 'M' });
    const clubs = new Set(teams.map((x) => x.id));
    expect(cards.every((c) => clubs.has(c.teamId) && c.teamName !== '')).toBe(true);
  });
  it('모든 등급이 남녀 모두에 있고 낮은 등급이 더 많다', () => {
    for (const g of ['M', 'F'] as const) {
      const n = GRADES.map((x) => cards.filter((c) => c.gender === g && c.grade === x).length);
      expect(Math.min(...n)).toBeGreaterThan(3);
      expect((n[0] as number) + (n[1] as number)).toBeGreaterThan(2 * ((n[3] as number) + (n[4] as number)));
    }
  });
  it('특성은 1~3개이고 등급이 높을수록 많으며 리베로에게 공격 특성이 없다', () => {
    for (const c of cards) {
      expect(c.traits.every((x) => TRAIT_IDS.includes(x)) && new Set(c.traits).size === c.traits.length).toBe(true);
      expect(c.traits.length).toBe(c.grade === 'LEGEND' ? 3 : c.grade === 'ELITE' || c.grade === 'GOLD' ? 2 : 1);
      if (c.position === 'L') expect(c.traits.some((x) => ['attack', 'serve', 'block'].includes(TRAITS[x].group))).toBe(false);
    }
  });
  it('능력치가 0~99 범위다', () => {
    for (const c of cards) for (const k of STAT_KEYS) { expect(c.stats[k]).toBeGreaterThan(0); expect(c.stats[k]).toBeLessThan(100); }
  });
});

describe('라인업 검증', () => {
  const base = (): LineupInput => autoLineup(cards, 'M', '테스트');
  const check = (l: LineupInput, owned?: Set<string>) => validateLineup(l, look, owned);
  const spare = (pos: string, l: LineupInput, gender = 'M') => {
    const used = new Set([...l.starters, l.libero, ...l.bench].map((id) => byId.get(id ?? '')?.playerId));
    const c = cards.find((x) => x.gender === gender && x.position === pos && !used.has(x.playerId));
    if (!c) throw new Error('no spare');
    return c.id;
  };

  it('자동 편성과 기본 지급 카드는 항상 유효하다', () => {
    expect(check(base())).toMatchObject({ ok: true, warnings: [] });
    for (let seed = 0; seed < 50; seed++) for (const g of ['M', 'F'] as const) {
      const s = starterCards(cards, g, seed);
      expect(validateLineup(autoLineup(s, g, 'x'), look, new Set(s.map((c) => c.id))).ok).toBe(true);
    }
  });
  it('선발 5명은 거부', () => { const l = base(); l.starters[2] = ''; expect(check(l).ok).toBe(false); });
  it('중복 카드는 거부', () => { const l = base(); l.bench[0] = l.starters[0] as string; expect(check(l).ok).toBe(false); });
  it('같은 선수의 다른 시즌 카드는 거부', () => {
    const l = base();
    const c = byId.get(l.starters[0] as string);
    const twin = cards.find((x) => x.playerId === c?.playerId && x.id !== c?.id);
    l.bench = [twin?.id as string];
    expect(check(l).errors.join()).toContain('다른 시즌');
  });
  it('리베로를 선발/교체에 넣거나 리베로 자리에 다른 포지션을 넣으면 거부', () => {
    const a = base(); a.starters[1] = spare('L', a); expect(check(a).ok).toBe(false);
    const b = base(); b.bench = [spare('L', b)]; expect(check(b).ok).toBe(false);
    const c = base(); c.libero = spare('OH', c); expect(check(c).ok).toBe(false);
  });
  it('세터가 없으면 거부', () => { const l = base(); l.starters[0] = spare('OH', l); expect(check(l).errors.join()).toContain('세터'); });
  it('다른 성별, 미보유, 존재하지 않는 카드는 거부', () => {
    const l = base(); l.bench = [spare('OH', l, 'F')]; expect(check(l).ok).toBe(false);
    expect(check(base(), new Set()).ok).toBe(false);
    const m = base(); m.bench = ['nope']; expect(check(m).ok).toBe(false);
  });
});

describe('경제/성장', () => {
  it('스카우트 확률의 합은 1이고 경계값이 올바르다', () => {
    for (const p of Object.values(SCOUT_PACKS)) expect(Object.values(p.odds).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
    expect(rollGrade(SCOUT_PACKS.basic, 0)).toBe('BRONZE');
    expect(rollGrade(SCOUT_PACKS.basic, 0.9999)).toBe('LEGEND');
    expect(rollGrade(SCOUT_PACKS.premium, 0)).toBe('GOLD');
  });
  it('XP에 따라 레벨이 오르고 최대 레벨에서 멈춘다', () => {
    expect(levelForXp(0)).toBe(1);
    expect(levelForXp(xpForLevel(2) - 1)).toBe(1);
    expect(levelForXp(xpForLevel(2))).toBe(2);
    expect(levelForXp(1e9)).toBe(10);
    const s = (cards[0] as (typeof cards)[number]).stats;
    expect(grownStats(s, 10).attack).toBe(Math.min(99, s.attack + 5));
    expect(grownStats(s, 1)).toEqual(s);
  });
  it('일일 보상 날짜는 한국 시간 기준', () => {
    expect(kstDate(Date.UTC(2026, 0, 1, 14, 59))).toBe('2026-01-01');
    expect(kstDate(Date.UTC(2026, 0, 1, 15, 0))).toBe('2026-01-02');
  });
  it('AI 팀은 난이도에 따라 강해지고 등번호가 겹치지 않는다', () => {
    const avg = (lv: number) => { const t = buildAiTeam('F', lv, 1); return t.starters.reduce((s, p) => s + p.stats.reaction + p.stats.jump, 0); };
    expect(avg(1)).toBeGreaterThan(avg(0));
    const t = buildAiTeam('M', 0.5, 3);
    const nums = [...t.starters, ...(t.libero ? [t.libero] : []), ...t.bench].map((p) => p.number);
    expect(new Set(nums).size).toBe(nums.length);
  });
  it('방 설정 정규화는 잘못된 값을 거부한다', () => {
    expect(sanitizeRoomSettings({ name: 'a', gender: 'X', mode: 'pvp', format: 'quick' })).toBeNull();
    expect(sanitizeRoomSettings({ name: '  ', gender: 'M', mode: 'pvp', format: 'quick' })).toBeNull();
    expect(sanitizeRoomSettings({ name: 'a'.repeat(99), gender: 'M', mode: 'pvp', format: 'quick', aiLevel: 99 })).toMatchObject({ aiLevel: 1, isPrivate: false });
  });
});
