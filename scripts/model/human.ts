import * as THREE from 'three';
import { Rng } from '@cv/shared';
import { cloneVert, noise, PMesh, type Vert } from './mesh';
import { loadBase, loadFitted, loadRig, loadTarget, type Target } from './makehuman';
import { BONES, mapBone, NAMES, type BoneName, type Joints } from './rig';
import { buildShapes } from './shapes';

export type Sex = 'M' | 'F';
/** 기준 신장(m, 신발 포함). 클라이언트가 선수 키에 맞춰 늘이고 줄인다 */
const HEIGHT = 1.9; const SOLE = 0.024;

/** 배구 선수 체형: 길고 마른 근육질 */
const macro = (s: 'male' | 'female', muscle: number, lean: number): [string, number][] => {
  const b = `${s}-young`;
  return [
    [`macrodetails/asian-${b}`, 0.8], [`macrodetails/caucasian-${b}`, 0.2],
    [`macrodetails/universal-${b}-maxmuscle-averageweight`, muscle], [`macrodetails/universal-${b}-averagemuscle-averageweight`, 1 - muscle - lean], [`macrodetails/universal-${b}-averagemuscle-minweight`, lean],
    [`macrodetails/height/${b}-averagemuscle-averageweight-maxheight`, 0.5], [`macrodetails/proportions/${b}-averagemuscle-averageweight-idealproportions`, 0.8],
  ];
};
/** 성별마다 쓰는 MakeHuman 머리 모양 */
export const MH_HAIR: Record<Sex, string[]> = { M: ['short01', 'short02', 'short04', 'afro01'], F: ['ponytail01', 'braid01', 'long01'] };
export interface Part { mesh: PMesh; color?: (v: Vert) => [number, number, number] }
export interface Human { joints: Joints; parts: Record<string, Part>; /** 겉으로 드러나는 피부의 UV 삼각형 */ skinUv: [number, number][][]; shapes: Map<string, Map<number, THREE.Vector3>> }

const w = (v: Vert, ...names: string[]) => names.reduce((s, n) => s + (v.w.get(n as BoneName) ?? 0) + (v.w.get(`${n}L` as BoneName) ?? 0) + (v.w.get(`${n}R` as BoneName) ?? 0), 0);
const smooth = THREE.MathUtils.smoothstep; const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export async function buildHuman(sex: Sex): Promise<Human> {
  const base = await loadBase(); const rig = await loadRig();
  const apply = (t: Target, k: number) => { for (const [i, d] of t) base.pos[i]?.addScaledVector(d, k); };
  for (const [n, k] of macro(sex === 'M' ? 'male' : 'female', sex === 'M' ? 0.34 : 0.26, sex === 'M' ? 0.34 : 0.3)) apply(await loadTarget(n), k);
  if (sex === 'F') apply(await loadTarget('breast/female-young-averagemuscle-averageweight-mincup-averagefirmness'), 0.55);

  const bodyF = base.groups.get('body') ?? [];
  let lo = Infinity, hi = -Infinity;
  for (const f of bodyF) for (const i of f.v) { const y = (base.pos[i] as THREE.Vector3).y; lo = Math.min(lo, y); hi = Math.max(hi, y); }
  const k = (HEIGHT - SOLE) / (hi - lo);
  const joints = {} as Joints;
  for (const n of NAMES) { const p = rig.joint(BONES[n][1], base.pos); joints[n] = V(p.x * k, (p.y - lo) * k + SOLE, p.z * k); }
  const weights = base.pos.map(() => new Map<BoneName, number>());
  for (const [b, list] of Object.entries(rig.weights)) { const t = mapBone(b); for (const [i, x] of list) weights[i]?.set(t, (weights[i]?.get(t) ?? 0) + x); }
  const verts: Vert[] = base.pos.map((p, i) => ({
    p: V(p.x * k, (p.y - lo) * k + SOLE, p.z * k), n: new THREE.Vector3(), w: (weights[i]?.size ? weights[i] : new Map([['head', 1]])) as Vert['w'], uv: [0, 0], src: i, b: new Map([[i, 1]]),
  }));
  const fan = (q: number[]) => q.slice(2).map((_, i) => [q[0], q[i + 1], q[i + 2]] as [number, number, number]);
  const tris = bodyF.flatMap((f) => fan(f.v));
  const whole = new PMesh(); whole.v = verts; whole.t = tris; whole.normals();
  const J = joints; const M = sex === 'M';

  // ── 부위 좌표 ──
  const along = (v: Vert, a: string, b: string) => {
    const s = v.p.x >= 0 ? 'L' : 'R'; const A = J[`${a}${s}` as BoneName], B = J[`${b}${s}` as BoneName]; const d = B.clone().sub(A);
    return v.p.clone().sub(A).dot(d) / d.lengthSq();
  };
  const armW = (v: Vert) => w(v, 'arm', 'fore', 'hand'); const legW = (v: Vert) => w(v, 'leg', 'shin', 'foot');
  const hemY = J.legL.y - (M ? 0.075 : 0.022);
  const collar = J.neck.y + 0.012;
  const sleeve = (v: Vert) => (armW(v) > 0.4 ? (M ? 0.6 : 0.42) - along(v, 'arm', 'fore') : 1);
  // 목둘레: 목 단면을 감싸는 타원 기둥 밖만 옷이 된다
  const nape = verts.filter((v) => (v.w.get('neck') ?? 0) > 0.5 && Math.abs(v.p.y - collar - 0.012) < 0.014);
  const mid = verts.filter((v) => v.src < 13380 && Math.abs(v.p.x) < 0.02 && Math.abs(v.p.y - collar - 0.012) < 0.02 && w(v, 'neck', 'chest', 'head') > 0.9);
  const nz = [Math.min(...mid.map((v) => v.p.z)), Math.max(...mid.map((v) => v.p.z))] as const; const nx = Math.max(...nape.map((v) => v.p.x)) + 0.014, nr = (nz[1] - nz[0]) / 2 + 0.013, nc = (nz[0] + nz[1]) / 2;
  const lean = (J.head.z - J.neck.z) / (J.head.y - J.neck.y);
  /** 목선이 이보다 아래로 파이지 않는다. 앞은 조금 낮고 뒤는 높다 */
  const neckLow = (v: Vert) => collar - 0.012 - 0.045 * smooth(v.p.z, nc - nr * 0.5, nc + nr) - v.p.y;
  const neckF = (v: Vert) => (v.p.y < collar - 0.12 || armW(v) > 0.4 ? 1 : Math.max(neckLow(v), Math.min(collar + 0.05 - v.p.y, (Math.hypot(v.p.x / nx, (v.p.z - nc - (v.p.y - collar) * lean) / nr) - 1) * nx)));
  const hem = (v: Vert) => (armW(v) > 0.4 ? 1 : v.p.y - hemY);
  const waist = J.hips.y + 0.035;
  const legCut = (v: Vert) => (M ? 0.5 : 0.3) - along(v, 'leg', 'shin');
  const notHead = (v: Vert) => w(v, 'head') < 0.5;

  /** 인체 표면에서 옷감을 떠서 주름 없이 펴고 몸에서 띄운다 */
  const cloth = (fs: ((v: Vert) => number)[], keep: (v: Vert) => boolean, iter: number, offset: (v: Vert) => number, drape?: (v: Vert) => void): PMesh => {
    const m = PMesh.from(verts, tris, (a, b, c) => keep(a) && keep(b) && keep(c));
    for (const f of fs) m.clip(f);
    m.normals();
    const at = m.v.map((v) => ({ p: v.p.clone(), n: v.n.clone() }));
    m.smooth(iter); m.normals();
    m.v.forEach((v, i) => {
      const b = at[i] as { p: THREE.Vector3; n: THREE.Vector3 }; const o = offset(v);
      v.p.addScaledVector(v.n, o);
      const d = v.p.clone().sub(b.p).dot(b.n); if (d < o * 0.75) v.p.addScaledVector(b.n, o * 0.75 - d);
      drape?.(v);
    });
    // 목둘레를 매끈한 곡선으로 (소매나 양말처럼 좁은 고리는 줄어들므로 제외)
    for (let i = 0; i < 12; i++) { const { border } = m.topology(); const next = [...border].filter(([k]) => { const v = m.v[k] as Vert; return v.p.y > collar - 0.1 && armW(v) < 0.4; }).map(([k, r]) => [k, r.reduce((s, j) => s.add((m.v[j] as Vert).p), V(0, 0, 0)).divideScalar(r.length)] as const); for (const [k, c] of next) (m.v[k] as Vert).p.lerp(c, 0.5); }
    return m.smooth(2, 0.4).normals();
  };
  const chestY = J.armL.y - 0.13;
  /** 허리 아래로 곧게 떨어지는 통. 허리선이 옷 위로 드러나지 않게 한다 */
  const boxy = (hx: number, hz: number, zc: number) => (v: Vert) => {
    if (armW(v) > 0.05) return;
    const t = smooth(v.p.y, hemY - 0.02, chestY); const a = smooth(chestY + 0.05 - v.p.y, 0, 0.14);
    const x = hx * (1 - 0.02 * t), z = hz * (1 - 0.04 * t); const r = Math.hypot(v.p.x / x, (v.p.z - zc) / z);
    if (r > 0.01 && r < 1) { const s = 1 + (1 / r - 1) * a * 0.85; v.p.x *= s; v.p.z = zc + (v.p.z - zc) * s; }
  };
  const jersey = cloth([sleeve, hem, neckF], (v) => notHead(v), M ? 34 : 44, (v) => 0.013 + 0.006 * smooth(chestY - v.p.y, 0, 0.3) + (armW(v) > 0.5 ? 0.004 : 0), M ? boxy(0.176, 0.124, J.spine.z + 0.03) : boxy(0.147, 0.116, J.spine.z + 0.04));
  // 앞판과 뒤판에 평면으로 그림을 입힌다. 텍스처 왼쪽 절반이 앞, 오른쪽 절반이 뒤
  const chart = (m: PMesh, y0: number, y1: number, half: number): PMesh => {
    const out = new PMesh(); const map = new Map<string, number>();
    const add = (i: number, back: boolean) => {
      const key = `${i},${back}`; let j = map.get(key);
      if (j === undefined) { const v = cloneVert(m.v[i] as Vert); v.uv = [back ? 0.75 - v.p.x / (half * 4) : 0.25 + v.p.x / (half * 4), (y1 - v.p.y) / (y1 - y0)]; j = out.v.push(v) - 1; map.set(key, j); }
      return j;
    };
    for (const tri of m.t) { const back = tri.reduce((s, i) => s + (m.v[i] as Vert).n.z, 0) < 0; out.t.push(tri.map((i) => add(i, back)) as [number, number, number]); }
    return out;
  };
  // 목둘레와 소매 끝의 배색 단: 옷 테두리에서 일정한 거리까지
  const band = (f: (v: Vert) => number, width: number): PMesh => {
    const edge = jersey.borderEdges().map(([x, y]) => [jersey.v[x] as Vert, jersey.v[y] as Vert] as const).filter(([x, y]) => f(x) < 0.03 && f(y) < 0.03).map(([x, y]) => new THREE.Line3(x.p, y.p));
    const q = V(0, 0, 0); const dist = (v: Vert) => edge.reduce((m, l) => Math.min(m, l.closestPointToPoint(v.p, true, q).distanceTo(v.p)), 1);
    const c = new PMesh(); c.v = jersey.v.map(cloneVert); c.t = jersey.t.map((x) => [...x]);
    return c.clip((v) => width * 3 - dist(v)).subdivide().clip((v) => width - dist(v)).each((v) => v.p.addScaledVector(v.n, 0.0024));
  };
  const trim = band((v) => (armW(v) > 0.4 ? sleeve(v) * 0.3 : 1), 0.015).merge(band((v) => (v.p.y > collar - 0.1 && armW(v) < 0.4 ? 0 : 1), 0.017)).extend(0.003).hem(0.016);
  const jerseyOut = chart(jersey, 0.9, 1.66, 0.5).hem(0.008);
  const legSpread = (v: Vert) => (legW(v) > 0.3 ? smooth(along(v, 'leg', 'shin'), 0, 0.5) : 0);
  const shorts = cloth([(v) => waist - v.p.y, legCut], (v) => armW(v) < 0.1 && notHead(v), M ? 10 : 5, (v) => (M ? 0.008 + 0.022 * legSpread(v) : 0.006 + 0.004 * legSpread(v)));
  const shortsOut = chart(shorts, 0.7, 1.16, 0.3).hem(0.012);

  // 보호대, 양말, 신발
  const knee = (v: Vert) => 0.155 - Math.abs(along(v, 'leg', 'shin') - 1.0);
  const kneeKeep = (v: Vert) => legW(v) > 0.9 && w(v, 'foot') < 0.1;
  const pads = cloth([knee], kneeKeep, 3, (v) => 0.007 + 0.008 * Math.max(0, v.n.z) * smooth(knee(v), 0, 0.09)).hem(0.008);
  const sockTop = M ? 0.5 : 0.42;
  const socks = cloth([(v) => along(v, 'shin', 'foot') - (1 - sockTop), (v) => (w(v, 'foot') > 0.6 ? v.p.y - 0.055 : 1)], (v) => legW(v) > 0.9 && w(v, 'leg') < 0.3, 2, () => 0.0058).hem(0.006);
  const shoes = new PMesh(); for (const s of ['L', 'R'] as const) shoes.merge(shoe(verts, J, s));
  const gear = new PMesh().merge(tag(pads, 1)).merge(tag(socks, 2)).merge(shoes);
  const sleeveR = cloth([(v) => 0.92 - along(v, 'fore', 'hand'), (v) => along(v, 'arm', 'fore') - 0.72], (v) => v.p.x < 0 && armW(v) > 0.9 && w(v, 'hand') < 0.5, 1, () => 0.0045).hem(0.004);

  // 심판용 긴바지
  const pants = cloth([(v) => waist - v.p.y, (v) => 0.97 - along(v, 'shin', 'foot')], (v) => armW(v) < 0.1 && notHead(v) && w(v, 'foot') < 0.9, 12, (v) => 0.008 + 0.018 * legSpread(v)).hem(0.01);

  // ── 피부: 옷에 가려지는 면은 뺀다 ──
  const covered = (v: Vert) => {
    if (w(v, 'head') > 0.5) return false;
    const top = Math.min(sleeve(v) * 0.3, armW(v) > 0.4 ? 1 : v.p.y - hemY, neckF(v)) > 0.045;
    const low = v.p.y < waist - 0.02 && armW(v) < 0.1 && legCut(v) * 0.48 > 0.03;
    const foot = legW(v) > 0.9 && along(v, 'shin', 'foot') > 1 - sockTop + 0.05;
    return top || low || foot || (kneeKeep(v) && knee(v) > 0.05);
  };
  const skin = new PMesh(); const seen = new Map<string, number>(); const skinUv: [number, number][][] = [];
  for (const f of bodyF) {
    const uv = f.t.map((i) => base.uv[i] as [number, number]);
    for (const [a, b, c] of fan([0, 1, 2, 3].slice(0, f.v.length))) {
      const id = [a, b, c].map((i) => f.v[i] as number) as [number, number, number];
      if (id.every((i) => covered(verts[i] as Vert))) continue;
      skinUv.push([uv[a], uv[b], uv[c]] as [number, number][]);
      skin.t.push([a, b, c].map((i) => {
        const key = `${f.v[i]},${f.t[i]}`; let j = seen.get(key);
        if (j === undefined) { const v = cloneVert(verts[f.v[i] as number] as Vert); v.uv = uv[i] as [number, number]; j = skin.v.push(v) - 1; seen.set(key, j); }
        return j;
      }) as [number, number, number]);
    }
  }

  // ── 눈: 원본 안구에 시선 방향으로 홍채를 비춘다 ──
  const eyes = new PMesh(); let eye = V(0, 0, 0);
  for (const s of ['l', 'r']) {
    const fs = base.groups.get(`helper-${s}-eye`) ?? []; const ids = [...new Set(fs.flatMap((f) => f.v))]; const box = new THREE.Box3().setFromPoints(ids.map((i) => (verts[i] as Vert).p));
    const c = box.getCenter(V(0, 0, 0)); const r = (box.max.x - box.min.x) / 2;
    if (s === 'l') eye = c;
    const m = PMesh.from(verts, fs.flatMap((f) => fan(f.v)), () => true).normals();
    m.each((v) => { v.uv = v.p.z < c.z ? [0.01, 0.01] : [0.5 + (v.p.x - c.x) / (2.1 * r), 0.5 - (v.p.y - c.y) / (2.1 * r)]; v.w = new Map([['head', 1]]); });
    eyes.merge(m);
  }
  // ── MakeHuman 의 머리카락, 눈썹, 속눈썹: 얼굴 정점에 붙어 얼굴형을 따라간다 ──
  const fitted = async (kind: 'hair' | 'eyebrows' | 'eyelashes', name: string, uvAt = (u: [number, number]): [number, number] => u, lift = 0): Promise<PMesh> => {
    const f = await loadFitted(kind, name); const m = new PMesh(); const map = new Map<string, number>();
    const s = V(1, 1, 1); for (const c of f.scale) s[c.axis] = Math.abs((base.pos[c.a] as THREE.Vector3)[c.axis] - (base.pos[c.b] as THREE.Vector3)[c.axis]) / c.size;
    const at = f.verts.map(({ bind, off }) => { const p = off.clone().multiply(s); for (const [i, x] of bind) p.addScaledVector(base.pos[i] as THREE.Vector3, x); return V(p.x * k, (p.y - lo) * k + SOLE, p.z * k + lift); });
    for (const face of f.faces) for (const tri of fan(face.v.map((_, i) => i))) m.t.push(tri.map((c) => {
      const vi = face.v[c] as number, ti = face.t[c] as number; const key = `${vi},${ti}`; let j = map.get(key);
      if (j === undefined) { j = m.v.push({ p: (at[vi] as THREE.Vector3).clone(), n: new THREE.Vector3(), w: new Map([['head', 1]]), uv: uvAt(f.uv[ti] as [number, number]), src: vi, b: new Map(f.verts[vi]?.bind) }) - 1; map.set(key, j); }
      return j;
    }) as [number, number, number]);
    // UV 이음매에서도 음영이 끊기지 않게 원래 정점 단위로 법선을 합친다
    m.normals(); const sum = new Map<number, THREE.Vector3>(); for (const v of m.v) sum.set(v.src, (sum.get(v.src) ?? V(0, 0, 0)).add(v.n)); for (const v of m.v) v.n.copy(sum.get(v.src) as THREE.Vector3).normalize();
    return m;
  };
  const face: Record<string, Part> = { lashes: { mesh: await fitted('eyelashes', sex === 'M' ? 'eyelashes04' : 'eyelashes01') } };
  const hair = buildHair(M, verts, tris, eye);
  if (!M) for (const n of Object.keys(hair)) { face[`bangs_${n}`] = { mesh: hair[n] as PMesh }; delete hair[n]; }
  for (const n of MH_HAIR[sex]) hair[n] = await fitted('hair', n);
  if (!M) {
    const pony = hair.ponytail01 as PMesh; const knot = V(0, 1.835, -0.088);
    // 같은 앞머리에 묶음만 다르게: 꼬리를 떼고 쪽머리를 붙인다
    hair.updo = PMesh.from(pony.v, pony.t, (...t) => t.every((v) => v.p.z > -0.074 && v.p.y > 1.74 + Math.max(0, -v.p.z - 0.03)));
    hair.knot = bun(knot, hair.updo);
    pony.each((v) => { const x = Math.max(smooth(-0.062 - v.p.z, 0, 0.03), v.p.z < -0.03 ? smooth(1.76 - v.p.y, 0, 0.03) : 0); v.w = new Map<BoneName, number>([['tail', x], ['head', 1 - x]]); });
    hair.braid01?.each((v) => { const x = 0.6 * smooth(1.7 - v.p.y, 0, 0.35); v.w = new Map<BoneName, number>([['tail', x], ['head', 1 - x]]); });
    // 긴 생머리는 목덜미에서 모아 낮게 묶는다
    hair.long01?.each((v) => {
      const g = smooth(eye.y - 0.005 - v.p.y, 0, 0.1); const loose = 1 + 0.5 * smooth(eye.y - 0.14 - v.p.y, 0, 0.12); const back = -0.052 - 0.028 * smooth(eye.y - 0.1 - v.p.y, 0, 0.12);
      v.p.x += (v.p.x * 0.2 * loose - v.p.x) * g; v.p.z += (back + (v.p.z - 0.02) * 0.16 * loose - v.p.z) * g;
      const x = 0.7 * smooth(eye.y - 0.1 - v.p.y, 0, 0.3); v.w = new Map<BoneName, number>([['tail', x], ['head', 1 - x]]);
    }).normals();
    joints.tail.copy(knot);
  }
  // 눈썹 12종을 4x3 한 장에 모아 쓴다
  for (let i = 0; i < 12; i++) face[`brow_${i}`] = { mesh: await fitted('eyebrows', `eyebrow${String(i + 1).padStart(3, '0')}`, ([u, v]) => [((i % 4) + u) / 4, (Math.floor(i / 4) + v) / 3], 0.0006) };
  return {
    joints, skinUv, shapes: await buildShapes(sex, verts.length, k, (i) => Math.min(1, (weights[i]?.get('head') ?? 0) + 0.5 * (weights[i]?.get('neck') ?? 0))),
    parts: {
      ...face,
      skin: { mesh: skin }, eyes: { mesh: eyes }, jersey: { mesh: jerseyOut }, trim: { mesh: trim }, shorts: { mesh: shortsOut },
      gear: { mesh: gear, color: (v) => GEAR[v.src] ?? [1, 1, 1] }, sleeve: { mesh: sleeveR }, pants: { mesh: pants }, ...Object.fromEntries(Object.entries(hair).map(([n, mesh]) => [`hair_${n}`, { mesh }])),
    },
  };
}
const tag = (m: PMesh, id: number): PMesh => m.each((v) => { v.src = id; v.uv = [id, 0]; });
/** 보호대, 양말, 갑피, 밑창, 무늬, 끈 */
const GEAR: Record<number, [number, number, number]> = { 1: [0.018, 0.02, 0.026], 2: [0.86, 0.87, 0.9], 3: [0.84, 0.86, 0.9], 4: [0.62, 0.25, 0.1], 5: [0.03, 0.06, 0.2], 6: [0.35, 0.37, 0.42], 7: [0.9, 0.9, 0.92] };

const lut = (t: [number, number][], u: number): number => {
  for (let i = 1; i < t.length; i++) { const a = t[i - 1] as [number, number], b = t[i] as [number, number]; if (u <= b[0]) { const f = (u - a[0]) / (b[0] - a[0]); return a[1] + (b[1] - a[1]) * f * f * (3 - 2 * f); } }
  return (t[t.length - 1] as [number, number])[1];
};
function shoe(verts: readonly Vert[], J: Joints, s: 'L' | 'R'): PMesh {
  const foot = verts.filter((v) => (v.w.get(`foot${s}`) ?? 0) > 0.6); const A = J[`foot${s}`];
  const toe = foot.filter((v) => v.p.z > A.z + 0.1).reduce((c, v) => c.add(v.p), V(0, 0, 0)).divideScalar(foot.filter((v) => v.p.z > A.z + 0.1).length);
  const dir = V(toe.x - A.x, 0, toe.z - A.z).normalize(); const side = V(dir.z, 0, -dir.x);
  let back = 0, front = 0, half = 0;
  for (const v of foot) { const d = v.p.clone().sub(A); back = Math.min(back, d.dot(dir)); front = Math.max(front, d.dot(dir)); if (d.dot(dir) > 0) half = Math.max(half, Math.abs(d.dot(side))); }
  back -= 0.012; front += 0.014; half += 0.004;
  const width: [number, number][] = [[0, 0.3], [0.05, 0.66], [0.16, 0.8], [0.4, 0.8], [0.7, 1], [0.86, 0.88], [0.96, 0.55], [1, 0.18]];
  const top: [number, number][] = [[0, 0.075], [0.06, 0.128], [0.24, 0.118], [0.4, 0.113], [0.62, 0.082], [0.85, 0.058], [0.96, 0.044], [1, 0.03]];
  let m = new PMesh(); const wt = new Map<BoneName, number>([[`foot${s}`, 1]]);
  const grid = (rows: number, cols: number, at: (u: number, a: number) => { p: THREE.Vector3; id: number }) => {
    const o = m.v.length;
    for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) { const q = at(i / rows, j / cols); m.v.push({ p: q.p, n: new THREE.Vector3(), w: wt, uv: [q.id, 0], src: q.id, b: NONE }); }
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) { const a = o + i * (cols + 1) + j, b = a + cols + 1; m.t.push([a, a + 1, b], [a + 1, b + 1, b]); }
  };
  const place = (u: number, x: number, y: number) => V(A.x, y, A.z).addScaledVector(dir, back + (front - back) * u).addScaledVector(side, x);
  grid(20, 16, (u, a) => {
    const t = a * Math.PI; const e = 0.62; const c = Math.cos(t), sn = Math.sin(t); const hw = half * lut(width, u) * (1 - 0.1 * sn);
    const x = -Math.sign(c) * Math.abs(c) ** e * hw; const y = 0.024 + (lut(top, u) - 0.024) * Math.abs(sn) ** 0.75;
    const lace = u > 0.4 && u < 0.66 && Math.abs(a - 0.5) < 0.13; const stripe = Math.abs(u - 0.5 - (a < 0.5 ? a : 1 - a) * 0.5) < 0.06 && Math.abs(a - 0.5) > 0.16;
    return { p: place(u, x, y), id: lace ? (Math.round(u * 20) % 2 ? 6 : 7) : stripe ? 5 : u < 0.07 ? 5 : 3 };
  });
  const upper = orient(m).normals(); m = new PMesh();
  grid(18, 8, (u, a) => {
    // 밑창: 옆면을 감고 바닥을 막는다
    const hw = u <= 0 || u >= 1 ? 0 : half * lut(width, u) + 0.004; const seq = [[-1, 0.034], [-1.02, 0.026], [-1.03, 0.012], [-0.97, 0.001], [0, 0], [0.97, 0.001], [1.03, 0.012], [1.02, 0.026], [1, 0.034]] as const;
    const f = a * (seq.length - 1); const i = Math.min(seq.length - 2, Math.floor(f)); const A0 = seq[i] as readonly [number, number], B0 = seq[i + 1] as readonly [number, number]; const t = f - i;
    return { p: place(u * 1.02 - 0.01, -(A0[0] + (B0[0] - A0[0]) * t) * -hw, A0[1] + (B0[1] - A0[1]) * t + 0.012 * smooth(u, 0.85, 1)), id: a > 0.2 && a < 0.8 ? 4 : 7 };
  });
  const sole = orient(m).normals();
  return upper.merge(sole);
}
/** 바깥을 향하도록 면 방향을 맞춘다 (볼록에 가까운 부품용) */
function orient(m: PMesh): PMesh {
  m.t = m.t.filter(([a, b, c]) => { const A = (m.v[a] as Vert).p; return (m.v[b] as Vert).p.clone().sub(A).cross((m.v[c] as Vert).p.clone().sub(A)).lengthSq() > 1e-14; });
  const c = m.v.reduce((s, v) => s.add(v.p), V(0, 0, 0)).divideScalar(m.v.length);
  let sum = 0;
  for (const [a, b, d] of m.t) { const A = (m.v[a] as Vert).p; sum += (m.v[b] as Vert).p.clone().sub(A).cross((m.v[d] as Vert).p.clone().sub(A)).dot(A.clone().sub(c)); }
  if (sum < 0) m.t = m.t.map(([a, b, d]) => [a, d, b]);
  return m;
}

// ───────────────────────── 머리카락 ─────────────────────────
type Bind = Vert['b'];
const NONE: Bind = new Map();
type Style = { len: (v: { top: number; front: number; side: number }) => number; clump: number; flow: (d: THREE.Vector3, top: number) => THREE.Vector3; cards: number; cardLen: number; cardLift: number; fringe: number; /** 두피를 덮지 않고 앞머리만 만든다 */ bangs?: 'thin' | 'curtain' | 'wisps' };
function buildHair(men: boolean, verts: readonly Vert[], tris: PMesh['t'], eye: THREE.Vector3): Record<string, PMesh> {
  const head = verts.filter((v) => (v.w.get('head') ?? 0) > 0.9 && v.src < 13380); const crownY = Math.max(...head.map((v) => v.p.y));
  const zs = head.filter((v) => v.p.y > eye.y).map((v) => v.p.z); const zc = (Math.min(...zs) + Math.max(...zs)) / 2 - 0.004; const rz = (Math.max(...zs) - Math.min(...zs)) / 2;
  const C = V(0, eye.y + 0.02, zc);
  const line: [number, number][] = [[0, 0.068], [0.5, 0.068], [0.85, 0.05], [1.12, 0.012], [1.32, -0.018], [1.5, 0.026], [1.8, 0.024], [2.05, -0.03], [2.5, -0.062], [3.15, -0.07]];
  const az = (p: THREE.Vector3) => Math.abs(Math.atan2(p.x, p.z - zc));
  const scalp = () => PMesh.from(verts, tris, (...t) => t.every((v) => (v.w.get('head') ?? 0) > 0.5 && v.p.y > eye.y - 0.09 && v.p.z < eye.z + 0.03))
    .clip((v) => v.p.y - (eye.y + lut(line, az(v.p)) + 0.0025 * noise(v.p.x * 260, v.p.z * 260, v.p.y * 90))).subdivide();
  const info = (p: THREE.Vector3) => ({ top: smooth(p.y, eye.y + 0.035, crownY - 0.02), front: smooth(p.z, zc, zc + rz), side: smooth(Math.abs(p.x), 0.04, 0.075) });
  const zig = (x: number) => { const f = Math.abs(((x % 2) + 2) % 2 - 1); return 0.02 + 0.44 * f; };

  const only = { len: () => 0.004, clump: 0, flow: () => V(0, 0, 1), cards: 0, cardLen: 0, cardLift: 0, fringe: 0 };
  const styles: Record<string, Style> = !men ? { thin: { ...only, bangs: 'thin' }, curtain: { ...only, bangs: 'curtain' }, wisps: { ...only, bangs: 'wisps' } } : {
    crop: { len: (i) => 0.0035 + 0.02 * i.top ** 1.3 + 0.007 * i.top * i.front, clump: 0.5, flow: (d) => V(d.x * 0.4, 0.35, 0.8), cards: 380, cardLen: 0.03, cardLift: 0.34, fringe: 0 },
    fringe: { len: (i) => 0.006 + 0.021 * i.top, clump: 0.45, flow: (d) => V(d.x * 0.7 + 0.12, -0.15, 0.85), cards: 330, cardLen: 0.056, cardLift: 0.32, fringe: 1 },
    swept: { len: (i) => 0.0045 + 0.027 * i.top + 0.008 * i.top * i.front, clump: 0.55, flow: () => V(-0.8, 0.1, 0.25), cards: 420, cardLen: 0.045, cardLift: 0.2, fringe: 0 },
    buzz: { len: (i) => 0.003 + 0.004 * i.top, clump: 0.12, flow: (d) => V(d.x * 0.5, -0.1, 0.9), cards: 520, cardLen: 0.012, cardLift: 0.25, fringe: 0 },
  };
  const out: Record<string, PMesh> = {};
  for (const [name, st] of Object.entries(styles)) {
    const rng = new Rng(name.length * 97 + 3);
    const cap = scalp(); const root = cap.v.map((v) => ({ p: v.p.clone(), n: v.n.clone() }));
    const edge = new Set(cap.topology().border.keys());
    cap.each((v, i) => {
      const d = v.p.clone().sub(C); const inf = info(v.p); const L = st.len(inf) * (0.25 + 0.75 * smooth(v.p.y - eye.y - lut(line, az(v.p)), 0, 0.022));
      const u = Math.atan2(d.x, d.z + 0.05) * 7, along = Math.acos(THREE.MathUtils.clamp(d.y / d.length(), -1, 1)) * 0.55;
      const ridge = 1 - Math.abs(noise(u * 0.8, along * 2.2, name.length)) * 2 * st.clump - 0.5 * st.clump * Math.max(0, noise(v.p.x * 60, v.p.z * 60, 7));
      const fl = st.flow(d, inf.top);
      const k = edge.has(i) ? 0.12 : 1;
      v.p.addScaledVector(v.n, 0.0012 + L * k * Math.max(0.25, ridge)).addScaledVector(fl.addScaledVector(v.n, -fl.dot(v.n)), L * 0.55 * k);
      v.uv = [zig(u / 3.2), edge.has(i) ? 0.995 : THREE.MathUtils.clamp(along, 0.02, 0.86)]; v.w = new Map([['head', 1]]);
    });
    cap.smooth(1, 0.25).normals();
    const m = new PMesh(); if (!st.bangs) m.merge(cap);
    const near = (p: THREE.Vector3): Bind => cap.v.reduce((a, v) => (v.p.distanceToSquared(p) < a.p.distanceToSquared(p) ? v : a)).b;
    /** 머리카락 다발 한 장. 두피 밖으로 밀어내며 휘어진다 */
    const card = (p0: THREE.Vector3, n0: THREE.Vector3, dir: THREE.Vector3, len: number, width: number, lift: number, sag: number, morph: Bind, bone: BoneName, seg = 4) => {
      const p = p0.clone(); const d = dir.clone().normalize(); const o = m.v.length; const variant = Math.floor(rng.next() * 4);
      for (let i = 0; i <= seg; i++) {
        const t = i / seg; const across = d.clone().cross(n0).normalize(); const half = width * (1 - 0.55 * t * t) / 2;
        for (const s of [-1, 1]) m.v.push({ p: p.clone().addScaledVector(across, s * half), n: n0.clone().addScaledVector(across, s * 0.35).normalize(), w: new Map([[bone, 1]]), uv: [0.5 + (variant + 0.06 + (s + 1) * 0.44) / 8, 0.03 + 0.94 * t], src: 0, b: morph });
        d.addScaledVector(n0, i === 0 ? lift : 0).add(V(0, -sag / seg, 0)).normalize();
        p.addScaledVector(d, len / seg);
        if (bone === 'head') { const e = p.clone().sub(C); const q = Math.hypot(e.x / 0.077, e.y / (crownY - C.y + 0.004), e.z / (rz + 0.004)); if (q < 1.06) p.copy(C).addScaledVector(e, 1.06 / q); }
      }
      for (let i = 0; i < seg; i++) { const a = o + i * 2; m.t.push([a, a + 1, a + 2], [a + 1, a + 3, a + 2]); }
    };
    for (let i = 0; i < st.cards; i++) {
      const k = Math.floor(rng.next() * cap.v.length); const c = cap.v[k] as Vert, r0 = root[k] as { p: THREE.Vector3; n: THREE.Vector3 }; const inf = info(r0.p);
      if ((name === 'crop' || name === 'swept') && inf.front > 0.72 && r0.p.y < eye.y + 0.1) continue; // 이마로 삐져나오는 다발
      if (name !== 'buzz' && (inf.top < 0.3 || rng.next() > inf.top * 1.2)) continue;
      if (name === 'buzz' && az(r0.p) > 1.05 && az(r0.p) < 2.1 && inf.top < 0.2) continue;
      const d = r0.p.clone().sub(C); const f = st.flow(d, inf.top).clone(); f.addScaledVector(r0.n, -f.dot(r0.n)).normalize().add(V(rng.gauss() * 0.14, rng.gauss() * 0.1, rng.gauss() * 0.14));
      card(r0.p.clone().lerp(c.p, 0.9), r0.n, f, st.cardLen * rng.range(0.7, 1.25), rng.range(0.009, 0.017), st.cardLift * rng.range(0.6, 1.2), st.fringe * 1.1, c.b, 'head');
    }
    if (st.fringe) for (let i = 0; i < 46; i++) {
      // 이마로 내려오는 앞머리
      const a = (i / 45 - 0.5) * 1.75 + rng.gauss() * 0.03; const p = V(Math.sin(a) * 0.066, eye.y + 0.083 + rng.next() * 0.02, zc + Math.cos(a) * (rz - 0.012));
      const n = V(Math.sin(a), 0.35, Math.cos(a)).normalize(); card(p, n, V(Math.sin(a) * 0.5 + 0.12, 0.1, Math.cos(a)), rng.range(0.05, 0.068), 0.016, 0.1, 2.6, near(p), 'head', 5);
    }
    if (st.bangs) {
      const strand = (a: number, up: number, dir: THREE.Vector3, len: number, width: number, sag: number) => {
        const p = V(Math.sin(a) * 0.069, eye.y + up, zc + Math.cos(a) * (rz - 0.006)); card(p, V(Math.sin(a), 0.3, Math.cos(a)).normalize(), dir, len, width, 0.12, sag, near(p), 'head', 6);
      };
      if (st.bangs === 'thin') for (let i = 0; i < 30; i++) { const a = (i / 29 - 0.5) * 1.8 + rng.gauss() * 0.03; strand(a, 0.078 + rng.next() * 0.014, V(Math.sin(a) * 0.5 + rng.gauss() * 0.12, 0, Math.cos(a)), rng.range(0.062, 0.088), 0.012, 2.5); }
      if (st.bangs === 'curtain') for (const s of [-1, 1]) for (let i = 0; i < 24; i++) { const a = s * (0.04 + rng.next() * 0.75); strand(a, 0.082 + rng.next() * 0.012, V(s * 0.6, -0.05, 0.6), rng.range(0.08, 0.115), 0.013, 2.6); }
      for (const s of [-1, 1]) for (let i = 0; i < 5; i++) strand(s * (1.05 + rng.next() * 0.25), 0.045 + rng.next() * 0.02, V(s * 0.12, -0.8, 0.3), rng.range(0.06, 0.1), 0.012, 2.6);
    }
    out[name] = m;
  }
  return out;
}
const push = (m: PMesh, p: THREE.Vector3, n: THREE.Vector3, uv: [number, number], morph: Bind) => m.v.push({ p, n, w: new Map([['tail', 1]]), uv, src: 0, b: morph }) - 1;
function bun(at: THREE.Vector3, cap: PMesh): PMesh {
  const m = new PMesh(); const b = cap.v.reduce((a, v) => (v.p.distanceToSquared(at) < a.p.distanceToSquared(at) ? v : a)).b; const back = V(0, 0.35, -1).normalize();
  ring(m, at.clone().addScaledVector(back, -0.012), back, 0.02, 0.008, b); blob(m, at.clone().addScaledVector(back, 0.014), 0.036, b, 0.02);
  return m;
}
function blob(m: PMesh, c: THREE.Vector3, r: number, morph: Bind, bump: number): void {
  const o = m.v.length; const R = 10, S = 16;
  for (let i = 0; i <= R; i++) for (let j = 0; j <= S; j++) { const t = (i / R) * Math.PI, a = (j / S) * Math.PI * 2; const n = V(Math.sin(t) * Math.cos(a), Math.sin(t) * Math.sin(a), Math.cos(t)); push(m, c.clone().addScaledVector(n, r * (1 + bump * 5 * Math.sin(a * 3 + t * 5) * 0.5) * (i === 0 || i === R ? 0.92 : 1)), n, [0.02 + 0.44 * Math.abs((j / S) * 2 - 1), i / R], morph); }
  for (let i = 0; i < R; i++) for (let j = 0; j < S; j++) { const a = o + i * (S + 1) + j, b = a + S + 1; m.t.push([a, b, a + 1], [a + 1, b, b + 1]); }
}
function ring(m: PMesh, c: THREE.Vector3, axis: THREE.Vector3, R: number, r: number, morph: Bind): void {
  const o = m.v.length; const x = V(1, 0, 0), y = axis.clone().cross(x).normalize(); const S = 16, T = 8;
  for (let i = 0; i <= S; i++) for (let j = 0; j <= T; j++) { const a = (i / S) * Math.PI * 2, b = (j / T) * Math.PI * 2; const d = x.clone().multiplyScalar(Math.cos(a)).addScaledVector(y, Math.sin(a)); const n = d.clone().multiplyScalar(Math.cos(b)).addScaledVector(axis, Math.sin(b)); push(m, c.clone().addScaledVector(d, R).addScaledVector(n, r), n, [0.485, 0.5], morph); }
  for (let i = 0; i < S; i++) for (let j = 0; j < T; j++) { const a = o + i * (T + 1) + j, b = a + T + 1; m.t.push([a, a + 1, b], [a + 1, b + 1, b]); }
}
