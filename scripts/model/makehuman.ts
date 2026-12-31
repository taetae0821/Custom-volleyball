import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import * as THREE from 'three';

/** MakeHuman 의 CC0 자산(메시, 변형, 뼈 가중치)만 고정 버전으로 받는다. AGPL 인 프로그램 코드는 쓰지 않는다. */
const SHA = 'a8bc2d54ff0ac92e78ff71431b1023eda42bf482';
const DIR = '.tools/makehuman';
async function load(path: string): Promise<string> {
  const f = `${DIR}/${path}`;
  if (!existsSync(f)) {
    const r = await fetch(`https://raw.githubusercontent.com/makehumancommunity/makehuman/${SHA}/makehuman/data/${path}`);
    if (!r.ok) throw new Error(`${path} 다운로드 실패 (${r.status})`);
    mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, await r.text());
  }
  return readFileSync(f, 'utf8');
}
export interface BaseMesh { pos: THREE.Vector3[]; uv: [number, number][]; groups: Map<string, { v: number[]; t: number[] }[]> }
export async function loadBase(): Promise<BaseMesh> {
  const pos: THREE.Vector3[] = []; const uv: [number, number][] = []; const groups: BaseMesh['groups'] = new Map();
  let cur: { v: number[]; t: number[] }[] = [];
  for (const line of (await load('3dobjs/base.obj')).split('\n')) {
    const p = line.trim().split(/\s+/);
    if (p[0] === 'v') pos.push(new THREE.Vector3(Number(p[1]), Number(p[2]), Number(p[3])));
    else if (p[0] === 'vt') uv.push([Number(p[1]), 1 - Number(p[2])]);
    else if (p[0] === 'g') { const n = p[1] as string; cur = groups.get(n) ?? []; groups.set(n, cur); }
    else if (p[0] === 'f') cur.push({ v: p.slice(1).map((x) => Number(x.split('/')[0]) - 1), t: p.slice(1).map((x) => Number(x.split('/')[1]) - 1) });
  }
  return { pos, uv, groups };
}
export type Target = Map<number, THREE.Vector3>;
export async function loadTarget(name: string): Promise<Target> {
  const t: Target = new Map();
  for (const line of (await load(`targets/${name}.target`)).split('\n')) {
    if (!line || line.startsWith('#')) continue;
    const [i, x, y, z] = line.trim().split(/\s+/).map(Number) as [number, number, number, number];
    t.set(i, new THREE.Vector3(x, y, z));
  }
  return t;
}
export async function loadRig(): Promise<{ joint: (bone: string, pos: THREE.Vector3[]) => THREE.Vector3; weights: Record<string, [number, number][]> }> {
  const skel = JSON.parse(await load('rigs/default.mhskel')) as { bones: Record<string, { head: string }>; joints: Record<string, number[]> };
  const { weights } = JSON.parse(await load('rigs/default_weights.mhw')) as { weights: Record<string, [number, number][]> };
  return {
    weights,
    joint: (bone, pos) => {
      const ids = skel.joints[skel.bones[bone]?.head ?? ''] ?? [];
      return ids.reduce((s, i) => s.add(pos[i] as THREE.Vector3), new THREE.Vector3()).divideScalar(ids.length);
    },
  };
}
