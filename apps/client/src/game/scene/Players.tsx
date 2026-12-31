import { useGLTF, useTexture } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import type { Gender, MatchPlayer, MatchTeam } from '@cv/shared';
import type { Anim } from '@cv/shared/sim';
import { useMatch } from '../../store/match';
import type { RenderFrame } from '../types';
import { jerseyTexture, shortsTexture, type Kit } from './kit';

const LOOPS: ReadonlySet<string> = new Set(['idle', 'ready', 'run', 'cheer', 'sad']);
/** 얼굴, 피부색, 머리 모양은 실제 선수와 무관하게 ID 로 정해진다 */
const SKINS = ['#e9c2a6', '#e2b698', '#d9aa8b', '#efcab0', '#cf9d7d'];
const HAIRS = ['#1c1715', '#241c18', '#2e211a', '#3d2a1f', '#161618'];
const STYLES: Record<Gender, string[]> = { M: ['hair_crop', 'hair_fringe', 'hair_swept', 'hair_buzz'], F: ['hair_high', 'hair_low', 'hair_bun', 'hair_high'] };
const hash = (s: string): number => { let h = 7; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; h ^= h >>> 15; return Math.imul(h, 2246822519) >>> 0; };

const modelUrl = (g: Gender) => `/models/player_${g === 'M' ? 'm' : 'f'}.glb`;
const maps = (g: Gender) => [`/models/player_${g === 'M' ? 'm' : 'f'}_skin.png`, '/models/eye.png', '/models/hair.png', '/models/cloth_n.png'];
function useAssets(gender: Gender) {
  const gltf = useGLTF(modelUrl(gender));
  const [skin, eye, hair, cloth] = useTexture(maps(gender)) as [THREE.Texture, THREE.Texture, THREE.Texture, THREE.Texture];
  useMemo(() => {
    for (const t of [skin, eye, hair, cloth]) { t.flipY = false; t.anisotropy = 8; t.needsUpdate = true; }
    for (const t of [skin, eye, hair]) t.colorSpace = THREE.SRGBColorSpace;
  }, [skin, eye, hair, cloth]);
  return { ...gltf, skin, eye, hair, cloth };
}

export function Actor({ side, slot, who, team, gender, frame, kit }: {
  side: 0 | 1; slot: number; who: MatchPlayer; team: MatchTeam; gender: Gender; frame: RefObject<RenderFrame | null>; kit?: Kit;
}) {
  const { scene, animations, skin, eye, hair, cloth } = useAssets(gender);
  const group = useRef<THREE.Group>(null);
  const rig = useMemo(() => {
    const root = SkeletonUtils.clone(scene);
    // 카드 ID 에서 시즌을 떼어 같은 선수는 어느 시즌 카드든 같은 얼굴이 되게 한다
    const h = hash(who.id.replace(/-\d\d-\d\d$/, ''));
    const libero = who.position === 'L';
    const k: Kit = kit ?? { shirt: libero ? team.accent : team.color, ink: libero ? team.color : team.accent, shorts: libero ? team.color : '#161c2c', number: who.number, name: who.name, team: team.name };
    const style = (STYLES[gender] as string[])[(h >>> 5) % 4];
    const skinTone = SKINS[h % SKINS.length] as string; const hairTone = HAIRS[(h >>> 9) % HAIRS.length] as string;
    const jersey = jerseyTexture(k), shorts = shortsTexture(k);
    const owned: { dispose: () => void }[] = [jersey, shorts];
    const normalScale = new THREE.Vector2(0.75, 0.75);
    const make: Record<string, () => THREE.MeshStandardMaterial> = {
      skin: () => new THREE.MeshPhysicalMaterial({ map: skin, color: skinTone, roughness: 0.52, sheen: 0.25, sheenRoughness: 0.6, sheenColor: new THREE.Color('#ff9d7a'), specularIntensity: 0.55 }),
      eyes: () => new THREE.MeshStandardMaterial({ map: eye, roughness: 0.12, envMapIntensity: 1.4 }),
      jersey: () => new THREE.MeshStandardMaterial({ map: jersey, normalMap: cloth, normalScale, roughness: 0.74 }),
      trim: () => new THREE.MeshStandardMaterial({ color: k.ink, roughness: 0.8 }),
      shorts: () => new THREE.MeshStandardMaterial({ map: shorts, normalMap: cloth, normalScale, roughness: 0.78 }),
      gear: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }),
      pants: () => new THREE.MeshStandardMaterial({ color: k.pants, roughness: 0.85 }),
      sleeve: () => new THREE.MeshStandardMaterial({ color: '#14161c', roughness: 0.65 }),
    };
    const hairMat = () => new THREE.MeshStandardMaterial({ map: hair, color: hairTone, roughness: 0.68, envMapIntensity: 0.7, alphaTest: 0.42, side: THREE.DoubleSide });
    root.traverse((o) => {
      if (!(o instanceof THREE.SkinnedMesh)) return;
      o.visible = o.name.startsWith('hair_') ? o.name === style : o.name === 'pants' ? k.pants !== undefined : o.name === 'shorts' ? k.pants === undefined : o.name !== 'sleeve' || (!k.pants && (h >>> 12) % 4 === 0);
      if (!o.visible) return;
      o.castShadow = o.name !== 'eyes' && o.name !== 'trim'; o.receiveShadow = true; o.frustumCulled = false;
      const m = (make[o.name] ?? hairMat)(); owned.push(m); o.material = m;
      // 얼굴형 4종을 선수마다 다른 비율로 섞는다
      o.morphTargetInfluences?.forEach((_, i, a) => { a[i] = (((h >>> (13 + i * 4)) & 15) / 15) * 0.85; });
    });
    const s = who.heightCm / 190; const build = 0.97 + ((h >>> 4) % 7) / 100;
    root.scale.set(s * build, s, s * build);
    const mixer = new THREE.AnimationMixer(root);
    const actions = new Map<Anim, THREE.AnimationAction>();
    for (const clip of animations) {
      const a = mixer.clipAction(clip);
      if (!LOOPS.has(clip.name)) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      actions.set(clip.name as Anim, a);
    }
    return { root, mixer, actions, owned, tail: root.getObjectByName('tail') ?? null };
  }, [scene, animations, skin, eye, hair, cloth, who, team, gender, kit]);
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
