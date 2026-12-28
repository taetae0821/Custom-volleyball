import type { Gender, LineupInput, MatchTeam, PlayerCardDoc } from './types';
import { autoLineup } from './lineup';
import { getCatalog } from './catalog';
import { toMatchPlayer } from './ratings';
import { Rng } from './rng';

/** 라인업 + 카드 + 성장 레벨 → 경기용 팀. 라인업은 이미 검증된 상태여야 한다. */
export function buildMatchTeam(
  lineup: LineupInput, card: (id: string) => PlayerCardDoc | undefined, levelOf: (id: string) => number,
  colors: { color: string; accent: string },
): MatchTeam {
  const get = (id: string) => {
    const c = card(id);
    if (!c) throw new Error(`카드를 찾을 수 없습니다: ${id}`);
    return toMatchPlayer(c, levelOf(id));
  };
  const team: MatchTeam = {
    name: lineup.name, ...colors,
    starters: lineup.starters.map(get), libero: lineup.libero ? get(lineup.libero) : null, bench: lineup.bench.map(get),
  };
  // 서로 다른 구단의 카드가 섞이면 등번호가 겹치므로 경기용 번호를 다시 부여한다
  const used = new Set<number>();
  for (const p of [...team.starters, ...(team.libero ? [team.libero] : []), ...team.bench]) {
    while (used.has(p.number)) p.number = (p.number % 20) + 1;
    used.add(p.number);
  }
  return team;
}

export const HOME_COLORS = { color: '#1f6feb', accent: '#ffffff' };
export const AWAY_COLORS = { color: '#e4572e', accent: '#111827' };

/** AI 상대 팀. level 이 높을수록 높은 능력치의 카드로 구성한다. */
export function buildAiTeam(gender: Gender, level: number, seed: number): MatchTeam {
  const rng = new Rng(seed);
  const { cards } = getCatalog();
  const center = 68 + level * 18;
  const pool = cards
    .filter((c) => c.gender === gender)
    .map((c) => ({ c, d: Math.abs(c.overall - center) + rng.next() * 6 }))
    .sort((a, b) => a.d - b.d)
    .map((x) => x.c);
  // 포지션별로 목표 능력치에 가까운 카드만 남긴 뒤 자동 편성
  const quota = { S: 1, OH: 3, OP: 1, MB: 3, L: 1 };
  const picked: PlayerCardDoc[] = [];
  for (const c of pool) {
    if (quota[c.position] > 0 && !picked.some((p) => p.playerId === c.playerId)) { picked.push(c); quota[c.position]--; }
  }
  const byId = new Map(picked.map((c) => [c.id, c]));
  const lineup = autoLineup(picked, gender, level > 0.75 ? '올스타 AI' : level > 0.4 ? '챌린저 AI' : '루키 AI');
  return buildMatchTeam(lineup, (id) => byId.get(id), () => 1, AWAY_COLORS);
}
