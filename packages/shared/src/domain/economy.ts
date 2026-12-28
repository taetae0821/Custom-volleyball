import type { Gender, Grade, PlayerCardDoc } from './types';
import { GRADES } from './types';
import { RECOMMENDED_ROTATION } from './lineup';
import { Rng } from './rng';

export const STARTING_COINS = 12000;
export const DAILY_COINS = 1500;
export const DUPLICATE_REFUND_RATE = 0.4;

export const MATCH_REWARD = {
  pvp: { win: 1200, loss: 500, xp: 60 },
  ai: { win: 500, loss: 200, xp: 30 },
} as const;
/** 몰수로 이긴 쪽은 전액, 나간 쪽은 0 */

export type PackId = 'basic' | 'premium';
export interface ScoutPack {
  id: PackId;
  name: string;
  description: string;
  price: number;
  /** 확률 합은 1. 화면에도 그대로 공개한다. */
  odds: Record<Grade, number>;
}
export const SCOUT_PACKS: Record<PackId, ScoutPack> = {
  basic: {
    id: 'basic', name: '일반 스카우트', description: '모든 등급에서 1명을 영입합니다.', price: 1000,
    odds: { BRONZE: 0.45, SILVER: 0.35, GOLD: 0.155, ELITE: 0.04, LEGEND: 0.005 },
  },
  premium: {
    id: 'premium', name: '프리미엄 스카우트', description: '골드 이상 1명을 확정 영입합니다.', price: 4000,
    odds: { BRONZE: 0, SILVER: 0, GOLD: 0.75, ELITE: 0.21, LEGEND: 0.04 },
  },
};

/** roll 은 [0,1). 서버가 암호학적 난수로 넘긴다. */
export function rollGrade(pack: ScoutPack, roll: number): Grade {
  let acc = 0;
  for (const g of GRADES) {
    acc += pack.odds[g];
    if (roll < acc) return g;
  }
  return 'GOLD';
}

/** 신규 유저 기본 지급 카드: 선발 6 + 리베로 1 + 교체 2. 낮은 등급에서만 고른다. */
export function starterCards(catalog: readonly PlayerCardDoc[], gender: Gender, seed: number): PlayerCardDoc[] {
  const rng = new Rng(seed);
  const pool = catalog.filter((c) => c.gender === gender && (c.grade === 'BRONZE' || c.grade === 'SILVER'));
  const picked: PlayerCardDoc[] = [];
  for (const pos of [...RECOMMENDED_ROTATION, 'L', 'OH', 'MB'] as const) {
    const options = pool.filter((c) => c.position === pos && !picked.some((p) => p.playerId === c.playerId));
    picked.push(rng.pick(options));
  }
  return picked;
}

/** 한국 시간 기준 날짜 문자열 */
export function kstDate(now: number): string {
  return new Date(now + 9 * 3600_000).toISOString().slice(0, 10);
}
