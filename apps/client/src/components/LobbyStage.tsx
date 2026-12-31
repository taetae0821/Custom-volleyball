import { Canvas, useFrame } from '@react-three/fiber';
import { Suspense, useMemo, useRef } from 'react';
import type * as THREE from 'three';
import { HOME_COLORS, toMatchPlayer, type Gender, type MatchTeam, type PlayerCardDoc } from '@cv/shared';
import { Actor } from '../game/scene/Players';
import { StageLights } from '../game/scene/lights';
import { emptyFrame, type RenderFrame } from '../game/types';

const SPOTS = [{ x: 0, z: 0.5, f: 0 }, { x: -1.15, z: -0.25, f: 0.28 }, { x: 1.15, z: -0.25, f: -0.28 }];
function Sway() {
  useFrame(({ camera, clock }) => { camera.position.x = Math.sin(clock.elapsedTime * 0.25) * 0.35; camera.lookAt(0, 1.12, 0); });
  return null;
}
/** 로비: 라인업의 주축 선수 3명을 3D 로 보여준다. */
export default function LobbyStage({ cards, gender }: { cards: PlayerCardDoc[]; gender: Gender }) {
  const team = useMemo<MatchTeam>(() => ({ name: '', ...HOME_COLORS, starters: cards.map((c) => toMatchPlayer(c, 1)), libero: null, bench: [] }), [cards]);
  const frame = useRef<RenderFrame>(emptyFrame());
  SPOTS.forEach((s, i) => { const a = frame.current.actors[0][i]; if (a) { a.x = s.x; a.z = s.z; a.facing = s.f; a.anim = 'idle'; } });
  const floor = useRef<THREE.Mesh>(null);
  return (
    <Canvas className="lobby-canvas" shadows dpr={[1, 1.5]} camera={{ fov: 32, position: [0, 1.5, 6.4] }}>
      <StageLights shadow={3} />
      <directionalLight position={[1.5, 2.2, 6]} intensity={1.7} color="#fff1e2" />
      <directionalLight position={[-4, 3, -4]} intensity={2.2} color="#f5c542" />
      <mesh ref={floor} rotation={[-Math.PI / 2, 0, 0]} receiveShadow><circleGeometry args={[3.2, 64]} /><meshStandardMaterial color="#c9683a" roughness={0.5} /></mesh>
      <Suspense fallback={null}>{team.starters.map((p, i) => <Actor key={p.id} side={0} slot={i} who={p} team={team} gender={gender} frame={frame} />)}</Suspense>
      <Sway />
    </Canvas>
  );
}
