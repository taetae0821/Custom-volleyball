import * as THREE from 'three';
import type { Sex } from './human';
import { loadTarget } from './makehuman';

/** 축 하나 = 변형 목록의 가중합. 값 -1~1 로 양쪽을 오간다. 클라이언트가 선수마다 섞는다. */
type Axis = { t: [string, number][]; area?: 'head' | 'body' };
const pair = (plus: string, minus: string, k = 0.5): Axis => ({ t: [[plus, k], [minus, -k]] });
const incr = (n: string, k?: number) => pair(`${n}-incr`, `${n}-decr`, k);
const both = (a: Axis): Axis => ({ ...a, t: a.t.flatMap(([n, k]) => [[n.replace('*', 'l'), k], [n.replace('*', 'r'), k]] as [string, number][]) });
const one = (n: string): Axis => ({ t: [[n, 1]] });

export function axes(sex: Sex): Record<string, Axis> {
  const y = `${sex === 'M' ? 'male' : 'female'}-young`; const M = 'macrodetails';
  return {
    caucasian: { t: [[`${M}/caucasian-${y}`, 0.8], [`${M}/asian-${y}`, -0.8]], area: 'head' },
    african: { t: [[`${M}/african-${y}`, 0.9], [`${M}/asian-${y}`, -0.8], [`${M}/caucasian-${y}`, -0.1]], area: 'head' },
    muscle: { ...pair(`${M}/universal-${y}-maxmuscle-averageweight`, `${M}/universal-${y}-minmuscle-averageweight`), area: 'body' },
    weight: { ...pair(`${M}/universal-${y}-averagemuscle-maxweight`, `${M}/universal-${y}-averagemuscle-minweight`), area: 'body' },
    headWidth: incr('head/head-scale-horiz'), headLong: incr('head/head-scale-vert'), headFat: incr('head/head-fat'), age: incr('head/head-age'),
    square: pair('head/head-square', 'head/head-oval'), round: pair('head/head-round', 'head/head-rectangular'), taper: pair('head/head-invertedtriangular', 'head/head-triangular'), diamond: one('head/head-diamond'),
    foreheadHigh: incr('forehead/forehead-scale-vert'), temple: incr('forehead/forehead-temple'), foreheadOut: pair('forehead/forehead-trans-forward', 'forehead/forehead-trans-backward'),
    browHigh: pair('eyebrows/eyebrows-trans-up', 'eyebrows/eyebrows-trans-down'), browAngle: pair('eyebrows/eyebrows-angle-up', 'eyebrows/eyebrows-angle-down'), browOut: pair('eyebrows/eyebrows-trans-forward', 'eyebrows/eyebrows-trans-backward'),
    eyeSize: both(incr('eyes/*-eye-scale')), eyeApart: both(pair('eyes/*-eye-trans-out', 'eyes/*-eye-trans-in')), eyeHigh: both(pair('eyes/*-eye-trans-up', 'eyes/*-eye-trans-down')), eyeOpen: both(incr('eyes/*-eye-height2')),
    eyeInner: both(pair('eyes/*-eye-corner1-up', 'eyes/*-eye-corner1-down')), eyeTilt: both(pair('eyes/*-eye-corner2-up', 'eyes/*-eye-corner2-down')), eyeFold: both(pair('eyes/*-eye-eyefold-up', 'eyes/*-eye-eyefold-down')),
    epicanthus: both(pair('eyes/*-eye-epicanthus-in', 'eyes/*-eye-epicanthus-out')), eyeBag: both(incr('eyes/*-eye-bag')), eyeDeep: both(pair('eyes/*-eye-push1-in', 'eyes/*-eye-push1-out')),
    noseWide: incr('nose/nose-scale-horiz'), noseLong: incr('nose/nose-scale-vert'), noseBig: incr('nose/nose-scale-depth'), bridgeWide: incr('nose/nose-width1'), noseMid: incr('nose/nose-width2'), alaWide: incr('nose/nose-width3'),
    noseHump: incr('nose/nose-hump'), noseCurve: pair('nose/nose-curve-convex', 'nose/nose-curve-concave'), noseTip: pair('nose/nose-point-up', 'nose/nose-point-down'), tipWide: incr('nose/nose-point-width'), noseBridge: incr('nose/nose-greek'), noseHigh: pair('nose/nose-trans-up', 'nose/nose-trans-down'),
    mouthWide: incr('mouth/mouth-scale-horiz'), mouthHigh: pair('mouth/mouth-trans-up', 'mouth/mouth-trans-down'), mouthCorner: pair('mouth/mouth-angles-up', 'mouth/mouth-angles-down'), upperLip: incr('mouth/mouth-upperlip-volume'), upperTall: incr('mouth/mouth-upperlip-height'), lowerLip: incr('mouth/mouth-lowerlip-volume'), lowerTall: incr('mouth/mouth-lowerlip-height'), cupid: incr('mouth/mouth-cupidsbow'), philtrum: incr('mouth/mouth-philtrum-volume'),
    chinWide: incr('chin/chin-width'), chinLong: incr('chin/chin-height'), chinOut: incr('chin/chin-prominent'), jawBone: incr('chin/chin-bones'), chinCleft: incr('chin/chin-cleft'), jawForward: incr('chin/chin-prognathism'),
    cheekBone: both(incr('cheek/*-cheek-bones')), cheekFull: both(incr('cheek/*-cheek-volume')), cheekInner: both(incr('cheek/*-cheek-inner')), cheekHigh: both(pair('cheek/*-cheek-trans-up', 'cheek/*-cheek-trans-down')),
    earSize: both(incr('ears/*-ear-scale')), earWing: both(incr('ears/*-ear-wing')), neckWide: incr('neck/neck-scale-horiz'),
  };
}
export async function buildShapes(sex: Sex, count: number, scale: number, head: (i: number) => number): Promise<Map<string, Map<number, THREE.Vector3>>> {
  const out = new Map<string, Map<number, THREE.Vector3>>();
  for (const [name, a] of Object.entries(axes(sex))) {
    const d = new Map<number, THREE.Vector3>();
    for (const [n, k] of a.t) for (const [i, x] of await loadTarget(n)) {
      if (i >= count) continue;
      const v = d.get(i) ?? new THREE.Vector3(); v.addScaledVector(x, k * scale); d.set(i, v);
    }
    // 인종 축은 얼굴에만, 체형 축은 키와 발 위치를 바꾸지 않도록 수평으로만 쓴다
    if (a.area === 'head') {
      // 키 차이로 머리가 통째로 움직인 만큼을 빼서 목이 늘어나지 않게 한다
      const mean = new THREE.Vector3(); let n = 0; for (let i = 0; i < count; i++) if (head(i) > 0.45 && head(i) < 0.8) { n++; const v = d.get(i); if (v) mean.add(v); }
      mean.divideScalar(Math.max(1, n)); for (let i = 0; i < count; i++) if (head(i) > 0) d.set(i, (d.get(i) ?? new THREE.Vector3()).sub(mean));
    }
    if (a.area) for (const [i, v] of d) { const h = head(i); if (a.area === 'head') v.multiplyScalar(h); else { v.multiplyScalar(1 - 0.6 * h); v.y = 0; } }
    out.set(name, d);
  }
  return out;
}
/** 정점이 묶인 원본 정점들의 변위를 모아 (정점 번호 u16, 변위 i16×3) 희소 목록으로 저장한다 */
export function encodeShapes(shapes: Map<string, Map<number, THREE.Vector3>>, parts: Record<string, { b: ReadonlyMap<number, number> }[]>): Buffer {
  const names = [...shapes.keys()]; const table: Record<string, [number, number, number, number][]> = {}; const chunks: Buffer[] = []; let at = 0;
  for (const [part, verts] of Object.entries(parts)) {
    if (verts.length > 65535) throw new Error(`${part}: 정점이 너무 많습니다`);
    const rows: [number, number, number, number][] = [];
    names.forEach((n, ai) => {
      const d = shapes.get(n) as Map<number, THREE.Vector3>; const idx: number[] = [], val: number[] = []; let max = 0; const s = new THREE.Vector3();
      verts.forEach((v, i) => {
        s.set(0, 0, 0); for (const [src, w] of v.b) { const x = d.get(src); if (x) s.addScaledVector(x, w); }
        if (s.lengthSq() < 4e-9) return;
        idx.push(i); val.push(s.x, s.y, s.z); max = Math.max(max, Math.abs(s.x), Math.abs(s.y), Math.abs(s.z));
      });
      if (!idx.length) return;
      const q = max / 32767; const buf = Buffer.from(new Uint8Array(idx.length * 8)); const o = new Int16Array(buf.buffer, buf.byteOffset + idx.length * 2, idx.length * 3);
      new Uint16Array(buf.buffer, buf.byteOffset, idx.length).set(idx); val.forEach((x, i) => { o[i] = Math.round(x / q); });
      rows.push([ai, idx.length, q, at]); chunks.push(buf); at += buf.length;
    });
    if (rows.length) table[part] = rows;
  }
  let head = Buffer.from(JSON.stringify({ axes: names, parts: table })); head = Buffer.concat([head, Buffer.alloc((4 - (head.length % 4)) % 4, 32)]);
  const len = Buffer.alloc(4); len.writeUInt32LE(head.length);
  return Buffer.concat([len, head, ...chunks]);
}
