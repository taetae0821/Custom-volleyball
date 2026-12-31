import * as THREE from 'three';
import { ANIMS } from '@cv/shared/sim';
import { CLIPS, type Euler, type Pose } from './clips';

/** [부모, MakeHuman 관절 이름] */
export const BONES = {
  hips: [null, 'spine05'], spine: ['hips', 'spine04'], chest: ['spine', 'spine02'], neck: ['chest', 'neck01'], head: ['neck', 'head'],
  clavL: ['chest', 'clavicle.L'], armL: ['clavL', 'upperarm01.L'], foreL: ['armL', 'lowerarm01.L'], handL: ['foreL', 'wrist.L'],
  clavR: ['chest', 'clavicle.R'], armR: ['clavR', 'upperarm01.R'], foreR: ['armR', 'lowerarm01.R'], handR: ['foreR', 'wrist.R'],
  legL: ['hips', 'upperleg01.L'], shinL: ['legL', 'lowerleg01.L'], footL: ['shinL', 'foot.L'],
  legR: ['hips', 'upperleg01.R'], shinR: ['legR', 'lowerleg01.R'], footR: ['shinR', 'foot.R'],
  /** 묶은 머리. 동작 데이터가 아니라 클라이언트가 관성으로 흔든다 */
  tail: ['head', 'head'],
} as const satisfies Record<string, readonly [string | null, string]>;
export type BoneName = keyof typeof BONES;
export const NAMES = Object.keys(BONES) as BoneName[];

/** MakeHuman 의 세밀한 뼈(163개)를 게임용 뼈로 합친다 */
export function mapBone(mh: string): BoneName {
  const side = mh.endsWith('.L') ? 'L' : mh.endsWith('.R') ? 'R' : '';
  const n = mh.replace(/\.[LR]$/, '');
  const s = (b: string) => (b + side) as BoneName;
  if (/^(clavicle|shoulder)/.test(n)) return s('clav');
  if (n.startsWith('upperarm')) return s('arm');
  if (n.startsWith('lowerarm')) return s('fore');
  if (/^(wrist|metacarpal|finger)/.test(n)) return s('hand');
  if (n.startsWith('upperleg')) return s('leg');
  if (n.startsWith('lowerleg')) return s('shin');
  if (/^(foot|toe)/.test(n)) return s('foot');
  if (n === 'root' || n === 'spine05' || n === 'pelvis') return 'hips';
  if (n === 'spine04' || n === 'spine03') return 'spine';
  if (/^(spine0[12]|breast)/.test(n)) return 'chest';
  if (n.startsWith('neck')) return 'neck';
  return 'head';
}

export type Joints = Record<BoneName, THREE.Vector3>;
const CHILD: Partial<Record<BoneName, BoneName>> = { armL: 'foreL', foreL: 'handL', armR: 'foreR', foreR: 'handR', legL: 'shinL', shinL: 'footL', legR: 'shinR', shinR: 'footR' };

/**
 * 메시는 팔을 45도 벌린 자세로 만들어져 있고 동작은 차렷 자세 기준이다.
 * 바인드 행렬에 그 차이를 넣어, 뼈 회전이 0이면 팔다리가 곧게 내려가게 한다.
 */
export function buildRig(j: Joints) {
  const turn = new Map<BoneName, THREE.Quaternion>();
  const down = new THREE.Vector3(0, -1, 0);
  for (const n of NAMES) {
    const c = CHILD[n];
    turn.set(n, c ? new THREE.Quaternion().setFromUnitVectors(down, j[c].clone().sub(j[n]).normalize()) : new THREE.Quaternion());
  }
  turn.set('handL', (turn.get('foreL') as THREE.Quaternion).clone());
  turn.set('handR', (turn.get('foreR') as THREE.Quaternion).clone());
  const bones = new Map<BoneName, THREE.Bone>();
  const inverses: THREE.Matrix4[] = [];
  for (const n of NAMES) {
    const b = new THREE.Bone(); b.name = n;
    const parent = BONES[n][0];
    if (parent) {
      b.position.copy(j[n]).sub(j[parent]).applyQuaternion((turn.get(parent) as THREE.Quaternion).clone().invert());
      bones.get(parent)?.add(b);
    } else b.position.copy(j[n]);
    bones.set(n, b);
    inverses.push(new THREE.Matrix4().compose(j[n], turn.get(n) as THREE.Quaternion, new THREE.Vector3(1, 1, 1)).invert());
  }
  return { bones, skeleton: new THREE.Skeleton(NAMES.map((n) => bones.get(n) as THREE.Bone), inverses) };
}

const D = THREE.MathUtils.DEG2RAD;
const quat = (e: Euler = [0, 0, 0]): THREE.Quaternion => new THREE.Quaternion().setFromEuler(new THREE.Euler(e[0] * D, e[1] * D, e[2] * D, 'ZXY'));

/** 팔을 올리거나 앞으로 뻗으면 쇄골이 따라 움직인다. 팔의 최종 방향은 유지한다. */
function shoulders(p: Pose): Map<BoneName, THREE.Quaternion> {
  const out = new Map<BoneName, THREE.Quaternion>();
  for (const [s, sign] of [['L', 1], ['R', -1]] as const) {
    const arm = quat(p[`arm${s}`]);
    const dir = new THREE.Vector3(0, -1, 0).applyQuaternion(arm);
    const lift = THREE.MathUtils.smoothstep(Math.acos(THREE.MathUtils.clamp(-dir.y, -1, 1)) / D, 50, 175) * 30;
    const fwd = Math.max(0, dir.z) * 14;
    const clav = quat([0, -fwd * sign, lift * sign]);
    out.set(`clav${s}`, clav);
    out.set(`arm${s}`, clav.clone().invert().multiply(arm));
  }
  return out;
}

/** 동작은 이 치수의 뼈대로 만들었다. 새 몸의 다리 길이에 맞춰 골반 높이를 보정해 발이 바닥에서 뜨거나 묻히지 않게 한다. */
const REF = { hips: 0.98, thigh: 0.44, shin: 0.42, hipDrop: 0.03, ankle: 0.09 };
export function buildClips(j: Joints): THREE.AnimationClip[] {
  const thigh = j.legL.distanceTo(j.shinL), shin = j.shinL.distanceTo(j.footL), hipDrop = j.hips.y - j.legL.y;
  const lowest = (p: Pose, t: number, s: number, d: number): number => {
    const hips = quat(p.hips);
    return Math.min(...(['L', 'R'] as const).map((side) => {
      const leg = hips.clone().multiply(quat(p[`leg${side}`])); const knee = leg.clone().multiply(quat(p[`shin${side}`]));
      return -d + new THREE.Vector3(0, -t, 0).applyQuaternion(leg).y + new THREE.Vector3(0, -s, 0).applyQuaternion(knee).y;
    }));
  };
  const base = j.hips.y + lowest({}, thigh, shin, hipDrop);
  return ANIMS.map((name) => {
    const { keys } = CLIPS[name];
    const times = keys.map(([t]) => t);
    const arms = keys.map(([, p]) => shoulders(p));
    const tracks: THREE.KeyframeTrack[] = NAMES.filter((n) => n !== 'tail').map((b) => new THREE.QuaternionKeyframeTrack(
      `${b}.quaternion`, times, keys.flatMap(([, p], i) => (arms[i]?.get(b) ?? quat((p as Record<string, Euler>)[b])).toArray()),
    ));
    tracks.push(new THREE.VectorKeyframeTrack('hips.position', times, keys.flatMap(([, p]) => {
      const m = p.move ?? [0, 0, 0];
      const lift = REF.hips + m[1] + lowest(p, REF.thigh, REF.shin, REF.hipDrop) - REF.ankle;
      return [m[0] + j.hips.x, base + lift - lowest(p, thigh, shin, hipDrop), m[2] + j.hips.z];
    })));
    return new THREE.AnimationClip(name, -1, tracks);
  });
}
