import type { MatchPlayer } from './types';

/**
 * 선수 특성. 능력치와 별개로 특정 상황에서만 작게 작용한다.
 * effect 는 화면에 그대로 보여 주는 설명이라 sim 의 실제 수치와 반드시 일치해야 한다. (sim 은 TRAIT 값을 그대로 읽는다)
 */
export const TRAITS = {
  cannon: { label: '강스파이커', group: 'attack', effect: '스파이크가 8% 빨라집니다.' },
  line: { label: '코너 장인', group: 'attack', effect: '스파이크가 조준점에서 빗나가는 폭이 30% 줄어듭니다.' },
  tipper: { label: '연타의 달인', group: 'attack', effect: '연타가 60% 정확해지고 더 낮고 빠르게 떨어집니다.' },
  backrow: { label: '파이프 공격', group: 'attack', effect: '후위 공격의 정확도와 속도가 오르고 세터가 더 자주 찾습니다.' },
  quick: { label: '속공 마스터', group: 'attack', effect: '전위 공격이 상대 블로킹에 걸릴 확률이 10%p 낮아집니다.' },
  clutch: { label: '클러치', group: 'attack', effect: '세트 막판 5점 안에서 공격과 서브의 정확도가 오릅니다.' },
  ace: { label: '서브 에이스', group: 'serve', effect: '점프 서브가 최대 7% 빨라지고 낙차와 정확도가 커집니다.' },
  floater: { label: '플로터 장인', group: 'serve', effect: '플로터 서브가 40% 더 크게 흔들립니다.' },
  wall_receive: { label: '철벽 리시브', group: 'defense', effect: '서브 리시브의 정확도가 오릅니다.' },
  digger: { label: '디그 본능', group: 'defense', effect: '상대 공격을 받아 올리는 정확도가 오릅니다.' },
  diver: { label: '몸을 던지는 수비', group: 'defense', effect: '다이빙으로 닿는 거리가 18% 늘고 더 안정적으로 올립니다.' },
  wall: { label: '통곡의 벽', group: 'block', effect: '블로킹이 상대 코트에 바로 떨어질 확률이 10%p 오릅니다.' },
  reader: { label: '리딩 블로커', group: 'block', effect: '상대 공격을 블로킹에 맞힐 확률이 8%p 오릅니다.' },
  maestro: { label: '컴퓨터 세터', group: 'set', effect: '토스의 정확도가 오릅니다.' },
  spring: { label: '고무공 점프', group: 'body', effect: '점프가 4cm 높아집니다.' },
  jet: { label: '빠른 발', group: 'body', effect: '이동 속도가 5% 빨라집니다.' },
} as const satisfies Record<string, { label: string; group: string; effect: string }>;

export type TraitId = keyof typeof TRAITS;
export const TRAIT_IDS = Object.keys(TRAITS) as TraitId[];

export const hasTrait = (p: Pick<MatchPlayer, 'traits'>, t: TraitId): boolean => p.traits.includes(t);
