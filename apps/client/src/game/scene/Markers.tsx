import { useFrame } from '@react-three/fiber';
import { useRef, type RefObject } from 'react';
import * as THREE from 'three';
import { DT } from '@cv/shared/sim';
import type { InputController } from '../input';
import type { RenderFrame } from '../types';

/** 조작 중인 선수 표시, 공 도착 지점의 타이밍 링, 조준점 */
export function Markers({ frame, input, side, index }: {
  frame: RefObject<RenderFrame | null>; input: RefObject<InputController | null>; side: 0 | 1; index: number;
}) {
  const me = useRef<THREE.Group>(null); const target = useRef<THREE.Group>(null); const ring = useRef<THREE.Mesh>(null); const aim = useRef<THREE.Group>(null);
  useFrame((s) => {
    const f = frame.current;
    if (!f?.snap || !me.current || !target.current || !ring.current || !aim.current) return;
    const a = f.actors[side][f.snap.controlled[index] ?? -1];
    me.current.visible = Boolean(a);
    if (a) { me.current.position.set(a.x, 0.02, a.z); const arrow = me.current.children[1]; if (arrow) arrow.position.y = 2.45 + a.y + Math.sin(s.clock.elapsedTime * 5) * 0.05; }
    const m = f.snap.mark;
    target.current.visible = m !== null;
    if (m) {
      const left = Math.max(0, (m.tick - f.tick) * DT);
      const mine = m.side === side;
      target.current.position.set(m.x, 0.025, m.z);
      ring.current.scale.setScalar(1 + left * 2.2);
      const hot = left < 0.22;
      (ring.current.material as THREE.MeshBasicMaterial).color.set(!mine ? '#ff6b5e' : hot ? '#6dffa8' : '#ffd34d');
      (ring.current.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.clamp(1.3 - left, 0.25, 1);
    }
    const i = input.current;
    if (i) { aim.current.position.set(i.aim.x, 0.03, i.aim.z); aim.current.rotation.y = s.clock.elapsedTime * 0.8; }
  });
  return (
    <>
      <group ref={me}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[0.4, 0.47, 40]} /><meshBasicMaterial color="#58e1ff" transparent opacity={0.9} depthWrite={false} toneMapped={false} /></mesh>
        <mesh rotation={[Math.PI, 0, 0]}><coneGeometry args={[0.09, 0.17, 4]} /><meshBasicMaterial color="#58e1ff" toneMapped={false} /></mesh>
      </group>
      <group ref={target}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[0.27, 0.31, 40]} /><meshBasicMaterial color="#ffffff" transparent opacity={0.85} depthWrite={false} toneMapped={false} /></mesh>
        <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[0.3, 0.35, 48]} /><meshBasicMaterial transparent depthWrite={false} toneMapped={false} /></mesh>
      </group>
      <group ref={aim}>
        {[0, 1, 2, 3].map((i) => <mesh key={i} rotation={[-Math.PI / 2, 0, (i * Math.PI) / 2]}><ringGeometry args={[0.2, 0.25, 12, 1, 0.3, 0.95]} /><meshBasicMaterial color="#ffffff" transparent opacity={0.85} depthTest={false} depthWrite={false} toneMapped={false} /></mesh>)}
        <mesh rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[0.04, 12]} /><meshBasicMaterial color="#ffffff" depthTest={false} toneMapped={false} /></mesh>
      </group>
    </>
  );
}
