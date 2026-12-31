import { Rng, type Gender, type MatchPlayer } from '@cv/shared';

/** 선수 한 명의 외모. 실제 얼굴과 무관하게 선수 ID 로 정해지며 같은 선수는 언제나 같은 모습이다. */
export interface Look {
  /** 얼굴/체형 축 값 (scripts/model/shapes.ts 의 이름) */
  shape: Record<string, number>;
  skin: string; tone: [number, number, number]; gloss: number;
  hair: string; hairMap: string; hairColor: string; brow: number; iris: string;
  shoe: [string, string]; pads: string; socks: string; sleeve: boolean;
  /** 묶은 머리에 더하는 앞머리 */
  bangs: string | null;
}
const hash = (s: string): number => { let h = 7; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; h ^= h >>> 15; return Math.imul(h, 2246822519) >>> 0; };

/** 축마다 흩어지는 정도. 클수록 선수끼리 차이가 크다 */
const SPREAD: Record<string, number> = {
  headWidth: 0.4, headLong: 0.35, headFat: 0.38, square: 0.45, round: 0.4, taper: 0.4, foreheadHigh: 0.45, temple: 0.4, foreheadOut: 0.3,
  browHigh: 0.45, browAngle: 0.5, browOut: 0.35, eyeSize: 0.4, eyeApart: 0.4, eyeHigh: 0.3, eyeOpen: 0.45, eyeInner: 0.4, eyeTilt: 0.5, eyeFold: 0.5, epicanthus: 0.45, eyeBag: 0.35, eyeDeep: 0.35,
  noseWide: 0.45, noseLong: 0.45, noseBig: 0.4, bridgeWide: 0.45, noseMid: 0.45, alaWide: 0.45, noseHump: 0.45, noseCurve: 0.45, noseTip: 0.45, tipWide: 0.45, noseBridge: 0.4, noseHigh: 0.3,
  mouthWide: 0.45, mouthHigh: 0.35, mouthCorner: 0.4, upperLip: 0.45, upperTall: 0.35, lowerLip: 0.45, lowerTall: 0.35, cupid: 0.45, philtrum: 0.4,
  chinWide: 0.45, chinLong: 0.45, chinOut: 0.4, jawBone: 0.45, chinCleft: 0.35, jawForward: 0.25, cheekBone: 0.5, cheekFull: 0.45, cheekInner: 0.4, cheekHigh: 0.4, earSize: 0.45, earWing: 0.45, neckWide: 0.3,
};
/** 국적별로 나올 수 있는 얼굴 바탕. 개인의 실제 모습을 나타내지 않는다 */
const WEST = ['white', 'white', 'black', 'mixed'];
const ORIGIN: Record<string, string[]> = {
  한국: ['asian'], 중국: ['asian'], 일본: ['asian'], 태국: ['southeast'], 인도네시아: ['southeast'], 이란: ['olive'], 파키스탄: ['olive'], 카메룬: ['black'],
  우크라이나: ['white'], 세르비아: ['white'], 스페인: ['white'], 네덜란드: ['white'], 미국: WEST, 캐나다: WEST, 쿠바: ['black', 'mixed'], 브라질: WEST,
};
const HAIR: Record<Gender, [string, number][]> = {
  M: [['short01', 4], ['short02', 2], ['short04', 3], ['crop', 4], ['fringe', 3], ['swept', 3], ['buzz', 2]],
  F: [['ponytail01', 6], ['updo', 4], ['braid01', 2], ['long01', 5]],
};
const DARK: [string, number][] = [['#2a2523', 5], ['#332a26', 4], ['#45342b', 3], ['#5e4433', 1.4], ['#7a583d', 0.5]];
const FAIR: [string, number][] = [['#4a382d', 3], ['#6d5039', 3], ['#a07c52', 2], ['#c9a672', 1.2]];
/** 피부 텍스처에 곱하는 값(선형 RGB)과 선수마다 달라지는 밝기 범위 */
const TONES: Record<string, [number, number, number, number, number]> = {
  asian: [1.1, 1.14, 1.18, 0.8, 1.05], southeast: [0.95, 0.95, 0.95, 0.72, 0.9], olive: [0.92, 0.95, 0.95, 0.75, 0.95], white: [1.08, 1.12, 1.16, 0.9, 1.05], mixed: [0.78, 0.74, 0.7, 0.65, 0.95], black: [1.15, 1.2, 1.25, 0.8, 1.25],
};
const SHOES: [string, string][] = [['#e9ebf0', '#1b2a5c'], ['#e9ebf0', '#c4242c'], ['#1c1f28', '#e9ebf0'], ['#e9ebf0', '#20242e'], ['#2b57c4', '#f2f4f8'], ['#d7ff3e', '#14161c'], ['#e64a2e', '#f4f4f4'], ['#dfe3ea', '#19a596'], ['#f3f3f5', '#e87aa8']];
const BROWS: Record<Gender, number[]> = { M: [0, 3, 8, 11, 0, 11, 4], F: [5, 6, 9, 10, 11, 0] };

/** 여자 선수 얼굴의 기준 골격 */
const SOFT: Record<string, number> = { chinWide: -0.35, jawBone: -0.4, square: -0.35, eyeSize: 0.35, eyeOpen: 0.25, noseWide: -0.25, alaWide: -0.25, noseBig: -0.2, upperLip: 0.25, lowerLip: 0.3, browOut: -0.35, browHigh: 0.15, chinOut: -0.2, headFat: 0.15, neckWide: -0.35, foreheadHigh: -0.35, headLong: -0.15 };
function weighted<T>(r: Rng, list: readonly (readonly [T, number])[]): T {
  let x = r.next() * list.reduce((s, [, w]) => s + w, 0);
  for (const [v, w] of list) if ((x -= w) <= 0) return v;
  return (list[0] as readonly [T, number])[0];
}
export function lookOf(who: Pick<MatchPlayer, 'id' | 'nationality' | 'position'>, gender: Gender): Look {
  // 카드 ID 에서 시즌을 떼어 같은 선수는 어느 시즌 카드든 같은 모습이 되게 한다
  const r = new Rng(hash(who.id.replace(/-\d\d-\d\d$/, '')));
  const origin = r.pick(ORIGIN[who.nationality ?? '한국'] ?? WEST);
  const shape: Record<string, number> = {};
  for (const [k, sd] of Object.entries(SPREAD)) shape[k] = Math.max(-0.6, Math.min(0.6, r.gauss() * sd * (gender === 'F' ? 0.5 : 0.62)));
  // 무표정이 화난 얼굴로 보이지 않게 입꼬리와 눈썹의 가운데 값을 옮긴다
  shape.mouthCorner = (shape.mouthCorner as number) + 0.22; shape.browAngle = (shape.browAngle as number) * 0.6;
  if (gender === 'F') for (const [k, v] of Object.entries(SOFT)) shape[k] = (shape[k] as number) + v;
  shape.diamond = Math.max(0, r.gauss() * 0.2); shape.age = Math.max(-0.2, 0.05 + r.gauss() * (gender === 'F' ? 0.08 : 0.16));
  shape.muscle = r.gauss() * 0.3 + (who.position === 'MB' || who.position === 'OP' ? 0.12 : 0); shape.weight = Math.max(-0.22, Math.min(0.3, r.gauss() * 0.13 + (who.position === 'L' ? -0.03 : 0.03)));
  shape.caucasian = origin === 'white' ? r.range(0.8, 1.1) : origin === 'olive' ? r.range(0.7, 0.95) : origin === 'mixed' ? r.range(0.3, 0.6) : r.range(-0.2, 0.22);
  shape.african = origin === 'black' ? r.range(0.75, 1) : origin === 'mixed' ? r.range(0.25, 0.5) : origin === 'southeast' ? 0.12 : 0;
  const skin = origin === 'black' ? 'black1' : origin === 'white' || origin === 'olive' ? r.pick(['white1', 'white2']) : r.pick(['asian1', 'asian1', 'asian2']);
  let hair = weighted(r, HAIR[gender]); if (gender === 'M' && origin === 'black') hair = r.pick(['buzz', 'afro01', 'buzz']);
  const hairColor = origin === 'black' ? '#26211f' : weighted(r, origin === 'white' ? FAIR : DARK);
  const [tr, tg, tb, lo, hi] = TONES[origin] as [number, number, number, number, number]; const lum = r.range(lo, hi) * (gender === 'F' ? 0.92 : 1);
  const tied = hair === 'ponytail01' || hair === 'updo' || hair === 'long01';
  return {
    shape, skin: `skin_${gender === 'M' ? 'm' : 'f'}_${skin}`, tone: [tr * lum, tg * lum, tb * lum], gloss: r.range(0.46, 0.6),
    hair, hairMap: hair === 'updo' ? 'hair_ponytail01.webp' : /\d$/.test(hair) ? `hair_${hair}.webp` : 'hair.png', hairColor,
    brow: r.pick(BROWS[gender]), iris: origin === 'white' ? r.pick(['#ffffff', '#c8b8a0', '#9fb6c8']) : '#ffffff',
    shoe: r.pick(SHOES), pads: r.pick(['#0f1116', '#0f1116', '#e8eaef', '#16254f']), socks: r.pick(['#eceef2', '#eceef2', '#eceef2', '#14171f']), sleeve: r.next() < 0.28,
    bangs: tied ? weighted(r, [['thin', 3], ['curtain', 3], ['wisps', 3], [null, 1]] as [string | null, number][]) : null,
  };
}
