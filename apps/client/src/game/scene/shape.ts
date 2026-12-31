import * as THREE from 'three';

type Row = [axis: number, count: number, scale: number, offset: number];
export interface Shapes { axes: string[]; parts: Record<string, Row[]>; data: ArrayBuffer }
/** 형식은 scripts/model/shapes.ts 의 encodeShapes 참고 */
export class ShapeLoader extends THREE.Loader<Shapes> {
  override load(url: string, onLoad: (s: Shapes) => void, onProgress?: (e: ProgressEvent) => void, onError?: (e: unknown) => void): void {
    const f = new THREE.FileLoader(this.manager); f.setResponseType('arraybuffer');
    f.load(url, (raw) => {
      try {
        const b = raw as ArrayBuffer; const len = new DataView(b).getUint32(0, true); const head = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, len))) as Omit<Shapes, 'data'>;
        onLoad({ ...head, data: b.slice(4 + len) });
      } catch (e) { onError?.(e); }
    }, onProgress, onError);
  }
}
/** 같은 위치의 정점(UV 이음매)을 하나로 본 번호. 법선이 이음매에서 끊기지 않게 한다 */
const welds = new WeakMap<THREE.BufferGeometry, Uint32Array>();
function weldOf(g: THREE.BufferGeometry): Uint32Array {
  let w = welds.get(g);
  if (!w) {
    const p = g.getAttribute('position'); const ids = new Map<string, number>(); w = new Uint32Array(p.count);
    for (let i = 0; i < p.count; i++) { const k = `${Math.round(p.getX(i) * 1e5)},${Math.round(p.getY(i) * 1e5)},${Math.round(p.getZ(i) * 1e5)}`; let j = ids.get(k); if (j === undefined) { j = ids.size; ids.set(k, j); } w[i] = j; }
    welds.set(g, w);
  }
  return w;
}
/** 선수의 축 값을 적용한 새 형상. 위치(와 법선)만 새로 만들고 나머지는 원본과 공유한다 */
export function shaped(base: THREE.BufferGeometry, part: string, s: Shapes, values: Record<string, number>, relight: boolean): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(); g.setIndex(base.index); for (const [n, a] of Object.entries(base.attributes)) g.setAttribute(n, a);
  const pos = new Float32Array(base.getAttribute('position').array);
  for (const [axis, count, scale, at] of s.parts[part] ?? []) {
    const v = (values[s.axes[axis] as string] ?? 0) * scale; if (v === 0) continue;
    const idx = new Uint16Array(s.data, at, count), d = new Int16Array(s.data, at + count * 2, count * 3);
    for (let i = 0; i < count; i++) { const o = (idx[i] as number) * 3; for (let k = 0; k < 3; k++) pos[o + k] = (pos[o + k] as number) + (d[i * 3 + k] as number) * v; }
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  if (relight && base.index) {
    const w = weldOf(base), ix = base.index.array; const sum = new Float32Array(pos.length); const P = (i: number, k: number) => pos[i * 3 + k] as number;
    for (let i = 0; i < ix.length; i += 3) {
      const a = ix[i] as number, b = ix[i + 1] as number, c = ix[i + 2] as number;
      const ux = P(b, 0) - P(a, 0), uy = P(b, 1) - P(a, 1), uz = P(b, 2) - P(a, 2), vx = P(c, 0) - P(a, 0), vy = P(c, 1) - P(a, 1), vz = P(c, 2) - P(a, 2);
      const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx] as const;
      for (const q of [a, b, c]) { const o = (w[q] as number) * 3; for (let k = 0; k < 3; k++) sum[o + k] = (sum[o + k] as number) + (n[k] as number); }
    }
    const nor = new Float32Array(pos.length);
    for (let i = 0; i < w.length; i++) { const o = (w[i] as number) * 3; const x = sum[o] as number, y = sum[o + 1] as number, z = sum[o + 2] as number; const l = Math.hypot(x, y, z) || 1; nor[i * 3] = x / l; nor[i * 3 + 1] = y / l; nor[i * 3 + 2] = z / l; }
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  }
  return g;
}
/** 원본과 공유하는 버퍼는 남기고 이 선수의 것만 GPU 에서 지운다. 지운 뒤 다시 그려져도(StrictMode) 되도록 연결은 되돌려 놓는다 */
export function disposeShaped(g: THREE.BufferGeometry, base: THREE.BufferGeometry): void {
  const shared = Object.entries(g.attributes).filter(([n, a]) => base.attributes[n] === a); const index = g.index;
  for (const [n] of shared) g.deleteAttribute(n);
  g.setIndex(null); g.dispose();
  for (const [n, a] of shared) g.setAttribute(n, a);
  g.setIndex(index);
}
