import type { Anim } from '@cv/shared/sim';
import type { BoneName } from './rig';

/** 선수 동작 13종의 키프레임. 각도는 도(degree), 기준 자세는 팔을 내린 차렷, 정면은 +z. */
const mirror = (b: string, side: 1 | -1): BoneName => (b + (side === 1 ? 'L' : 'R')) as BoneName;
export type Euler = [number, number, number];
export type Pose = Partial<Record<BoneName, Euler>> & { move?: Euler };
interface Clip { loop: boolean; keys: [number, Pose][] }
/** 좌우 대칭 자세 */
const both = (p: { arm?: Euler; fore?: Euler; hand?: Euler; leg?: Euler; shin?: Euler; foot?: Euler }): Pose => {
  const out: Pose = {};
  for (const [k, v] of Object.entries(p) as [string, Euler][]) {
    out[mirror(k, 1)] = v;
    out[mirror(k, -1)] = [v[0], -v[1], -v[2]];
  }
  return out;
};
const crouch = (k: number): Pose => ({ ...both({ leg: [-48 * k, 0, 7 * k], shin: [82 * k, 0, 0], foot: [-34 * k, 0, 0] }), move: [0, -0.155 * k, -0.05 * k] });
const ready: Pose = { ...crouch(0.65), spine: [16, 0, 0], chest: [8, 0, 0], neck: [-10, 0, 0], head: [-10, 0, 0], ...both({ arm: [-32, 0, 12], fore: [-55, 0, 0] }) };
const platform: Pose = { spine: [14, 0, 0], chest: [8, 0, 0], neck: [-6, 0, 0], ...both({ arm: [-58, 0, -17], fore: [-4, 0, 0], hand: [10, 0, 0] }) };
const cocked: Pose = {
  spine: [-14, 18, 0], chest: [-10, 16, 0], head: [-14, -22, 0], armL: [-150, 0, 14], foreL: [-12, 0, 0], armR: [-168, 0, -42], foreR: [-95, 0, 0],
  legL: [12, 0, 4], shinL: [62, 0, 0], legR: [22, 0, -4], shinR: [78, 0, 0], footL: [28, 0, 0], footR: [28, 0, 0],
};
const follow: Pose = {
  spine: [22, -14, 0], chest: [16, -14, 0], head: [-14, 10, 0], armL: [-35, 0, 16], foreL: [-60, 0, 0], armR: [-72, 0, 14], foreR: [-14, 0, 0],
  legL: [-24, 0, 4], shinL: [30, 0, 0], legR: [-14, 0, -4], shinR: [34, 0, 0], footL: [20, 0, 0], footR: [20, 0, 0],
};
const strike: Pose = { ...follow, spine: [4, 2, 0], chest: [2, 0, 0], armR: [-182, 0, -10], foreR: [-6, 0, 0], armL: [-80, 0, 14], legL: [-4, 0, 4], legR: [2, 0, -4] };
const stride = (f: 1 | -1): Pose => ({
  spine: [12, 0, 0], chest: [6, 8 * f, 0], head: [-10, -4 * f, 0], move: [0, -0.03, 0],
  [mirror('leg', f)]: [-52, 0, 0], [mirror('shin', f)]: [44, 0, 0], [mirror('foot', f)]: [-6, 0, 0],
  [mirror('leg', -f as 1 | -1)]: [28, 0, 0], [mirror('shin', -f as 1 | -1)]: [34, 0, 0], [mirror('foot', -f as 1 | -1)]: [26, 0, 0],
  [mirror('arm', f)]: [38, 0, 8 * f], [mirror('fore', f)]: [-82, 0, 0],
  [mirror('arm', -f as 1 | -1)]: [-46, 0, -8 * f], [mirror('fore', -f as 1 | -1)]: [-88, 0, 0],
});
const passing = (f: 1 | -1): Pose => ({
  spine: [12, 0, 0], chest: [6, 0, 0], head: [-10, 0, 0], move: [0, 0.03, 0],
  [mirror('leg', f)]: [-4, 0, 0], [mirror('shin', f)]: [12, 0, 0], [mirror('leg', -f as 1 | -1)]: [-22, 0, 0], [mirror('shin', -f as 1 | -1)]: [92, 0, 0],
  ...both({ arm: [-4, 0, 8], fore: [-84, 0, 0] }),
});
const reachUp: Pose = { ...both({ arm: [-176, 0, -4], fore: [0, 0, 0], hand: [8, 0, 0], leg: [2, 0, 3], shin: [16, 0, 0], foot: [28, 0, 0] }), head: [-14, 0, 0] };
const flat: Pose = {
  hips: [78, 0, 0], move: [0, -0.8, 0.1], spine: [-14, 0, 0], chest: [-14, 0, 0], neck: [-22, 0, 0], head: [-22, 0, 0],
  ...both({ arm: [-160, 0, 8], fore: [-4, 0, 0], leg: [14, 0, 6], shin: [22, 0, 0], foot: [40, 0, 0] }),
};
export const CLIPS: Record<Anim, Clip> = {
  idle: { loop: true, keys: [[0, both({ arm: [4, 0, 7], fore: [-22, 0, 0] })], [1.1, { spine: [2, 0, 0], ...both({ arm: [3, 0, 8], fore: [-25, 0, 0] }), move: [0, -0.006, 0] }], [2.2, both({ arm: [4, 0, 7], fore: [-22, 0, 0] })]] },
  ready: { loop: true, keys: [[0, ready], [0.45, { ...ready, ...crouch(0.75), ...both({ arm: [-35, 0, 13], fore: [-60, 0, 0] }) }], [0.9, ready]] },
  run: { loop: true, keys: [[0, stride(1)], [0.15, passing(1)], [0.3, stride(-1)], [0.45, passing(-1)], [0.6, stride(1)]] },
  receive: { loop: false, keys: [[0, { ...platform, ...crouch(0.85) }], [0.1, { ...platform, ...crouch(0.6), ...both({ arm: [-72, 0, -17], fore: [-3, 0, 0], leg: [-29, 0, 4], shin: [49, 0, 0], foot: [-20, 0, 0] }) }], [0.45, { ...platform, ...crouch(0.6) }], [0.7, ready]] },
  toss: { loop: false, keys: [[0, { ...crouch(0.4), ...both({ arm: [-138, 0, 22], fore: [-52, 0, 0], hand: [-25, 0, 0] }), head: [-26, 0, 0] }], [0.12, { ...both({ arm: [-166, 0, 8], fore: [-10, 0, 0], hand: [18, 0, 0], foot: [12, 0, 0] }), move: [0, 0.03, 0], head: [-24, 0, 0] }], [0.4, both({ arm: [-160, 0, 8], fore: [-14, 0, 0], hand: [14, 0, 0] })], [0.7, ready]] },
  approach: { loop: false, keys: [[0, { ...crouch(0.7), spine: [18, 0, 0], ...both({ arm: [52, 0, 10], fore: [-10, 0, 0] }) }], [0.14, { ...both({ arm: [-120, 0, 10], fore: [-30, 0, 0], foot: [30, 0, 0] }), head: [-12, 0, 0] }], [0.32, cocked], [0.9, cocked]] },
  spike: { loop: false, keys: [[0, strike], [0.13, follow], [0.45, { ...follow, legL: [-10, 0, 4], legR: [-6, 0, -4] }], [0.75, ready]] },
  block: { loop: false, keys: [[0, { ...crouch(0.8), ...both({ arm: [-95, 0, 14], fore: [-85, 0, 0] }) }], [0.14, { ...reachUp, ...both({ arm: [-150, 0, 6], fore: [-28, 0, 0], foot: [30, 0, 0] }) }], [0.28, reachUp], [0.7, reachUp], [0.95, ready]] },
  dive: { loop: false, keys: [[0, { ...ready, spine: [40, 0, 0] }], [0.2, flat], [0.55, { ...flat, ...both({ arm: [-150, 0, 14], fore: [-10, 0, 0], leg: [10, 0, 8], shin: [16, 0, 0], foot: [40, 0, 0] }) }], [0.85, { ...crouch(1), spine: [30, 0, 0], ...both({ arm: [-40, 0, 14], fore: [-40, 0, 0] }) }]] },
  serveToss: { loop: false, keys: [[0, { armL: [-62, 0, 0], foreL: [-20, 0, 0], armR: [-30, 0, -8], foreR: [-40, 0, 0], ...crouch(0.2) }], [0.25, { armL: [-155, 0, 0], foreL: [0, 0, 0], armR: [-20, 0, -30], foreR: [-60, 0, 0], head: [-22, 0, 0], legR: [16, 0, 0], legL: [-14, 0, 0], shinR: [8, 0, 0] }], [0.7, { ...cocked, legL: [-14, 0, 2], shinL: [6, 0, 0], legR: [16, 0, -2], shinR: [10, 0, 0], footL: [0, 0, 0], footR: [6, 0, 0] }], [1.3, { ...cocked, legL: [-14, 0, 2], shinL: [6, 0, 0], legR: [16, 0, -2], shinR: [10, 0, 0], footL: [0, 0, 0], footR: [6, 0, 0] }]] },
  serve: { loop: false, keys: [[0, strike], [0.15, follow], [0.7, ready]] },
  cheer: { loop: true, keys: [[0, { ...crouch(0.3), ...both({ arm: [-120, 0, -16], fore: [-80, 0, 0] }) }], [0.25, { move: [0, 0.12, 0], ...both({ arm: [-172, 0, -24], fore: [-10, 0, 0], foot: [30, 0, 0] }), head: [-16, 0, 0] }], [0.5, { ...crouch(0.3), ...both({ arm: [-120, 0, -16], fore: [-80, 0, 0] }) }]] },
  sad: { loop: true, keys: [[0, { spine: [10, 0, 0], chest: [8, 0, 0], neck: [16, 0, 0], head: [16, 0, 0], ...both({ arm: [18, 0, 38], fore: [-78, 0, 40] }) }], [1, { spine: [12, 0, 0], chest: [9, 0, 0], neck: [18, 0, 0], head: [18, 6, 0], ...both({ arm: [18, 0, 38], fore: [-78, 0, 40] }) }], [2, { spine: [10, 0, 0], chest: [8, 0, 0], neck: [16, 0, 0], head: [16, 0, 0], ...both({ arm: [18, 0, 38], fore: [-78, 0, 40] }) }]] },
};
