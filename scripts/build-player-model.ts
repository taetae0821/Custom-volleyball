/**
 * 배구 선수 모델(리깅된 스킨드 메시 + 애니메이션 13종)을 코드로 만들어 GLB 로 내보낸다.
 * 외부 에셋을 쓰지 않으므로 저작권 문제가 없다. 실행: npm run model
 * 정면은 +z, 발바닥은 y=0, 기준 신장 1.90m.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { ANIMS, type Anim } from '@cv/shared/sim';

// GLTFExporter 가 쓰는 브라우저 API 의 최소 구현
class NodeFileReader {
  result: ArrayBuffer | string | null = null;
  onloadend: (() => void) | null = null;
  readAsArrayBuffer(b: Blob): void { void b.arrayBuffer().then((r) => { this.result = r; this.onloadend?.(); }); }
  readAsDataURL(b: Blob): void {
    void b.arrayBuffer().then((r) => { this.result = `data:${b.type};base64,${Buffer.from(r).toString('base64')}`; this.onloadend?.(); });
  }
}
(globalThis as Record<string, unknown>).FileReader = NodeFileReader;

// ── 뼈대 ──
const BONES = {
  hips: { parent: null, at: [0, 0.98, 0] },
  spine: { parent: 'hips', at: [0, 1.12, 0] },
  chest: { parent: 'spine', at: [0, 1.3, 0] },
  neck: { parent: 'chest', at: [0, 1.57, -0.01] },
  head: { parent: 'neck', at: [0, 1.66, 0] },
  armL: { parent: 'chest', at: [0.205, 1.49, 0] },
  foreL: { parent: 'armL', at: [0.215, 1.19, 0] },
  handL: { parent: 'foreL', at: [0.215, 0.92, 0] },
  armR: { parent: 'chest', at: [-0.205, 1.49, 0] },
  foreR: { parent: 'armR', at: [-0.215, 1.19, 0] },
  handR: { parent: 'foreR', at: [-0.215, 0.92, 0] },
  legL: { parent: 'hips', at: [0.098, 0.95, 0] },
  shinL: { parent: 'legL', at: [0.102, 0.51, 0] },
  footL: { parent: 'shinL', at: [0.102, 0.09, 0] },
  legR: { parent: 'hips', at: [-0.098, 0.95, 0] },
  shinR: { parent: 'legR', at: [-0.102, 0.51, 0] },
  footR: { parent: 'shinR', at: [-0.102, 0.09, 0] },
} as const;
type BoneName = keyof typeof BONES;
const NAMES = Object.keys(BONES) as BoneName[];
const bones = new Map<BoneName, THREE.Bone>();
for (const n of NAMES) {
  const b = new THREE.Bone();
  b.name = n;
  const { parent, at } = BONES[n];
  const base = parent ? BONES[parent].at : [0, 0, 0];
  b.position.set(at[0] - (base[0] ?? 0), at[1] - (base[1] ?? 0), at[2] - (base[2] ?? 0));
  if (parent) bones.get(parent)?.add(b);
  bones.set(n, b);
}
const rootBone = bones.get('hips') as THREE.Bone;

// ── 메시 빌더 ──
type W = [BoneName, number][];
interface Ring { y: number; x: number; z: number; rx: number; rz: number; w: W }
type Rgb = [number, number, number];

class Builder {
  pos: number[] = []; col: number[] = []; uv: number[] = []; idx: number[] = []; si: number[] = []; sw: number[] = [];
  vertex(p: [number, number, number], w: W, c: Rgb = [1, 1, 1], uv: [number, number] = [0, 0]): number {
    this.pos.push(...p); this.col.push(...c); this.uv.push(...uv);
    const total = w.reduce((s, [, v]) => s + v, 0);
    for (let i = 0; i < 4; i++) {
      const e = w[i];
      this.si.push(e ? NAMES.indexOf(e[0]) : 0);
      this.sw.push(e ? e[1] / total : 0);
    }
    return this.pos.length / 3 - 1;
  }
  /** 타원 단면을 이어 붙인 관. rings 는 위→아래 순서. square>2 면 각진 단면 */
  loft(rings: Ring[], c?: Rgb, seg = 18, square = 2): this {
    const start = this.pos.length / 3;
    for (const r of rings) for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const e = 2 / square;
      const sx = Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** e;
      const cz = Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** e;
      this.vertex([r.x + sx * r.rx, r.y, r.z + cz * r.rz], r.w, c);
    }
    const n = seg + 1;
    for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < seg; i++) {
      const a = start + j * n + i;
      this.idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
    }
    for (const [ri, flip] of [[0, false], [rings.length - 1, true]] as const) {
      const r = rings[ri] as Ring;
      const cIdx = this.vertex([r.x, r.y, r.z], r.w, c);
      for (let i = 0; i < seg; i++) {
        const a = start + ri * n + i;
        if (flip) this.idx.push(cIdx, a + 1, a); else this.idx.push(cIdx, a, a + 1);
      }
    }
    return this;
  }
  ellipsoid(at: [number, number, number], r: [number, number, number], bone: BoneName, c?: Rgb, keep?: (x: number, y: number, z: number) => boolean, seg = 18): this {
    const start = this.pos.length / 3;
    const rows = Math.max(6, Math.round(seg * 0.7));
    const ok: boolean[] = [];
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= seg; i++) {
      const t = (j / rows) * Math.PI; const a = (i / seg) * Math.PI * 2;
      const u = [Math.sin(t) * Math.sin(a), Math.cos(t), Math.sin(t) * Math.cos(a)] as const;
      ok.push(keep ? keep(...u) : true);
      this.vertex([at[0] + u[0] * r[0], at[1] + u[1] * r[1], at[2] + u[2] * r[2]], [[bone, 1]], c);
    }
    const n = seg + 1;
    for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) {
      const a = j * n + i;
      if (!(ok[a] && ok[a + 1] && ok[a + n] && ok[a + n + 1])) continue;
      this.idx.push(start + a, start + a + n, start + a + 1, start + a + 1, start + a + n, start + a + n + 1);
    }
    return this;
  }
  mesh(name: string, color: string, opts: { vertexColors?: boolean; roughness?: number; uv?: boolean; transparent?: boolean } = {}): THREE.SkinnedMesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    if (opts.vertexColors) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (opts.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    smoothSeams(g);
    const m = new THREE.SkinnedMesh(g, new THREE.MeshStandardMaterial({
      name, color, roughness: opts.roughness ?? 0.7, metalness: 0, vertexColors: opts.vertexColors ?? false, transparent: opts.transparent ?? false,
    }));
    m.name = name;
    return m;
  }
}
/** 같은 위치의 정점 법선을 평균 내어 관의 이음매를 없앤다. */
function smoothSeams(g: THREE.BufferGeometry): void {
  const p = g.getAttribute('position'); const n = g.getAttribute('normal');
  const map = new Map<string, number[]>();
  for (let i = 0; i < p.count; i++) {
    const k = `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`;
    const l = map.get(k); if (l) l.push(i); else map.set(k, [i]);
  }
  const v = new THREE.Vector3();
  for (const l of map.values()) {
    if (l.length < 2) continue;
    v.set(0, 0, 0);
    for (const i of l) v.add(new THREE.Vector3(n.getX(i), n.getY(i), n.getZ(i)));
    v.normalize();
    for (const i of l) n.setXYZ(i, v.x, v.y, v.z);
  }
}
const mirror = (b: string, side: 1 | -1): BoneName => (b + (side === 1 ? 'L' : 'R')) as BoneName;

// ── 몸통 단면 (유니폼과 등번호 패치가 공유) ──
const TORSO: Ring[] = [
  { y: 1.6, x: 0, z: -0.012, rx: 0.066, rz: 0.066, w: [['chest', 1]] },
  { y: 1.57, x: 0, z: -0.012, rx: 0.1, rz: 0.08, w: [['chest', 1]] },
  { y: 1.535, x: 0, z: -0.008, rx: 0.165, rz: 0.1, w: [['chest', 1]] },
  { y: 1.49, x: 0, z: 0, rx: 0.2, rz: 0.118, w: [['chest', 1]] },
  { y: 1.42, x: 0, z: 0.004, rx: 0.203, rz: 0.13, w: [['chest', 1]] },
  { y: 1.34, x: 0, z: 0.005, rx: 0.19, rz: 0.13, w: [['chest', 0.75], ['spine', 0.25]] },
  { y: 1.24, x: 0, z: 0.002, rx: 0.168, rz: 0.119, w: [['chest', 0.3], ['spine', 0.7]] },
  { y: 1.14, x: 0, z: 0, rx: 0.162, rz: 0.115, w: [['spine', 0.6], ['hips', 0.4]] },
  { y: 1.05, x: 0, z: -0.004, rx: 0.171, rz: 0.121, w: [['hips', 0.85], ['spine', 0.15]] },
  { y: 0.98, x: 0, z: -0.006, rx: 0.18, rz: 0.128, w: [['hips', 1]] },
];
const jersey = new Builder().loft(TORSO, undefined, 24, 2.35);
const shorts = new Builder().loft([
  { y: 1.05, x: 0, z: -0.004, rx: 0.166, rz: 0.116, w: [['hips', 1]] },
  { y: 0.98, x: 0, z: -0.006, rx: 0.177, rz: 0.125, w: [['hips', 1]] },
  { y: 0.92, x: 0, z: -0.008, rx: 0.182, rz: 0.13, w: [['hips', 1]] },
  { y: 0.86, x: 0, z: -0.006, rx: 0.15, rz: 0.105, w: [['hips', 1]] },
], undefined, 24, 2.3);
const skin = new Builder();
const fixed = new Builder();
const WHITE: Rgb = [0.92, 0.93, 0.95]; const DARK: Rgb = [0.03, 0.035, 0.05]; const SOLE: Rgb = [0.75, 0.2, 0.12];

skin.loft([
  { y: 1.68, x: 0, z: 0.0, rx: 0.055, rz: 0.058, w: [['head', 1]] },
  { y: 1.62, x: 0, z: -0.006, rx: 0.056, rz: 0.058, w: [['neck', 1]] },
  { y: 1.54, x: 0, z: -0.012, rx: 0.068, rz: 0.066, w: [['chest', 1]] },
], undefined, 14);
// 두상: 아래로 갈수록 좁아지는 턱선
skin.loft(Array.from({ length: 13 }, (_, i) => {
  const t = i / 12; const a = t * Math.PI;
  const jaw = t > 0.5 ? 1 - (t - 0.5) * 0.52 : 1;
  const r = Math.max(0.02, Math.sin(a));
  return { y: 1.778 + Math.cos(a) * 0.122, x: 0, z: 0.012 + (t > 0.5 ? (t - 0.5) * 0.03 : 0), rx: 0.078 * r * jaw, rz: 0.098 * r * (jaw * 0.6 + 0.4), w: [['head', 1]] as W };
}), undefined, 20);
skin.ellipsoid([0, 1.765, 0.112], [0.011, 0.022, 0.016], 'head', undefined, undefined, 8);
for (const s of [1, -1] as const) {
  skin.ellipsoid([0.079 * s, 1.775, 0.005], [0.012, 0.026, 0.018], 'head', undefined, undefined, 8);
  fixed.ellipsoid([0.031 * s, 1.787, 0.0985], [0.0125, 0.0068, 0.006], 'head', DARK, undefined, 8);
  fixed.ellipsoid([0.032 * s, 1.81, 0.0985], [0.018, 0.0036, 0.006], 'head', DARK, undefined, 8);
}
fixed.ellipsoid([0, 1.722, 0.1], [0.02, 0.0038, 0.005], 'head', [0.5, 0.2, 0.18], undefined, 8);

for (const s of [1, -1] as const) {
  const arm = mirror('arm', s), fore = mirror('fore', s), hand = mirror('hand', s);
  const leg = mirror('leg', s), shin = mirror('shin', s), foot = mirror('foot', s);
  const ax = 0.21 * s, lx = 0.1 * s;
  jersey.ellipsoid([0.196 * s, 1.487, 0], [0.064, 0.064, 0.07], arm, undefined, undefined, 16);
  jersey.loft([
    { y: 1.5, x: 0.199 * s, z: 0, rx: 0.061, rz: 0.067, w: [[arm, 1]] },
    { y: 1.42, x: 0.206 * s, z: 0, rx: 0.062, rz: 0.067, w: [[arm, 1]] },
    { y: 1.34, x: 0.21 * s, z: 0, rx: 0.065, rz: 0.068, w: [[arm, 1]] },
  ], undefined, 16);
  skin.loft([
    { y: 1.46, x: ax, z: 0, rx: 0.05, rz: 0.054, w: [[arm, 1]] },
    { y: 1.36, x: ax, z: 0.003, rx: 0.049, rz: 0.054, w: [[arm, 1]] },
    { y: 1.27, x: ax, z: 0, rx: 0.043, rz: 0.047, w: [[arm, 1]] },
    { y: 1.215, x: 0.214 * s, z: 0, rx: 0.039, rz: 0.042, w: [[arm, 0.7], [fore, 0.3]] },
    { y: 1.185, x: 0.215 * s, z: 0, rx: 0.039, rz: 0.042, w: [[arm, 0.35], [fore, 0.65]] },
    { y: 1.14, x: 0.215 * s, z: 0.002, rx: 0.041, rz: 0.043, w: [[fore, 1]] },
    { y: 1.06, x: 0.215 * s, z: 0.002, rx: 0.036, rz: 0.038, w: [[fore, 1]] },
    { y: 0.97, x: 0.215 * s, z: 0, rx: 0.026, rz: 0.03, w: [[fore, 1]] },
    { y: 0.93, x: 0.215 * s, z: 0, rx: 0.024, rz: 0.031, w: [[fore, 0.5], [hand, 0.5]] },
    { y: 0.88, x: 0.215 * s, z: 0.002, rx: 0.02, rz: 0.043, w: [[hand, 1]] },
    { y: 0.81, x: 0.213 * s, z: 0.004, rx: 0.016, rz: 0.042, w: [[hand, 1]] },
    { y: 0.745, x: 0.208 * s, z: 0.006, rx: 0.011, rz: 0.03, w: [[hand, 1]] },
  ], undefined, 14);
  skin.ellipsoid([0.205 * s, 0.87, 0.047], [0.014, 0.04, 0.014], hand, undefined, undefined, 8);
  shorts.loft([
    { y: 0.96, x: 0.092 * s, z: -0.004, rx: 0.093, rz: 0.118, w: [['hips', 0.7], [leg, 0.3]] },
    { y: 0.88, x: 0.098 * s, z: -0.002, rx: 0.096, rz: 0.112, w: [['hips', 0.2], [leg, 0.8]] },
    { y: 0.78, x: 0.102 * s, z: 0, rx: 0.094, rz: 0.105, w: [[leg, 1]] },
    { y: 0.69, x: 0.104 * s, z: 0.002, rx: 0.093, rz: 0.101, w: [[leg, 1]] },
  ], undefined, 18);
  skin.loft([
    { y: 0.88, x: lx, z: 0, rx: 0.08, rz: 0.09, w: [[leg, 1]] },
    { y: 0.74, x: lx, z: 0.003, rx: 0.077, rz: 0.086, w: [[leg, 1]] },
    { y: 0.62, x: 0.102 * s, z: 0.002, rx: 0.062, rz: 0.068, w: [[leg, 1]] },
    { y: 0.545, x: 0.102 * s, z: 0.003, rx: 0.053, rz: 0.057, w: [[leg, 0.7], [shin, 0.3]] },
    { y: 0.49, x: 0.102 * s, z: 0.002, rx: 0.05, rz: 0.055, w: [[leg, 0.3], [shin, 0.7]] },
    { y: 0.42, x: 0.102 * s, z: -0.006, rx: 0.052, rz: 0.058, w: [[shin, 1]] },
    { y: 0.34, x: 0.102 * s, z: -0.01, rx: 0.052, rz: 0.06, w: [[shin, 1]] },
    { y: 0.22, x: 0.102 * s, z: -0.004, rx: 0.037, rz: 0.043, w: [[shin, 1]] },
    { y: 0.1, x: 0.102 * s, z: 0, rx: 0.032, rz: 0.037, w: [[shin, 1]] },
  ], undefined, 16);
  // 무릎 보호대, 양말, 신발
  fixed.loft([
    { y: 0.6, x: 0.102 * s, z: 0.004, rx: 0.064, rz: 0.07, w: [[leg, 1]] },
    { y: 0.55, x: 0.102 * s, z: 0.008, rx: 0.063, rz: 0.071, w: [[leg, 0.7], [shin, 0.3]] },
    { y: 0.49, x: 0.102 * s, z: 0.008, rx: 0.061, rz: 0.069, w: [[leg, 0.3], [shin, 0.7]] },
    { y: 0.43, x: 0.102 * s, z: 0, rx: 0.058, rz: 0.063, w: [[shin, 1]] },
  ], DARK, 16);
  fixed.loft([
    { y: 0.24, x: 0.102 * s, z: -0.004, rx: 0.043, rz: 0.049, w: [[shin, 1]] },
    { y: 0.14, x: 0.102 * s, z: 0, rx: 0.038, rz: 0.043, w: [[shin, 1]] },
    { y: 0.07, x: 0.102 * s, z: 0.004, rx: 0.038, rz: 0.048, w: [[foot, 1]] },
  ], WHITE, 14);
  fixed.loft([
    { y: 0.118, x: 0.102 * s, z: -0.004, rx: 0.045, rz: 0.055, w: [[foot, 1]] },
    { y: 0.085, x: 0.102 * s, z: 0.024, rx: 0.048, rz: 0.098, w: [[foot, 1]] },
    { y: 0.05, x: 0.103 * s, z: 0.05, rx: 0.051, rz: 0.142, w: [[foot, 1]] },
    { y: 0.026, x: 0.103 * s, z: 0.053, rx: 0.053, rz: 0.15, w: [[foot, 1]] },
  ], WHITE, 18, 2.3);
  fixed.loft([
    { y: 0.028, x: 0.103 * s, z: 0.053, rx: 0.055, rz: 0.153, w: [[foot, 1]] },
    { y: 0.0, x: 0.103 * s, z: 0.053, rx: 0.053, rz: 0.15, w: [[foot, 1]] },
  ], SOLE, 18, 2.3);
}

const hairShell = (b: Builder, low: number): Builder => b
  .ellipsoid([0, 1.792, 0.0], [0.09, 0.118, 0.108], 'head', undefined, (_x, y, z) => (z > 0.35 ? y > 0.48 : y > low), 26);
const hairShort = hairShell(new Builder(), -0.28).ellipsoid([0, 1.872, 0.045], [0.066, 0.034, 0.055], 'head', undefined, undefined, 14);
const hairPony = hairShell(new Builder(), -0.42)
  .ellipsoid([0, 1.83, -0.112], [0.03, 0.03, 0.026], 'head', undefined, undefined, 10)
  .loft([
    { y: 1.84, x: 0, z: -0.12, rx: 0.022, rz: 0.022, w: [['head', 1]] },
    { y: 1.76, x: 0, z: -0.15, rx: 0.036, rz: 0.032, w: [['head', 1]] },
    { y: 1.66, x: 0, z: -0.152, rx: 0.031, rz: 0.028, w: [['head', 1]] },
    { y: 1.56, x: 0, z: -0.142, rx: 0.012, rz: 0.012, w: [['head', 1]] },
  ], undefined, 12);

/** 등번호 패치: 몸통 표면에서 4mm 띄운 곡면. 텍스처 왼쪽 절반은 등, 오른쪽 절반은 가슴 */
const number = new Builder();
const torsoAt = (y: number): Ring => {
  for (let i = 0; i < TORSO.length - 1; i++) {
    const a = TORSO[i] as Ring, b = TORSO[i + 1] as Ring;
    if (y <= a.y && y >= b.y) {
      const t = (a.y - y) / (a.y - b.y); const m = (p: number, q: number) => p + (q - p) * t;
      return { y, x: 0, z: m(a.z, b.z), rx: m(a.rx, b.rx), rz: m(a.rz, b.rz), w: t < 0.5 ? a.w : b.w };
    }
  }
  return TORSO[0] as Ring;
};
for (const [back, top, bottom, half] of [[true, 1.5, 1.2, 0.72], [false, 1.44, 1.29, 0.4]] as const) {
  const cols = 14, rows = 10; const start = number.pos.length / 3;
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const r = torsoAt(top + (bottom - top) * (j / rows));
    const u = i / cols; const a = (back ? Math.PI : 0) + (u * 2 - 1) * half;
    const e = 2 / 2.35;
    const sx = Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** e; const cz = Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** e;
    number.vertex([sx * (r.rx + 0.005), r.y, r.z + cz * (r.rz + 0.005)], r.w, undefined, [(back ? 0 : 0.5) + u * 0.5, j / rows]);
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const a = start + j * (cols + 1) + i; const n = cols + 1;
    number.idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
  }
}

// ── 애니메이션 ──
type Euler = [number, number, number];
type Pose = Partial<Record<BoneName, Euler>> & { move?: Euler };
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
const CLIPS: Record<Anim, Clip> = {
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
const quat = (e: Euler = [0, 0, 0]): number[] => {
  const d = THREE.MathUtils.DEG2RAD;
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(e[0] * d, e[1] * d, e[2] * d, 'ZXY')).toArray();
};
const clips = ANIMS.map((name) => {
  const { keys } = CLIPS[name];
  const times = keys.map(([t]) => t);
  const tracks: THREE.KeyframeTrack[] = NAMES.map((b) => new THREE.QuaternionKeyframeTrack(`${b}.quaternion`, times, keys.flatMap(([, p]) => quat(p[b]))));
  tracks.push(new THREE.VectorKeyframeTrack('hips.position', times, keys.flatMap(([, p]) => {
    const m = p.move ?? [0, 0, 0];
    return [m[0], 0.98 + m[1], m[2]];
  })));
  return new THREE.AnimationClip(name, -1, tracks);
});

// ── 조립/내보내기 ──
const root = new THREE.Group();
root.name = 'Player';
root.add(rootBone);
root.updateMatrixWorld(true);
const skeleton = new THREE.Skeleton(NAMES.map((n) => bones.get(n) as THREE.Bone));
for (const m of [
  skin.mesh('skin', '#e0ac86', { roughness: 0.62 }), jersey.mesh('jersey', '#ffffff', { roughness: 0.82 }), shorts.mesh('shorts', '#111827', { roughness: 0.85 }),
  fixed.mesh('gear', '#ffffff', { vertexColors: true, roughness: 0.6 }), hairShort.mesh('hair_short', '#1b1512', { roughness: 0.5 }),
  hairPony.mesh('hair_pony', '#1b1512', { roughness: 0.5 }), number.mesh('number', '#ffffff', { uv: true, transparent: true }),
]) { root.add(m); m.bind(skeleton); }

const glb = (await new GLTFExporter().parseAsync(root, { binary: true, animations: clips })) as ArrayBuffer;
mkdirSync('apps/client/public/models', { recursive: true });
writeFileSync('apps/client/public/models/player.glb', Buffer.from(glb));
const tris = [skin, jersey, shorts, fixed, hairShort, number].reduce((s, b) => s + b.idx.length / 3, 0);
console.log(`player.glb ${(glb.byteLength / 1024).toFixed(0)}KB, ${tris} tris, ${clips.length} clips`);
