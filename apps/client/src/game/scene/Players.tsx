import { useGLTF, useTexture } from '@react-three/drei';
import { useFrame, useLoader } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import type { Gender, MatchPlayer, MatchTeam } from '@cv/shared';
import type { Anim } from '@cv/shared/sim';
import { useMatch } from '../../store/match';
import type { RenderFrame } from '../types';
import { jerseyTexture, shortsTexture, type Kit } from './kit';
import { lookOf, type Look } from './look';
import { disposeShaped, shaped, ShapeLoader } from './shape';

const LOOPS: ReadonlySet<string> = new Set(['idle', 'ready', 'run', 'cheer', 'sad']);

const code = (g: Gender) => (g === 'M' ? 'm' : 'f');
const COLOR = ['brows.webp', 'eye.png', 'hair.png'];
const texturesOf = (g: Gender, l: Look) => [`${l.skin}.webp`, l.hairMap, 'cloth_n.png', `lashes_${code(g)}.webp`, ...COLOR].map((f) => `/models/${f}`);
function useAssets(gender: Gender, look: Look) {
  const gltf = useGLTF(`/models/player_${code(gender)}.glb`); const shapes = useLoader(ShapeLoader, `/models/shape_${code(gender)}.bin`);
  const list = useTexture(texturesOf(gender, look)) as THREE.Texture[];
  const maps = useMemo(() => {
    const [skin, hair, cloth, lashes, brows, eye, strands] = list as [THREE.Texture, THREE.Texture, THREE.Texture, THREE.Texture, THREE.Texture, THREE.Texture, THREE.Texture];
    for (const t of list) if (t.flipY) { t.flipY = false; t.anisotropy = 8; if (t !== cloth) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; }
    return { skin, hair, cloth, lashes, brows, eye, strands };
  }, [list]);
  return { ...gltf, shapes, maps };
}
/** 장비 부품 번호 (scripts/model/human.ts 의 GEAR) 에 선수별 색을 입힌다 */
function paintGear(g: THREE.BufferGeometry, look: Look): void {
  const base = g.getAttribute('color'), id = g.getAttribute('uv'); const col = new THREE.BufferAttribute(new Float32Array(base.count * 3), 3);
  const c: Record<number, THREE.Color> = { 1: new THREE.Color(look.pads), 2: new THREE.Color(look.socks), 3: new THREE.Color(look.shoe[0]), 5: new THREE.Color(look.shoe[1]) };
  for (let i = 0; i < base.count; i++) { const k = c[Math.round(id.getX(i))]; col.setXYZ(i, k?.r ?? base.getX(i), k?.g ?? base.getY(i), k?.b ?? base.getZ(i)); }
  g.setAttribute('color', col);
}

export function Actor({ side, slot, who, team, gender, frame, kit }: {
  side: 0 | 1; slot: number; who: MatchPlayer; team: MatchTeam; gender: Gender; frame: RefObject<RenderFrame | null>; kit?: Kit;
}) {
  const look = useMemo(() => lookOf(who, gender), [who, gender]);
  const { scene, animations, shapes, maps } = useAssets(gender, look);
  const group = useRef<THREE.Group>(null);
  const rig = useMemo(() => {
    const root = SkeletonUtils.clone(scene);
    const libero = who.position === 'L';
    const k: Kit = kit ?? { shirt: libero ? team.accent : team.color, ink: libero ? team.color : team.accent, shorts: libero ? team.color : '#161c2c', number: who.number, name: who.name, team: team.name };
    const jersey = jerseyTexture(k), shorts = shortsTexture(k);
    const owned: { dispose: () => void }[] = [jersey, shorts];
    const normalScale = new THREE.Vector2(0.75, 0.75);
    // 머리카락: 불투명한 심을 먼저 그리고 반투명한 끝을 겹쳐 경계를 부드럽게 한다
    const strands = (map: THREE.Texture): THREE.Material[] => {
      const base = { map, color: look.hairColor, roughness: 0.55, envMapIntensity: 0.8, side: THREE.DoubleSide };
      return [new THREE.MeshStandardMaterial({ ...base, alphaTest: 0.6 }), new THREE.MeshStandardMaterial({ ...base, alphaTest: 0.03, transparent: true, depthWrite: false, forceSinglePass: true })];
    };
    const make: Record<string, () => THREE.Material | THREE.Material[]> = {
      skin: () => new THREE.MeshPhysicalMaterial({ map: maps.skin, color: new THREE.Color(...look.tone), roughness: look.gloss, bumpMap: maps.skin, bumpScale: 0.6, sheen: 0.25, sheenRoughness: 0.6, sheenColor: new THREE.Color('#ff9d7a'), specularIntensity: 0.5 }),
      eyes: () => new THREE.MeshStandardMaterial({ map: maps.eye, color: look.iris, roughness: 0.12, envMapIntensity: 1.4 }),
      lashes: () => new THREE.MeshStandardMaterial({ map: maps.lashes, color: '#1a1412', roughness: 0.9, transparent: true, depthWrite: false, side: THREE.DoubleSide }),
      brow: () => new THREE.MeshStandardMaterial({ map: maps.brows, color: look.hairColor, roughness: 0.9, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
      jersey: () => new THREE.MeshStandardMaterial({ map: jersey, normalMap: maps.cloth, normalScale, roughness: 0.74 }),
      trim: () => new THREE.MeshStandardMaterial({ color: k.ink, roughness: 0.8 }),
      shorts: () => new THREE.MeshStandardMaterial({ map: shorts, normalMap: maps.cloth, normalScale, roughness: 0.78 }),
      gear: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }),
      pants: () => new THREE.MeshStandardMaterial({ color: k.pants, roughness: 0.85 }),
      sleeve: () => new THREE.MeshStandardMaterial({ color: '#14161c', roughness: 0.65 }),
      hair: () => strands(maps.hair),
      bangs: () => strands(maps.strands),
      knot: () => new THREE.MeshStandardMaterial({ color: look.hairColor, roughness: 0.6 }),
    };
    const worn = (n: string): boolean => {
      if (n === 'hair_knot') return look.hair === 'updo';
      if (n.startsWith('hair_')) return n === `hair_${look.hair}`;
      if (n.startsWith('brow_')) return n === `brow_${look.brow}`;
      if (n.startsWith('bangs_')) return n === `bangs_${look.bangs ?? ''}`;
      return n === 'pants' ? k.pants !== undefined : n === 'shorts' ? k.pants === undefined : n !== 'sleeve' || (look.sleeve && !k.pants);
    };
    const drop: THREE.Object3D[] = [];
    root.traverse((o) => {
      if (!(o instanceof THREE.SkinnedMesh)) return;
      if (!worn(o.name)) { drop.push(o); return; }
      const kind = o.name === 'hair_knot' ? 'knot' : o.name.replace(/_.*/, '');
      const thin = kind === 'eyes' || kind === 'lashes' || kind === 'brow';
      o.castShadow = !thin && kind !== 'trim'; o.receiveShadow = true; o.frustumCulled = false;
      const base = o.geometry; const g = shaped(base, o.name, shapes, look.shape, kind === 'skin'); if (kind === 'gear') paintGear(g, look);
      o.geometry = g; owned.push({ dispose: () => disposeShaped(g, base) });
      const m = (make[kind] as () => THREE.Material | THREE.Material[])(); o.material = m;
      if (Array.isArray(m)) { owned.push(...m); g.addGroup(0, Infinity, 0); g.addGroup(0, Infinity, 1); } else owned.push(m);
    });
    for (const o of drop) o.removeFromParent();
    const s = who.heightCm / 190;
    root.scale.setScalar(s);
    const mixer = new THREE.AnimationMixer(root);
    const actions = new Map<Anim, THREE.AnimationAction>();
    for (const clip of animations) {
      const a = mixer.clipAction(clip);
      if (!LOOPS.has(clip.name)) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      actions.set(clip.name as Anim, a);
    }
    return { root, mixer, actions, owned, tail: root.getObjectByName('tail') ?? null };
  }, [scene, animations, shapes, maps, look, who, team, gender, kit]);
  const swing = useRef({ x: 0, z: 0, vx: 0, vz: 0, py: 0 });
  useEffect(() => () => { rig.mixer.stopAllAction(); for (const o of rig.owned) o.dispose(); }, [rig]);

  const play = useRef<{ anim: Anim | null; age: number }>({ anim: null, age: 0 });
  useEffect(() => { play.current = { anim: null, age: 0 }; }, [rig]);

  useFrame((_, dt) => {
    const a = frame.current?.actors[side][slot]; const g = group.current;
    if (!a || !g) return;
    g.position.set(a.x, a.y, a.z);
    g.rotation.y = a.facing;
    const p = play.current;
    const restarted = !LOOPS.has(a.anim) && a.animAge < p.age - 0.15;
    if (a.anim !== p.anim || restarted) {
      const next = rig.actions.get(a.anim);
      if (next) {
        const fade = a.anim === 'spike' || a.anim === 'serve' ? 0.05 : a.anim === 'dive' || a.anim === 'receive' ? 0.08 : 0.14;
        for (const [name, act] of rig.actions) if (act !== next && act.isRunning() && name !== a.anim) act.fadeOut(fade);
        next.reset().setEffectiveWeight(1).fadeIn(fade).play();
        next.time = LOOPS.has(a.anim) ? (slot * 0.17) % next.getClip().duration : Math.min(Math.max(0, a.animAge), next.getClip().duration);
      }
      p.anim = a.anim;
    }
    p.age = a.animAge;
    const run = rig.actions.get('run');
    if (run && a.anim === 'run') run.timeScale = THREE.MathUtils.clamp(Math.hypot(a.vx, a.vz) / 4.6, 0.5, 1.5);
    rig.mixer.update(dt);
    // 묶은 머리는 움직임의 반대쪽으로 끌리다가 스프링처럼 돌아온다
    if (rig.tail && gender === 'F') {
      const w = swing.current; const d = Math.min(dt, 0.033); const c = Math.cos(a.facing), s = Math.sin(a.facing);
      const vy = d > 0 ? (a.y - w.py) / d : 0; w.py = a.y;
      const tx = THREE.MathUtils.clamp((a.vx * s + a.vz * c) * 0.13 - vy * 0.09, -0.9, 1.1), tz = THREE.MathUtils.clamp((a.vx * c - a.vz * s) * -0.12, -0.8, 0.8);
      w.vx += ((tx - w.x) * 90 - w.vx * 7) * d; w.vz += ((tz - w.z) * 90 - w.vz * 7) * d; w.x += w.vx * d; w.z += w.vz * d;
      rig.tail.rotation.set(w.x, 0, w.z);
    }
  });
  return <group ref={group}><primitive object={rig.root} /></group>;
}

/** 코트 위 12명. 리베로 교대/선수 교체로 자리의 주인이 바뀌면 해당 선수만 다시 만든다. */
export function Players({ teams, gender, frame }: { teams: [MatchTeam, MatchTeam]; gender: Gender; frame: RefObject<RenderFrame | null> }) {
  const onCourt = useMatch((s) => s.state?.onCourt);
  const rosters = useMemo(() => teams.map((t) => new Map([...t.starters, ...(t.libero ? [t.libero] : []), ...t.bench].map((p) => [p.id, p]))), [teams]);
  // 교체로 처음 나오는 선수 때문에 경기 화면이 끊기지 않게 양 팀 전원의 텍스처를 미리 받는다
  useTexture(useMemo(() => [...new Set(rosters.flatMap((m) => [...m.values()].flatMap((p) => texturesOf(gender, lookOf(p, gender)))))], [rosters, gender]));
  if (!onCourt) return null;
  return (
    <>
      {([0, 1] as const).flatMap((side) => onCourt[side].map((id, slot) => {
        const who = rosters[side]?.get(id);
        return who ? <Actor key={`${side}-${slot}-${id}`} side={side} slot={slot} who={who} team={teams[side]} gender={gender} frame={frame} /> : null;
      }))}
    </>
  );
}
