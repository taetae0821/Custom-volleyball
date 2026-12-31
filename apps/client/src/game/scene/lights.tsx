import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import * as THREE from 'three';

/** 천장 조명 줄이 비치는 체육관 환경맵. 땀 난 피부, 코트 바닥, 공에 조명이 맺히게 한다. */
function arenaEnvironment(): THREE.Scene {
  const s = new THREE.Scene();
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string, k = 1) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); s.add(m);
  };
  box(44, 20, 56, 0, 9, 0, '#26314a', 0.55);
  box(44, 0.2, 56, 0, -0.9, 0, '#8a5a3c', 0.5);
  for (const x of [-9, -3.2, 3.2, 9]) for (const z of [-15, -9, -3, 3, 9, 15]) box(2.1, 0.2, 1.1, x, 14, z, '#fff6ea', 26);
  for (const x of [-20, 20]) box(0.3, 5, 40, x, 5, 0, '#55607a', 0.7);
  return s;
}

export function StageLights({ shadow = 11 }: { shadow?: number }) {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl); const src = arenaEnvironment();
    const env = pmrem.fromScene(src, 0.015).texture;
    scene.environment = env; scene.environmentIntensity = 0.72;
    src.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
    return () => { scene.environment = null; env.dispose(); pmrem.dispose(); };
  }, [gl, scene]);
  const z = shadow * 1.4;
  return (
    <>
      <hemisphereLight args={['#e6eeff', '#7a4a30', 0.75]} />
      <directionalLight position={[5, 17, 7]} intensity={2.3} color="#fff4e6" castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0012} shadow-normalBias={0.06} shadow-radius={2}
        shadow-camera-left={-shadow} shadow-camera-right={shadow} shadow-camera-top={z} shadow-camera-bottom={-z} shadow-camera-near={2} shadow-camera-far={40} />
      <directionalLight position={[-8, 12, -10]} intensity={1.15} color="#cfe0ff" />
    </>
  );
}
