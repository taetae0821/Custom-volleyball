import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { COURT } from '@cv/shared/sim';
import { useMatch } from '../../store/match';

/** 코트 바닥 텍스처: 자유 구역 / 경기 구역 / 라인(5cm) / 나뭇결 */
function useCourtTexture(): THREE.CanvasTexture {
  return useMemo(() => {
    const W = 18, L = 30, S = 68;
    const c = document.createElement('canvas'); c.width = W * S; c.height = L * S;
    const g = c.getContext('2d') as CanvasRenderingContext2D;
    const X = (x: number) => (x + W / 2) * S; const Y = (z: number) => (z + L / 2) * S;
    g.fillStyle = '#123d5c'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#d8743a'; g.fillRect(X(-4.5), Y(-9), 9 * S, 18 * S);
    g.fillStyle = 'rgba(120,45,10,0.18)'; g.fillRect(X(-4.5), Y(-3), 9 * S, 6 * S);
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${Math.random() * 0.035})`;
      g.fillRect(Math.random() * c.width, Math.random() * c.height, 1 + Math.random() * 3, 10 + Math.random() * 60);
    }
    g.fillStyle = '#f7f9fc';
    const t = 0.05 * S;
    const line = (x: number, z: number, w: number, h: number) => g.fillRect(X(x), Y(z), w, h);
    line(-4.5, -9, 9 * S, t); line(-4.5, 9 - 0.05, 9 * S, t);
    line(-4.5, -9, t, 18 * S); line(4.5 - 0.05, -9, t, 18 * S);
    line(-4.5, -0.025, 9 * S, t); line(-4.5, -3, 9 * S, t); line(-4.5, 3 - 0.05, 9 * S, t);
    for (const z of [-3, 3 - 0.05]) for (let i = 0; i < 5; i++) {
      line(-4.5 - 0.2 - i * 0.35, z, 0.15 * S, t); line(4.5 + 0.05 + i * 0.35, z, 0.15 * S, t);
    }
    for (const z of [-9.35, 9.2]) for (const x of [-4.5, 4.45]) line(x, z, t, 0.15 * S);
    g.save(); g.fillStyle = 'rgba(255,255,255,0.13)'; g.font = `800 ${1.5 * S}px "Barlow Condensed", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('CUSTOM VOLLEY', X(0), Y(12.2));
    g.translate(X(0), Y(-12.2)); g.rotate(Math.PI); g.fillText('CUSTOM VOLLEY', 0, 0); g.restore();
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    return tex;
  }, []);
}

function Net({ height }: { height: number }) {
  const mesh = useMemo(() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d') as CanvasRenderingContext2D;
    g.strokeStyle = 'rgba(12,14,20,0.95)'; g.lineWidth = 7; g.strokeRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(95, 10); t.anisotropy = 8;
    return t;
  }, []);
  return (
    <group>
      <mesh position={[0, height - 0.5, 0]}><planeGeometry args={[9.5, 1]} /><meshStandardMaterial map={mesh} transparent side={THREE.DoubleSide} alphaTest={0.12} /></mesh>
      <mesh position={[0, height - 0.035, 0]} castShadow><boxGeometry args={[9.5, 0.07, 0.012]} /><meshStandardMaterial color="#f4f6fa" /></mesh>
      <mesh position={[0, height - 0.98, 0]}><boxGeometry args={[9.5, 0.05, 0.01]} /><meshStandardMaterial color="#f4f6fa" /></mesh>
      {[-4.5, 4.5].map((x) => (
        <group key={x} position={[x, 0, 0]}>
          <mesh position={[0, height - 0.5, 0.004]}><boxGeometry args={[0.05, 1, 0.014]} /><meshStandardMaterial color="#f4f6fa" /></mesh>
          {Array.from({ length: 18 }, (_, i) => (
            <mesh key={i} position={[0, height - 1 + 0.05 + i * 0.1, 0.012]}><cylinderGeometry args={[0.01, 0.01, 0.1, 6]} /><meshStandardMaterial color={i % 2 ? '#d92a2a' : '#ffffff'} /></mesh>
          ))}
        </group>
      ))}
      {[-5.4, 5.4].map((x) => (
        <group key={x} position={[x, 0, 0]}>
          <mesh position={[0, (height + 0.1) / 2, 0]} castShadow><cylinderGeometry args={[0.055, 0.055, height + 0.1, 16]} /><meshStandardMaterial color="#c9d2de" metalness={0.7} roughness={0.3} /></mesh>
          <mesh position={[0, 0.9, 0]} castShadow><cylinderGeometry args={[0.16, 0.16, 1.8, 20]} /><meshStandardMaterial color="#163a78" roughness={0.8} /></mesh>
          <mesh position={[-Math.sign(x) * 0.32, height - 0.05, 0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.008, 0.008, 0.66, 6]} /><meshStandardMaterial color="#222" /></mesh>
        </group>
      ))}
    </group>
  );
}

const hashColor = (i: number, home: THREE.Color, away: THREE.Color, side: number): THREE.Color => {
  const r = Math.abs(Math.sin(i * 127.1) * 43758.5453) % 1;
  if (r < 0.45) return side > 0 ? home : away;
  const n = Math.floor(r * 1000) % 5;
  return new THREE.Color(['#31405e', '#8b93a7', '#c8cede', '#232c44', '#5b3d4a'][n] as string);
};

/** 관중: 인스턴스 메시 1개로 그리고, 응원 동작은 버텍스 셰이더에서 처리한다. */
function Crowd({ home, away }: { home: string; away: string }) {
  const excite = useRef({ value: 0 }); const time = useRef({ value: 0 });
  const point = useMatch((s) => s.banner?.id);
  useEffect(() => { if (point) excite.current.value = 1; }, [point]);
  const mesh = useMemo(() => {
    const body = new THREE.CapsuleGeometry(0.2, 0.34, 3, 7); body.translate(0, 0.37, 0);
    const head = new THREE.SphereGeometry(0.125, 8, 6); head.translate(0, 0.86, 0);
    const paint = (g: THREE.BufferGeometry, v: number) => g.setAttribute('aHead', new THREE.Float32BufferAttribute(new Array(g.getAttribute('position').count).fill(v), 1));
    paint(body, 0); paint(head, 1);
    const geo = mergeGeometries([body, head]);
    const spots: { x: number; y: number; z: number; ry: number }[] = [];
    let n = 0;
    const skip = () => Math.abs(Math.sin(++n * 91.7) * 9871.3) % 1 < 0.1;
    for (let r = 0; r < 9; r++) {
      const y = 1.25 + r * 0.55;
      for (const s of [-1, 1]) {
        for (let z = -17; z <= 17; z += 0.68) if (!skip() && Math.abs(Math.abs(z) - 6) > 0.7) spots.push({ x: s * (12.2 + r * 0.9), y, z, ry: -s * Math.PI / 2 });
        for (let x = -11; x <= 11; x += 0.68) if (!skip() && Math.abs(x) > 0.8) spots.push({ x, y, z: s * (18.7 + r * 0.9), ry: s > 0 ? Math.PI : 0 });
      }
    }
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.95 });
    const uE = excite.current, uT = time.current;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uE = uE; sh.uniforms.uT = uT;
      sh.vertexShader = `attribute float aHead; varying float vHead; uniform float uE; uniform float uT;\n${sh.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
        vHead = aHead; float ph = float(gl_InstanceID) * 1.618;
        transformed.y += abs(sin(uT * (5.0 + fract(ph) * 3.0) + ph)) * 0.32 * uE * step(0.25, fract(ph * 0.37)) + sin(uT * 1.3 + ph) * 0.012;`);
      sh.fragmentShader = `varying float vHead;\n${sh.fragmentShader}`.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.42, 0.31), vHead) * 0.62;');
    };
    const m = new THREE.InstancedMesh(geo, mat, spots.length);
    const o = new THREE.Object3D(); const h = new THREE.Color(home), a = new THREE.Color(away);
    spots.forEach((p, i) => { o.position.set(p.x, p.y, p.z); o.rotation.y = p.ry; o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, hashColor(i, h, a, p.z)); });
    m.frustumCulled = false;
    return m;
  }, [home, away]);
  useEffect(() => () => { mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose(); mesh.dispose(); }, [mesh]);
  useFrame((_, dt) => { time.current.value += dt; excite.current.value = Math.max(0, excite.current.value - dt / 3.2); });
  return <primitive object={mesh} />;
}

function Stands() {
  const steps = useMemo(() => Array.from({ length: 9 }, (_, r) => r), []);
  return (
    <group>
      {[-1, 1].flatMap((s) => steps.map((r) => (
        <group key={`${s}${r}`}>
          <mesh position={[s * (12.3 + r * 0.9), (1.25 + r * 0.55) / 2, 0]} receiveShadow><boxGeometry args={[0.9, 1.25 + r * 0.55, 36 + r * 1.8]} /><meshStandardMaterial color={r % 2 ? '#141d33' : '#182340'} roughness={0.95} /></mesh>
          <mesh position={[0, (1.25 + r * 0.55) / 2, s * (18.8 + r * 0.9)]}><boxGeometry args={[23.7 + r * 1.8, 1.25 + r * 0.55, 0.9]} /><meshStandardMaterial color={r % 2 ? '#141d33' : '#182340'} roughness={0.95} /></mesh>
        </group>
      )))}
    </group>
  );
}

/** 코트를 둘러싼 LED 보드 */
function LedBoards({ home, away }: { home: string; away: string }) {
  const tex = useMemo(() => {
    const c = document.createElement('canvas'); c.width = 2048; c.height = 96;
    const g = c.getContext('2d') as CanvasRenderingContext2D;
    const grad = g.createLinearGradient(0, 0, 2048, 0);
    grad.addColorStop(0, home); grad.addColorStop(0.25, '#0b1730'); grad.addColorStop(0.5, away); grad.addColorStop(0.75, '#0b1730'); grad.addColorStop(1, home);
    g.fillStyle = grad; g.fillRect(0, 0, 2048, 96);
    g.fillStyle = '#fff'; g.font = '700 62px "Barlow Condensed", Pretendard, sans-serif'; g.textBaseline = 'middle';
    ['CUSTOM VOLLEY', '나만의 팀, 나만의 랠리', 'SIGN · BUILD · RALLY', '친구와 한 판'].forEach((t, i) => g.fillText(t, 40 + i * 512, 50, 430));
    const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [home, away]);
  useFrame((_, dt) => { tex.offset.x = (tex.offset.x + dt * 0.012) % 1; });
  const mat = <meshBasicMaterial map={tex} toneMapped={false} color="#b9c3d6" />;
  return (
    <group>
      {[-1, 1].map((s) => (
        <group key={s}>
          <mesh position={[s * 9.6, 0.42, 0]} rotation={[0, -s * Math.PI / 2, 0]}><planeGeometry args={[28, 0.84]} />{mat}</mesh>
          <mesh position={[0, 0.42, s * 16]} rotation={[0, s > 0 ? Math.PI : 0, 0]}><planeGeometry args={[19.2, 0.84]} />{mat}</mesh>
        </group>
      ))}
    </group>
  );
}

/** 천장 중앙 전광판. 점수가 바뀔 때만 다시 그린다. */
function Jumbotron({ names, colors }: { names: [string, string]; colors: [string, string] }) {
  const state = useMatch((s) => s.state);
  const { tex, ctx } = useMemo(() => {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return { tex: t, ctx: c.getContext('2d') as CanvasRenderingContext2D };
  }, []);
  useEffect(() => {
    if (!state) return;
    ctx.fillStyle = '#060b18'; ctx.fillRect(0, 0, 1024, 512);
    [0, 1].forEach((i) => {
      const x = i * 512;
      ctx.fillStyle = colors[i as 0 | 1]; ctx.fillRect(x + 16, 16, 480, 92);
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = '700 50px Pretendard, sans-serif'; ctx.fillText(names[i as 0 | 1], x + 256, 64, 440);
      ctx.font = '700 270px "Barlow Condensed", sans-serif'; ctx.fillText(String(state.score[i as 0 | 1]), x + 256, 262);
      ctx.fillStyle = '#ffd34d'; ctx.font = '700 64px "Barlow Condensed", sans-serif'; ctx.fillText(`SET ${state.setsWon[i as 0 | 1]}`, x + 256, 450);
      if (state.serving === i) { ctx.beginPath(); ctx.arc(x + (i ? 440 : 72), 262, 18, 0, 7); ctx.fill(); }
    });
    tex.needsUpdate = true;
  }, [state, ctx, tex, names, colors]);
  return (
    <group position={[0, 10.2, 0]}>
      <mesh><boxGeometry args={[5.6, 3, 5.6]} /><meshStandardMaterial color="#0c1222" /></mesh>
      {[0, 1, 2, 3].map((i) => (
        <mesh key={i} rotation={[0, (i * Math.PI) / 2, 0]} position={[Math.sin((i * Math.PI) / 2) * 2.82, 0, Math.cos((i * Math.PI) / 2) * 2.82]}>
          <planeGeometry args={[5.4, 2.7]} /><meshBasicMaterial map={tex} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

function Lights() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env; scene.environmentIntensity = 0.38;
    return () => { scene.environment = null; env.dispose(); pmrem.dispose(); };
  }, [gl, scene]);
  return (
    <>
      <hemisphereLight args={['#dfe9ff', '#5a3a28', 0.75]} />
      <directionalLight position={[5, 16, 7]} intensity={2.1} castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-normalBias={0.02}
        shadow-camera-left={-11} shadow-camera-right={11} shadow-camera-top={15} shadow-camera-bottom={-15} shadow-camera-near={2} shadow-camera-far={40} />
      <directionalLight position={[-7, 13, -9]} intensity={0.7} color="#bcd2ff" />
      {[-7, 7].flatMap((x) => [-10, -3.5, 3.5, 10].map((z) => (
        <mesh key={`${x}${z}`} position={[x, 13, z]} rotation={[Math.PI / 2, 0, 0]}><planeGeometry args={[1.3, 3.2]} /><meshBasicMaterial color="#ffffff" toneMapped={false} side={THREE.DoubleSide} /></mesh>
      )))}
    </>
  );
}

export function Arena({ netHeight, names, colors }: { netHeight: number; names: [string, string]; colors: [string, string] }) {
  const court = useCourtTexture();
  return (
    <>
      <color attach="background" args={['#070c18']} />
      <fog attach="fog" args={['#070c18', 26, 58]} />
      <Lights />
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow><planeGeometry args={[18, 30]} /><meshStandardMaterial map={court} roughness={0.42} metalness={0.02} /></mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]}><planeGeometry args={[80, 80]} /><meshStandardMaterial color="#0d1930" roughness={0.8} /></mesh>
      <Net height={netHeight} />
      {/* 주심대 */}
      <group position={[6.3, 0, 0]}>
        <mesh position={[0, 0.8, 0]} castShadow><boxGeometry args={[0.7, 1.6, 0.7]} /><meshStandardMaterial color="#1b2a4a" /></mesh>
        <mesh position={[0, 1.95, 0]} castShadow><capsuleGeometry args={[0.19, 0.5, 4, 10]} /><meshStandardMaterial color="#e9edf5" /></mesh>
        <mesh position={[0, 2.52, 0]} castShadow><sphereGeometry args={[0.13, 14, 10]} /><meshStandardMaterial color="#d9a27c" /></mesh>
      </group>
      <LedBoards home={colors[0]} away={colors[1]} />
      <Stands />
      <Crowd home={colors[0]} away={colors[1]} />
      <Jumbotron names={names} colors={colors} />
    </>
  );
}
export const FREE_ZONE = COURT.freeZoneX;
