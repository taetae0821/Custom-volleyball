import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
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

// ── 공식 시스템 자산 묶음(CC0): 사진 기반 피부, 머리카락, 눈썹, 속눈썹 ──
const PACK = 'http://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip';
const PACK_SHA256 = 'b542127a8e25547c7c29c19f2d1d2adb9a664c80396ecd694095dbc8028a0107';
let unpacked: Promise<string> | null = null;
/** 묶음(약 280MB)을 한 번만 받아 내용이 고정된 버전과 같은지 확인하고 필요한 폴더만 푼다 */
export function assetDir(): Promise<string> {
  return (unpacked ??= (async () => {
    const zip = `${DIR}/system_assets_cc0.zip`, out = `${DIR}/assets`;
    if (existsSync(`${out}/.done`)) return out;
    if (!existsSync(zip)) {
      console.log('MakeHuman CC0 자산 묶음(약 280MB)을 받는 중입니다…');
      const r = await fetch(PACK); if (!r.ok) throw new Error(`자산 묶음 다운로드 실패 (${r.status})`);
      mkdirSync(DIR, { recursive: true }); writeFileSync(zip, Buffer.from(await r.arrayBuffer()));
    }
    if (createHash('sha256').update(readFileSync(zip)).digest('hex') !== PACK_SHA256) throw new Error(`${zip} 의 내용이 예상과 다릅니다. 파일을 지우고 다시 실행하세요.`);
    mkdirSync(out, { recursive: true });
    execFileSync('unzip', ['-qo', zip, 'skins/*', 'hair/*', 'eyebrows/*', 'eyelashes/*', '-d', out]);
    writeFileSync(`${out}/.done`, '');
    return out;
  })());
}
/** 인체 정점 세 개에 붙어 따라다니는 부품(머리카락 등) */
export interface Fitted { verts: { bind: [number, number][]; off: THREE.Vector3 }[]; scale: { axis: 'x' | 'y' | 'z'; a: number; b: number; size: number }[]; uv: [number, number][]; faces: { v: number[]; t: number[] }[] }
export async function loadFitted(kind: 'hair' | 'eyebrows' | 'eyelashes', name: string): Promise<Fitted> {
  const base = `${await assetDir()}/${kind}/${name}/${name}`; const out: Fitted = { verts: [], scale: [], uv: [], faces: [] }; let on = false;
  for (const line of readFileSync(`${base}.mhclo`, 'utf8').split('\n')) {
    const p = line.trim().split(/\s+/);
    const s = /^([xyz])_scale$/.exec(p[0] ?? '');
    if (s) out.scale.push({ axis: s[1] as 'x' | 'y' | 'z', a: Number(p[1]), b: Number(p[2]), size: Number(p[3]) });
    else if (p[0] === 'verts') on = true;
    else if (on && p.length === 1 && /^\d+$/.test(p[0] ?? '')) out.verts.push({ bind: [[Number(p[0]), 1]], off: new THREE.Vector3() });
    else if (on && p.length >= 9 && /^\d+$/.test(p[0] ?? '')) out.verts.push({ bind: [0, 1, 2].map((i) => [Number(p[i]), Number(p[i + 3])] as [number, number]), off: new THREE.Vector3(Number(p[6]), Number(p[7]), Number(p[8])) });
    else if (on && p[0] === 'delete_verts') break;
  }
  for (const line of readFileSync(`${base}.obj`, 'utf8').split('\n')) {
    const p = line.trim().split(/\s+/);
    if (p[0] === 'vt') out.uv.push([Number(p[1]), 1 - Number(p[2])]);
    else if (p[0] === 'f') out.faces.push({ v: p.slice(1).map((x) => Number(x.split('/')[0]) - 1), t: p.slice(1).map((x) => Number(x.split('/')[1]) - 1) });
  }
  return out;
}
