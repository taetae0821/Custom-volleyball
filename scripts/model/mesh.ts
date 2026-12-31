import * as THREE from 'three';
import { NAMES, type BoneName } from './rig';

export type Weights = ReadonlyMap<BoneName, number>;
export interface Vert { p: THREE.Vector3; n: THREE.Vector3; w: Weights; uv: [number, number]; /** 원본 인체 정점 번호 */ src: number; m: THREE.Vector3[] }
type Fn = (v: Vert) => number;

const mixW = (a: Weights, b: Weights, t: number): Weights => {
  const o = new Map<BoneName, number>();
  for (const [k, v] of a) o.set(k, v * (1 - t));
  for (const [k, v] of b) o.set(k, (o.get(k) ?? 0) + v * t);
  return o;
};
export const cloneVert = (v: Vert): Vert => ({ ...v, p: v.p.clone(), n: v.n.clone(), uv: [...v.uv], m: v.m });

/** 정점을 공유하는 삼각형 메시. 의상과 머리카락을 인체 표면에서 잘라 내고 부풀리는 데 쓴다. */
export class PMesh {
  v: Vert[] = []; t: [number, number, number][] = [];

  static from(verts: readonly Vert[], tris: readonly (readonly [number, number, number])[], keep: (a: Vert, b: Vert, c: Vert) => boolean): PMesh {
    const m = new PMesh(); const map = new Map<number, number>();
    const add = (i: number) => { let k = map.get(i); if (k === undefined) { k = m.v.push(cloneVert(verts[i] as Vert)) - 1; map.set(i, k); } return k; };
    for (const [a, b, c] of tris) if (keep(verts[a] as Vert, verts[b] as Vert, verts[c] as Vert)) m.t.push([add(a), add(b), add(c)]);
    return m;
  }
  /** fn(v) > 0 인 쪽만 남기고 경계를 정확히 잘라 낸다 */
  clip(fn: Fn): this {
    const f = this.v.map(fn); const cut = new Map<string, number>(); const out: PMesh['t'] = [];
    const edge = (a: number, b: number): number => {
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      let k = cut.get(key);
      if (k === undefined) {
        const A = this.v[a] as Vert, B = this.v[b] as Vert; const t = (f[a] as number) / ((f[a] as number) - (f[b] as number));
        k = this.v.push(lerpVert(A, B, t)) - 1; cut.set(key, k);
      }
      return k;
    };
    for (const tri of this.t) {
      const poly: number[] = [];
      for (let i = 0; i < 3; i++) {
        const a = tri[i] as number, b = tri[(i + 1) % 3] as number; const fa = f[a] as number, fb = f[b] as number;
        if (fa > 0) poly.push(a);
        if (fa > 0 !== fb > 0) poly.push(edge(a, b));
      }
      for (let i = 1; i + 1 < poly.length; i++) out.push([poly[0] as number, poly[i] as number, poly[i + 1] as number]);
    }
    this.t = out;
    return this.compact();
  }
  compact(): this {
    const map = new Map<number, number>(); const v: Vert[] = [];
    this.t = this.t.filter(([a, b, c]) => a !== b && b !== c && a !== c).map((tri) => tri.map((i) => {
      let k = map.get(i); if (k === undefined) { k = v.push(this.v[i] as Vert) - 1; map.set(i, k); } return k;
    }) as [number, number, number]);
    this.v = v;
    return this;
  }
  /** 이웃 정점과 경계 고리 */
  topology(): { near: Set<number>[]; border: Map<number, number[]> } {
    const near = this.v.map(() => new Set<number>()); const count = new Map<string, [number, number]>();
    for (const [a, b, c] of this.t) for (const [x, y] of [[a, b], [b, c], [c, a]] as const) {
      near[x]?.add(y); near[y]?.add(x);
      const k = x < y ? `${x},${y}` : `${y},${x}`;
      if (count.has(k)) count.delete(k); else count.set(k, [x, y]);
    }
    const border = new Map<number, number[]>();
    for (const [x, y] of count.values()) { border.set(x, [...(border.get(x) ?? []), y]); border.set(y, [...(border.get(y) ?? []), x]); }
    return { near, border };
  }
  borderEdges(): [number, number][] {
    const count = new Map<string, [number, number]>();
    for (const [a, b, c] of this.t) for (const [x, y] of [[a, b], [b, c], [c, a]] as const) {
      const k = x < y ? `${x},${y}` : `${y},${x}`; if (count.has(k)) count.delete(k); else count.set(k, [x, y]);
    }
    return [...count.values()];
  }
  smooth(iter: number, amount = 0.5): this {
    const { near, border } = this.topology();
    for (let i = 0; i < iter; i++) {
      const next = this.v.map((v, k) => {
        const ring = border.get(k) ?? [...(near[k] ?? [])];
        if (ring.length === 0) return v.p;
        const c = new THREE.Vector3(); for (const r of ring) c.add((this.v[r] as Vert).p);
        return v.p.clone().lerp(c.divideScalar(ring.length), amount);
      });
      this.v.forEach((v, k) => { v.p = next[k] as THREE.Vector3; });
    }
    return this;
  }
  /** 삼각형을 4등분한다 */
  subdivide(): this {
    const mid = new Map<string, number>(); const out: PMesh['t'] = [];
    const m = (a: number, b: number) => {
      const k = a < b ? `${a},${b}` : `${b},${a}`; let i = mid.get(k);
      if (i === undefined) { i = this.v.push(lerpVert(this.v[a] as Vert, this.v[b] as Vert, 0.5)) - 1; mid.set(k, i); }
      return i;
    };
    for (const [a, b, c] of this.t) { const x = m(a, b), y = m(b, c), z = m(c, a); out.push([a, x, z], [x, b, y], [z, y, c], [x, y, z]); }
    this.t = out;
    return this;
  }
  each(fn: (v: Vert, i: number) => void): this { this.v.forEach(fn); return this; }
  /** 현재 위치로 법선을 다시 계산한다 */
  normals(): this {
    for (const v of this.v) v.n.set(0, 0, 0);
    const e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
    for (const [a, b, c] of this.t) {
      const A = this.v[a] as Vert, B = this.v[b] as Vert, C = this.v[c] as Vert;
      e1.subVectors(B.p, A.p); e2.subVectors(C.p, A.p); e1.cross(e2);
      A.n.add(e1); B.n.add(e1); C.n.add(e1);
    }
    for (const v of this.v) v.n.normalize();
    return this;
  }
  /** 테두리를 바깥으로 조금 늘린다. 겹친 옷감의 끝단이 같은 평면에 놓여 깜빡이는 것을 막는다 */
  extend(d: number): this {
    const { near, border } = this.topology(); const move = new Map<number, THREE.Vector3>();
    for (const i of border.keys()) {
      const inner = [...(near[i] ?? [])].filter((j) => !border.has(j)); if (inner.length === 0) continue;
      const c = inner.reduce((s, j) => s.add((this.v[j] as Vert).p), new THREE.Vector3()).divideScalar(inner.length);
      const v = this.v[i] as Vert; const dir = v.p.clone().sub(c); dir.addScaledVector(v.n, -dir.dot(v.n)).normalize(); move.set(i, dir.multiplyScalar(d));
    }
    for (const [i, m] of move) (this.v[i] as Vert).p.add(m);
    return this;
  }
  /** 옷 끝단을 몸 쪽으로 접어 두께가 보이게 한다 */
  hem(depth: number): this {
    const edges = this.borderEdges(); const inner = new Map<number, number>();
    const add = (i: number) => {
      let k = inner.get(i);
      if (k === undefined) { const c = cloneVert(this.v[i] as Vert); c.p.addScaledVector(c.n, -depth); k = this.v.push(c) - 1; inner.set(i, k); }
      return k;
    };
    for (const [a, b] of edges) { const x = add(a), y = add(b); this.t.push([b, a, x], [b, x, y]); }
    return this;
  }
  merge(o: PMesh): this {
    const k = this.v.length; this.v.push(...o.v); for (const [a, b, c] of o.t) this.t.push([a + k, b + k, c + k]);
    return this;
  }
  geometry(opts: { morphs?: number; color?: (v: Vert) => [number, number, number]; flat?: boolean } = {}): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(); const n = this.v.length;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    const col = opts.color ? new Float32Array(n * 3) : null;
    this.v.forEach((v, i) => {
      v.p.toArray(pos, i * 3); v.n.toArray(nor, i * 3); uv.set(v.uv, i * 2);
      if (col && opts.color) col.set(opts.color(v), i * 3);
      const top = [...v.w].sort((a, b) => b[1] - a[1]).slice(0, 4); const sum = top.reduce((s, [, x]) => s + x, 0) || 1;
      top.forEach(([b, x], k) => { si[i * 4 + k] = NAMES.indexOf(b); sw[i * 4 + k] = x / sum; });
    });
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (col) g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    g.setIndex(this.t.flat());
    if (opts.morphs) {
      g.morphTargetsRelative = true;
      g.morphAttributes.position = Array.from({ length: opts.morphs }, (_, k) => new THREE.BufferAttribute(new Float32Array(this.v.flatMap((v) => (v.m[k] ?? new THREE.Vector3()).toArray())), 3));
    }
    return g;
  }
}
export function lerpVert(a: Vert, b: Vert, t: number): Vert {
  return {
    p: a.p.clone().lerp(b.p, t), n: a.n.clone().lerp(b.n, t).normalize(), w: mixW(a.w, b.w, t), uv: [a.uv[0] + (b.uv[0] - a.uv[0]) * t, a.uv[1] + (b.uv[1] - a.uv[1]) * t],
    src: a.src, m: a.m.map((x, i) => x.clone().lerp(b.m[i] as THREE.Vector3, t)),
  };
}

// ── 노이즈 ──
const h3 = (x: number, y: number, z: number) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
export function noise(x: number, y: number, z = 0): number {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z); const f = (t: number) => t * t * (3 - 2 * t); const u = f(x - X), v = f(y - Y), w = f(z - Z);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (k: number) => l(l(h3(X, Y, Z + k), h3(X + 1, Y, Z + k), u), l(h3(X, Y + 1, Z + k), h3(X + 1, Y + 1, Z + k), u), v);
  return l(c(0), c(1), w) * 2 - 1;
}
