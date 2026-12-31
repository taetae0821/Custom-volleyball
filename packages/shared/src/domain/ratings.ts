import type { Grade, MatchPlayer, PlayerCardDoc, Position, StatKey, Stats } from './types';
import { STAT_KEYS } from './types';

/** 포지션별 종합 능력치 가중치. 각 행의 합은 1 */
const WEIGHTS: Record<Position, Record<StatKey, number>> = {
  S: { attack: 0.03, serve: 0.1, receive: 0.04, toss: 0.42, block: 0.08, defense: 0.1, jump: 0.05, speed: 0.09, reaction: 0.09 },
  OH: { attack: 0.27, serve: 0.12, receive: 0.2, toss: 0.02, block: 0.07, defense: 0.12, jump: 0.1, speed: 0.05, reaction: 0.05 },
  OP: { attack: 0.37, serve: 0.17, receive: 0.03, toss: 0.02, block: 0.13, defense: 0.05, jump: 0.14, speed: 0.04, reaction: 0.05 },
  MB: { attack: 0.22, serve: 0.07, receive: 0.02, toss: 0.02, block: 0.38, defense: 0.03, jump: 0.13, speed: 0.05, reaction: 0.08 },
  L: { attack: 0, serve: 0, receive: 0.36, toss: 0.05, block: 0, defense: 0.33, jump: 0.01, speed: 0.11, reaction: 0.14 },
};

export function overallFor(position: Position, stats: Stats): number {
  const w = WEIGHTS[position];
  return Math.round(STAT_KEYS.reduce((sum, k) => sum + stats[k] * w[k], 0));
}

export function gradeFor(overall: number): Grade {
  if (overall >= 90) return 'LEGEND';
  if (overall >= 83) return 'ELITE';
  if (overall >= 75) return 'GOLD';
  if (overall >= 67) return 'SILVER';
  return 'BRONZE';
}

export function priceFor(overall: number): number {
  return Math.round((400 * Math.pow(1.115, overall - 60)) / 50) * 50;
}

export const MAX_LEVEL = 10;
/** level → 다음 레벨까지 필요한 누적 XP */
export function xpForLevel(level: number): number {
  return 60 * (level - 1) * level;
}
export function levelForXp(xp: number): number {
  let level = 1;
  while (level < MAX_LEVEL && xp >= xpForLevel(level + 1)) level++;
  return level;
}

/** 레벨당 모든 능력치 +0.6 (최대 99) */
export function grownStats(stats: Stats, level: number): Stats {
  const bonus = Math.round((Math.min(MAX_LEVEL, Math.max(1, level)) - 1) * 0.6);
  const out = { ...stats };
  for (const k of STAT_KEYS) out[k] = Math.min(99, stats[k] + bonus);
  return out;
}

export function toMatchPlayer(card: PlayerCardDoc, level: number): MatchPlayer {
  return {
    id: card.id,
    name: card.name,
    number: card.jerseyNumber,
    position: card.position,
    heightCm: card.heightCm,
    nationality: card.nationality,
    stats: grownStats(card.stats, level),
    traits: [...card.traits],
  };
}
