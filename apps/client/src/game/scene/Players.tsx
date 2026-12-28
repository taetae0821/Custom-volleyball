import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import type { Gender, MatchPlayer, MatchTeam } from '@cv/shared';
import type { Anim } from '@cv/shared/sim';
import { useMatch } from '../../store/match';
import type { RenderFrame } from '../types';

const MODEL = '/models/player.glb';
useGLTF.preload(MODEL);

const LOOPS: ReadonlySet<string> = new Set(['idle', 'ready', 'run', 'cheer', 'sad']);
const SKINS = ['#f0c4a0', '#e6b48c', '#dba67e', '#f3cdb0', '#cf9870'];
const HAIRS = ['#15100d', '#1f1712', '#2b1d14', '#3a2618', '#0f0f12'];
const hash = (s: string): number => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };

function numberTexture(p: MatchPlayer, ink: string): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '700 40px Pretendard, sans-serif'; g.fillText(p.name, 128, 30, 200);
  g.font = '700 190px "Barlow Condensed", sans-serif'; g.fillText(String(p.number), 128, 150);
  g.font = '700 170px "Barlow Condensed", sans-serif'; g.fillText(String(p.number), 384, 128);
  const t = new THREE.CanvasTexture(c); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export function Actor({ side, slot, who, team, gender, frame }: {
  side: 0 | 1; slot: number; who: MatchPlayer; team: MatchTeam; gender: Gender; frame: RefObject<RenderFrame | null>;
}) {
  const { scene, animations } = useGLTF(MODEL);
  const group = useRef<THREE.Group>(null);
  const rig = useMemo(() => {
    const root = SkeletonUtils.clone(scene);
    const h = hash(who.id);
    const libero = who.position === 'L';
    const shirt = libero ? team.accent : team.color; const ink = libero ? team.color : team.accent;
    const colors: Record<string, string> = { skin: SKINS[h % SKINS.length] as string, jersey: shirt, shorts: libero ? team.color : '#141b2e', hair_short: HAIRS[h % HAIRS.length] as string, hair_pony: HAIRS[h % HAIRS.length] as string };
    const owned: { dispose: () => void }[] = [];
    root.traverse((o) => {
      if (!(o instanceof THREE.SkinnedMesh)) return;
      o.castShadow = o.name !== 'number'; o.receiveShadow = true;
      o.frustumCulled = false;
      const m = (o.material as THREE.MeshStandardMaterial).clone(); owned.push(m);
      const tint = colors[o.name];
      if (tint) m.color.set(tint);
      if (o.name === 'number') { const t = numberTexture(who, ink); owned.push(t); m.map = t; m.transparent = true; m.polygonOffset = true; m.polygonOffsetFactor = -2; m.depthWrite = false; }
      if (o.name === 'hair_short') o.visible = gender === 'M';
      if (o.name === 'hair_pony') o.visible = gender === 'F';
      o.material = m;
    });
    const k = who.heightCm / 190;
    const build = (gender === 'F' ? 0.93 : 1) * (0.97 + ((h >> 4) % 7) / 100);
    root.scale.set(k * build, k, k * build);
    const mixer = new THREE.AnimationMixer(root);
    const actions = new Map<Anim, THREE.AnimationAction>();
    for (const clip of animations) {
      const a = mixer.clipAction(clip);
      if (!LOOPS.has(clip.name)) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      actions.set(clip.name as Anim, a);
    }
    return { root, mixer, actions, owned };
  }, [scene, animations, who, team, gender]);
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
