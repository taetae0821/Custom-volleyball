import type { Gender, LineupInput, PlayerCardDoc, Position } from './types';

export const MAX_ROSTER = 14;
export const MAX_BENCH = 7;

export interface LineupCheck {
  ok: boolean;
  /** 저장을 막는 규칙 위반 */
  errors: string[];
  /** 저장은 가능하지만 전술적으로 불리한 배치 */
  warnings: string[];
}

type CardLookup = (cardId: string) => Pick<PlayerCardDoc, 'position' | 'gender' | 'name' | 'playerId'> | undefined;

/**
 * 라인업 검증. 클라이언트(즉시 안내), Cloud Functions(저장), 게임 서버(경기 시작)가 같은 함수를 쓴다.
 */
export function validateLineup(input: LineupInput, lookup: CardLookup, owned?: ReadonlySet<string>): LineupCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  const starters = input.starters.filter(Boolean);

  if (input.starters.length !== 6 || starters.length !== 6) {
    errors.push(`선발은 정확히 6명이어야 합니다. (현재 ${starters.length}명)`);
  }
  if (input.bench.length > MAX_BENCH) errors.push(`교체 선수는 최대 ${MAX_BENCH}명입니다.`);

  const all = [...starters, ...(input.libero ? [input.libero] : []), ...input.bench];
  if (all.length > MAX_ROSTER) errors.push(`등록 선수는 최대 ${MAX_ROSTER}명입니다.`);
  if (new Set(all).size !== all.length) errors.push('같은 카드를 두 자리에 배치할 수 없습니다.');

  const seenPlayers = new Set<string>();
  for (const id of new Set(all)) {
    const card = lookup(id);
    if (!card) {
      errors.push('존재하지 않는 선수 카드가 포함되어 있습니다.');
      continue;
    }
    if (owned && !owned.has(id)) errors.push(`${card.name} 선수를 보유하고 있지 않습니다.`);
    if (card.gender !== input.gender) errors.push(`${card.name} 선수는 다른 부(남자부/여자부) 소속입니다.`);
    if (seenPlayers.has(card.playerId)) errors.push(`${card.name} 선수의 다른 시즌 카드가 이미 등록되어 있습니다.`);
    seenPlayers.add(card.playerId);
  }

  const starterPositions = starters.map((id) => lookup(id)?.position);
  if (starterPositions.includes('L')) errors.push('리베로는 선발 6인 로테이션에 넣을 수 없습니다. 리베로 자리에 배치하세요.');
  if (input.libero && lookup(input.libero) && lookup(input.libero)?.position !== 'L') {
    errors.push('리베로 자리에는 리베로 포지션 선수만 배치할 수 있습니다.');
  }
  if (input.bench.some((id) => lookup(id)?.position === 'L')) errors.push('리베로는 교체 선수로 등록할 수 없습니다.');
  if (starters.length === 6 && !starterPositions.includes('S')) errors.push('선발에 세터가 최소 1명 필요합니다.');

  if (errors.length === 0) {
    const count = (p: Position) => starterPositions.filter((x) => x === p).length;
    if (count('S') === 1 && count('MB') === 2 && count('OH') === 2 && count('OP') === 1) {
      for (const [p, label] of [['MB', '미들 블로커'], ['OH', '아웃사이드 히터']] as const) {
        const i = starterPositions.indexOf(p);
        if (starterPositions[(i + 3) % 6] !== p) warnings.push(`${label} 두 명은 서로 대각에 두는 것이 유리합니다.`);
      }
      if (starterPositions[(starterPositions.indexOf('S') + 3) % 6] !== 'OP') {
        warnings.push('세터와 아포짓은 서로 대각에 두는 것이 유리합니다.');
      }
    } else {
      warnings.push('권장 구성은 세터 1, 아포짓 1, 아웃사이드 히터 2, 미들 블로커 2입니다.');
    }
    if (!input.libero) warnings.push('리베로가 없으면 후위 수비가 약해집니다.');
  }
  return { ok: errors.length === 0, errors: [...new Set(errors)], warnings };
}

/** 로테이션 1~6번 자리에 대응하는 권장 포지션 (5-1 시스템) */
export const RECOMMENDED_ROTATION: readonly Position[] = ['S', 'OH', 'MB', 'OP', 'OH', 'MB'];

/** 보유 카드에서 종합 능력치가 높은 순으로 자동 편성한다. */
export function autoLineup(cards: readonly PlayerCardDoc[], gender: Gender, name: string): LineupInput {
  const pool = cards.filter((c) => c.gender === gender).sort((a, b) => b.overall - a.overall);
  const usedPlayers = new Set<string>();
  const take = (p: Position): string => {
    const c = pool.find((x) => x.position === p && !usedPlayers.has(x.playerId));
    if (!c) return '';
    usedPlayers.add(c.playerId);
    return c.id;
  };
  const starters = RECOMMENDED_ROTATION.map(take);
  const libero = take('L') || null;
  const bench: string[] = [];
  for (const c of pool) {
    if (bench.length >= MAX_BENCH) break;
    if (c.position === 'L' || usedPlayers.has(c.playerId)) continue;
    usedPlayers.add(c.playerId);
    bench.push(c.id);
  }
  return { gender, name, starters, libero, bench };
}

export function lineupOverall(input: LineupInput, overallOf: (cardId: string) => number | undefined): number {
  const ids = [...input.starters, ...(input.libero ? [input.libero] : [])].filter(Boolean);
  if (ids.length === 0) return 0;
  return Math.round(ids.reduce((s, id) => s + (overallOf(id) ?? 0), 0) / ids.length);
}
