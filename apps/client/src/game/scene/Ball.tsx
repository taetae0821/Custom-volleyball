import { useFrame } from '@react-three/fiber';
import { useMemo, useRef, type RefObject } from 'react';
import * as THREE from 'three';
import { BALL_RADIUS } from '@cv/shared/sim';
import type { RenderFrame } from '../types';

/** 18패널 배구공 무늬 (정육면체 면마다 3줄) */
function ballTexture(): THREE.CanvasTexture {
  const W = 512, H = 256;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const img = g.createImageData(W, H);
  const col: [number, number, number][] = [[247, 203, 60], [28, 66, 140], [244, 246, 250]];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const th = (y / H) * Math.PI, ph = (x / W) * Math.PI * 2;
    const d = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)] as const;
    const a = d.map(Math.abs); const m = Math.max(...a); const axis = a.indexOf(m);
    const u = (d[(axis + 1) % 3] as number) / m; const v = (d[(axis + 2) % 3] as number) / m;
    const band = Math.min(2, Math.floor(((u + 1) / 2) * 3)); const edge = ((u + 1) / 2) * 3 - band;
    const seam = edge < 0.05 || edge > 0.95 || Math.abs(v) > 0.965 || Math.abs(u) > 0.975;
    const k = col[(band + axis * (d[axis] as number > 0 ? 1 : 2)) % 3] as [number, number, number];
    const i = (y * W + x) * 4;
    img.data[i] = seam ? 60 : k[0]; img.data[i + 1] = seam ? 66 : k[1]; img.data[i + 2] = seam ? 80 : k[2]; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

const TRAIL = 14;
export function Ball({ frame }: { frame: RefObject<RenderFrame | null> }) {
  const mesh = useRef<THREE.Mesh>(null); const shadow = useRef<THREE.Mesh>(null); const trail = useRef<THREE.InstancedMesh>(null);
  const tex = useMemo(ballTexture, []);
  const tmp = useMemo(() => ({ axis: new THREE.Vector3(), q: new THREE.Quaternion(), o: new THREE.Object3D(), hist: Array.from({ length: TRAIL }, () => new THREE.Vector3(0, -5, 0)) }), []);
  useFrame((_, dt) => {
    const b = frame.current?.ball; const m = mesh.current;
    if (!b || !m || !shadow.current || !trail.current) return;
    m.position.set(b.x, b.y, b.z);
    const speed = Math.hypot(b.vx, b.vz);
    if (b.live) {
      tmp.axis.set(b.vz, 0, -b.vx).normalize();
      if (speed > 0.2) m.quaternion.premultiply(tmp.q.setFromAxisAngle(tmp.axis, Math.min(22, speed * 0.9) * dt));
    }
    shadow.current.position.set(b.x, 0.012, b.z);
    const k = THREE.MathUtils.clamp(1 + b.y * 0.16, 1, 2);
    shadow.current.scale.setScalar(k);
    (shadow.current.material as THREE.MeshBasicMaterial).opacity = 0.55 / k;
    // 빠른 공일 때만 잔상
    const fast = b.live ? THREE.MathUtils.clamp((Math.hypot(speed, b.vy) - 13) / 12, 0, 1) : 0;
    tmp.hist.pop(); tmp.hist.unshift(new THREE.Vector3(b.x, b.y, b.z));
    for (let i = 0; i < TRAIL; i++) {
      tmp.o.position.copy(tmp.hist[i] as THREE.Vector3); tmp.o.scale.setScalar(fast * (1 - i / TRAIL) * 0.95); tmp.o.updateMatrix();
      trail.current.setMatrixAt(i, tmp.o.matrix);
    }
    trail.current.instanceMatrix.needsUpdate = true;
  });
  return (
    <>
      <mesh ref={mesh} castShadow><sphereGeometry args={[BALL_RADIUS, 32, 22]} /><meshStandardMaterial map={tex} roughness={0.48} /></mesh>
      <mesh ref={shadow} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[BALL_RADIUS * 1.1, 24]} /><meshBasicMaterial color="#000" transparent depthWrite={false} /></mesh>
      <instancedMesh ref={trail} args={[undefined, undefined, TRAIL]} frustumCulled={false}><sphereGeometry args={[BALL_RADIUS, 10, 8]} /><meshBasicMaterial color="#ffe08a" transparent opacity={0.16} depthWrite={false} /></instancedMesh>
    </>
  );
}
