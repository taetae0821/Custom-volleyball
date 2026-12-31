import { useFrame } from '@react-three/fiber';
import { Suspense, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { MatchPlayer } from '@cv/shared';
import { COURT } from '@cv/shared/sim';
import { useMatch } from '../../store/match';
import { emptyFrame } from '../types';
import type { Kit } from './kit';
import { StageLights } from './lights';
import { Actor } from './Players';

/** 코트 바닥 텍스처: 자유 구역 / 경기 구역 / 라인(5cm) / 나뭇결 */
function useCourtTexture(): { map: THREE.CanvasTexture; rough: THREE.CanvasTexture } {
  return useMemo(() => {
    const W = 18, L = 30, S = 68;
    const c = document.createElement('canvas'); c.width = W * S; c.height = L * S;
    const g = c.getContext('2d') as CanvasRenderingContext2D;
    const X = (x: number) => (x + W / 2) * S; const Y = (z: number) => (z + L / 2) * S;
    g.fillStyle = '#1b5a86'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#d06a34'; g.fillRect(X(-4.5), Y(-9), 9 * S, 18 * S);
    g.fillStyle = 'rgba(120,45,10,0.18)'; g.fillRect(X(-4.5), Y(-3), 9 * S, 6 * S);
    // 코트 매트: 이음매와 미세한 입자, 신발 자국
    for (let i = 0; i < 26000; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${Math.random() * 0.05})`; g.fillRect(Math.random() * c.width, Math.random() * c.height, 1 + Math.random() * 2, 1 + Math.random() * 2); }
    g.fillStyle = 'rgba(0,0,0,0.10)'; for (let x = -9; x <= 9; x += 1.5) g.fillRect(X(x), 0, 1.5, c.height);
    const r = document.createElement('canvas'); r.width = 512; r.height = 853; const rg = r.getContext('2d') as CanvasRenderingContext2D;
    rg.fillStyle = 'rgb(0,150,0)'; rg.fillRect(0, 0, 512, 853);
    for (let i = 0; i < 420; i++) {
      const px = Math.random() * 512, py = Math.random() * 853, rad = 8 + Math.random() * 46; const s = rg.createRadialGradient(px, py, 0, px, py, rad); const v = Math.random() < 0.5 ? 205 : 110; s.addColorStop(0, `rgba(0,${v},0,0.35)`); s.addColorStop(1, `rgba(0,${v},0,0)`); rg.fillStyle = s; rg.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    }
    for (let i = 0; i < 150; i++) { const px = X((Math.random() - 0.5) * 9), py = Y((Math.random() - 0.5) * 18); g.strokeStyle = `rgba(20,14,10,${0.015 + Math.random() * 0.03})`; g.lineWidth = 1 + Math.random() * 2.5; g.beginPath(); g.moveTo(px, py); g.quadraticCurveTo(px + Math.random() * 20 - 10, py + Math.random() * 20 - 10, px + Math.random() * 50 - 25, py + Math.random() * 50 - 25); g.stroke(); }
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
    return { map: tex, rough: new THREE.CanvasTexture(r) };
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

type Seat = { x: number; y: number; z: number; ry: number; empty: boolean };
const ROWS = 9;
function seats(): Seat[] {
  const out: Seat[] = []; let n = 0;
  const add = (x: number, y: number, z: number, ry: number) => out.push({ x, y, z, ry, empty: Math.abs(Math.sin(++n * 91.7) * 9871.3) % 1 < 0.12 });
  for (let r = 0; r < ROWS; r++) {
    const y = 1.25 + r * 0.55;
    for (const s of [-1, 1]) {
      for (let z = -17; z <= 17; z += 0.62) if (Math.abs(Math.abs(z) - 6) > 0.7) add(s * (12.2 + r * 0.9), y, z, -s * Math.PI / 2);
      for (let x = -11; x <= 11; x += 0.62) if (Math.abs(x) > 0.8) add(x, y, s * (18.7 + r * 0.9), s > 0 ? Math.PI : 0);
    }
  }
  return out;
}

/** 앉은 관중 한 명의 저해상도 몸. aPart: 0 상의, 1 피부, 2 머리카락, 3 바지. aArm: 응원할 때 들어 올리는 팔 */
function fanGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, part: number, arm = 0) => {
    const n = g.getAttribute('position').count;
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(new Array(n).fill(part), 1)); g.setAttribute('aArm', new THREE.Float32BufferAttribute(new Array(n).fill(arm), 1));
    parts.push(g);
  };
  const limb = (a: [number, number, number], b: [number, number, number], r0: number, r1: number, seg = 5) => {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b); const g = new THREE.CylinderGeometry(r1, r0, A.distanceTo(B), seg, 1);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize())); const c = A.add(B).multiplyScalar(0.5); g.translate(c.x, c.y, c.z);
    return g;
  };
  const torso = new THREE.CylinderGeometry(0.19, 0.15, 0.5, 8, 1); torso.scale(1, 1, 0.62); torso.translate(0, 0.7, 0); add(torso, 0);
  const yoke = new THREE.SphereGeometry(0.19, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2); yoke.scale(1, 0.42, 0.62); yoke.translate(0, 0.95, 0); add(yoke, 0);
  add(limb([0, 0.98, 0], [0, 1.1, 0.012], 0.05, 0.046), 1);
  const head = new THREE.SphereGeometry(0.1, 9, 7); head.scale(0.88, 1.16, 1); head.translate(0, 1.19, 0.018); add(head, 1);
  const hair = new THREE.SphereGeometry(0.107, 9, 5, 0, Math.PI * 2, 0, Math.PI * 0.56); hair.scale(0.92, 1.14, 1.02); hair.rotateX(-0.42); hair.translate(0, 1.2, 0.006); add(hair, 2);
  for (const s of [-1, 1]) {
    add(limb([s * 0.2, 0.94, 0], [s * 0.235, 0.68, 0.06], 0.052, 0.042), 0, 1);
    add(limb([s * 0.235, 0.68, 0.06], [s * 0.12, 0.57, 0.27], 0.036, 0.03), 1, 1);
    add(limb([s * 0.09, 0.47, 0], [s * 0.11, 0.47, 0.42], 0.078, 0.06), 3); add(limb([s * 0.11, 0.47, 0.42], [s * 0.11, 0.04, 0.4], 0.056, 0.042), 3);
  }
  for (const g of parts) g.deleteAttribute('uv');
  return mergeGeometries(parts);
}

const FAN_SKIN = ['#e3bda2', '#d3a585', '#c08f6e', '#ecccb6'], FAN_HAIR = ['#191412', '#2a1d16', '#3b2a20', '#101013'], FAN_WEAR = ['#2b3344', '#6d7688', '#b9bfca', '#1d2230', '#5d3a40', '#3f5a4c', '#8a7660', '#e4e6ea'];
/** 관중과 좌석: 인스턴스 메시로 그리고, 응원 동작은 버텍스 셰이더에서 처리한다. */
function Crowd({ home, away }: { home: string; away: string }) {
  const excite = useRef({ value: 0 }); const time = useRef({ value: 0 });
  const point = useMatch((s) => s.banner?.id);
  useEffect(() => { if (point) excite.current.value = 1; }, [point]);
  const { fans, chairs } = useMemo(() => {
    const all = seats(); const people = all.filter((s) => !s.empty); const o = new THREE.Object3D();
    const rnd = (i: number, k: number) => Math.abs(Math.sin(i * 127.1 + k * 311.7) * 43758.5453) % 1; const pick = (a: string[], r: number) => a[Math.floor(r * a.length)] as string;
    const geo = fanGeometry(); const skin = new Float32Array(people.length * 3), hair = new Float32Array(people.length * 3);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.9 }); const uE = excite.current, uT = time.current;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uE = uE; sh.uniforms.uT = uT;
      sh.vertexShader = `attribute float aPart; attribute float aArm; attribute vec3 aSkin; attribute vec3 aHair; varying float vPart; varying vec3 vSkin; varying vec3 vHair; uniform float uE; uniform float uT;\n${sh.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
        vPart = aPart; vSkin = aSkin; vHair = aHair; float ph = float(gl_InstanceID) * 1.618; float r1 = fract(ph * 0.37), r2 = fract(ph * 0.73);
        float up = smoothstep(0.05, 0.4, uE) * step(0.3, r1);
        float beat = sin(uT * (7.0 + r2 * 4.0) + ph);
        if (aArm > 0.5) { float an = -up * (2.3 + 0.35 * beat) - (1.0 - up) * step(0.75, r2) * (0.35 + 0.12 * beat); vec3 q = transformed - vec3(0.0, 0.94, 0.0); transformed = vec3(q.x, q.y * cos(an) - q.z * sin(an), q.y * sin(an) + q.z * cos(an)) + vec3(0.0, 0.94, 0.0); }
        if (aPart < 2.5) transformed.y += up * (0.1 + 0.07 * abs(beat));
        transformed.x += sin(uT * (0.5 + r1) + ph) * 0.02 * transformed.y; transformed.z += sin(uT * 0.7 + ph * 2.0) * 0.015 * transformed.y;`);
      sh.fragmentShader = `varying float vPart; varying vec3 vSkin; varying vec3 vHair;\n${sh.fragmentShader}`.replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = vPart < 0.5 ? diffuseColor.rgb : vPart < 1.5 ? vSkin : vPart < 2.5 ? vHair : vec3(0.02, 0.025, 0.04);`);
    };
    const f = new THREE.InstancedMesh(geo, mat, people.length); const h = new THREE.Color(home), a = new THREE.Color(away), c = new THREE.Color();
    people.forEach((p, i) => {
      o.position.set(p.x + (rnd(i, 1) - 0.5) * 0.08, p.y - 0.02, p.z + (rnd(i, 2) - 0.5) * 0.08); o.rotation.set(0, p.ry + (rnd(i, 3) - 0.5) * 0.5, 0); o.scale.setScalar(0.9 + rnd(i, 4) * 0.16); o.updateMatrix(); f.setMatrixAt(i, o.matrix);
      // 응원석: 같은 편 색 티셔츠를 입은 사람이 절반쯤 된다
      f.setColorAt(i, rnd(i, 5) < 0.48 ? (p.z > 0 ? h : a) : c.set(pick(FAN_WEAR, rnd(i, 6))));
      c.set(pick(FAN_SKIN, rnd(i, 7))).toArray(skin, i * 3); c.set(pick(FAN_HAIR, rnd(i, 8))).toArray(hair, i * 3);
    });
    geo.setAttribute('aSkin', new THREE.InstancedBufferAttribute(skin, 3)); geo.setAttribute('aHair', new THREE.InstancedBufferAttribute(hair, 3));
    const back = new THREE.BoxGeometry(0.5, 0.42, 0.05); back.translate(0, 0.68, -0.2); const pad = new THREE.BoxGeometry(0.5, 0.06, 0.42); pad.translate(0, 0.38, 0.02);
    const ch = new THREE.InstancedMesh(mergeGeometries([back, pad]), new THREE.MeshStandardMaterial({ color: '#24407c', roughness: 0.55 }), all.length);
    all.forEach((p, i) => { o.position.set(p.x, p.y, p.z); o.rotation.set(0, p.ry, 0); o.scale.setScalar(1); o.updateMatrix(); ch.setMatrixAt(i, o.matrix); });
    f.frustumCulled = ch.frustumCulled = false;
    return { fans: f, chairs: ch };
  }, [home, away]);
  useEffect(() => () => { for (const m of [fans, chairs]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose(); } }, [fans, chairs]);
  useFrame((_, dt) => { time.current.value += dt; excite.current.value = Math.max(0, excite.current.value - dt / 3.2); });
  return <><primitive object={fans} /><primitive object={chairs} /></>;
}

function Stands() {
  const steps = useMemo(() => Array.from({ length: ROWS }, (_, r) => r), []);
  return (
    <group>
      {[-1, 1].flatMap((s) => steps.map((r) => (
        <group key={`${s}${r}`}>
          <mesh position={[s * (12.3 + r * 0.9), (1.25 + r * 0.55) / 2, 0]} receiveShadow><boxGeometry args={[0.9, 1.25 + r * 0.55, 36 + r * 1.8]} /><meshStandardMaterial color={r % 2 ? '#4a5061' : '#535a6c'} roughness={0.92} /></mesh>
          <mesh position={[0, (1.25 + r * 0.55) / 2, s * (18.8 + r * 0.9)]}><boxGeometry args={[23.7 + r * 1.8, 1.25 + r * 0.55, 0.9]} /><meshStandardMaterial color={r % 2 ? '#4a5061' : '#535a6c'} roughness={0.92} /></mesh>
        </group>
      )))}
    </group>
  );
}

/** 벽, 지붕 트러스, 조명 장비, 천장에서 내려온 배너 */
function Hall({ home, away }: { home: string; away: string }) {
  const { truss, lamps, glow } = useMemo(() => {
    const bars: THREE.BufferGeometry[] = []; const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    const bar = (a: THREE.Vector3, b: THREE.Vector3, r: number) => { const g = new THREE.CylinderGeometry(r, r, a.distanceTo(b), 4, 1, true); q.setFromUnitVectors(up, b.clone().sub(a).normalize()); g.applyMatrix4(m.makeRotationFromQuaternion(q)); const c = a.clone().add(b).multiplyScalar(0.5); g.translate(c.x, c.y, c.z); bars.push(g); };
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    for (const z of [-18, -12, -6, 0, 6, 12, 18]) {
      bar(V(-21, 15, z), V(21, 15, z), 0.09); bar(V(-21, 16.6, z), V(21, 16.6, z), 0.09);
      for (let x = -21; x < 21; x += 2.1) { bar(V(x, 15, z), V(x + 1.05, 16.6, z), 0.045); bar(V(x + 1.05, 16.6, z), V(x + 2.1, 15, z), 0.045); }
    }
    for (const x of [-9, -3.2, 3.2, 9]) bar(V(x, 14.5, -21), V(x, 14.5, 21), 0.07);
    const spots: [number, number][] = []; for (const x of [-9, -3.2, 3.2, 9]) for (const z of [-15, -9, -3, 3, 9, 15]) spots.push([x, z]);
    const lamp = new THREE.InstancedMesh(new THREE.BoxGeometry(2, 0.16, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color('#fffaf0').multiplyScalar(2.2), toneMapped: false }), spots.length); spots.forEach(([x, z], i) => lamp.setMatrixAt(i, m.makeTranslation(x, 14.2, z)));
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d') as CanvasRenderingContext2D; const grad = g.createRadialGradient(64, 64, 2, 64, 64, 64); grad.addColorStop(0, 'rgba(255,250,235,.9)'); grad.addColorStop(0.18, 'rgba(255,245,225,.28)'); grad.addColorStop(1, 'rgba(255,240,220,0)'); g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    const pts = new THREE.BufferGeometry().setFromPoints(spots.map(([x, z]) => V(x, 14, z)));
    return { truss: mergeGeometries(bars), lamps: lamp, glow: { pts, tex: new THREE.CanvasTexture(c) } };
  }, []);
  const banners = useMemo(() => [home, away].map((color, i) => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 512; const g = c.getContext('2d') as CanvasRenderingContext2D;
    g.fillStyle = color; g.fillRect(0, 0, 256, 512); g.fillStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.moveTo(0, 512); g.lineTo(256, 300); g.lineTo(256, 512); g.fill();
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '700 150px "Barlow Condensed", sans-serif'; g.fillText('CV', 128, 210); g.font = '700 46px "Barlow Condensed", sans-serif'; g.fillText(i ? 'AWAY' : 'HOME', 128, 300);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }), [home, away]);
  useEffect(() => () => { truss.dispose(); lamps.geometry.dispose(); (lamps.material as THREE.Material).dispose(); lamps.dispose(); glow.pts.dispose(); glow.tex.dispose(); }, [truss, lamps, glow]);
  useEffect(() => () => { for (const t of banners) t.dispose(); }, [banners]);
  return (
    <group>
      <mesh position={[0, 8.5, 0]}><boxGeometry args={[44, 17.4, 56]} /><meshStandardMaterial color="#3b4660" emissive="#1c2436" roughness={0.95} side={THREE.BackSide} /></mesh>
      <mesh geometry={truss}><meshStandardMaterial color="#8d97a8" metalness={0.55} roughness={0.45} /></mesh>
      <primitive object={lamps} />
      <points geometry={glow.pts}><pointsMaterial map={glow.tex} size={7} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} opacity={0.55} fog={false} /></points>
      {[-1, 1].flatMap((s) => [-13, -6.5, 6.5, 13].map((z) => (
        <mesh key={`${s}${z}`} position={[s * 20.9, 10.6, z]} rotation={[0, -s * Math.PI / 2, 0]}><planeGeometry args={[2.1, 4.2]} /><meshStandardMaterial map={banners[z > 0 ? 0 : 1]} roughness={0.9} /></mesh>
      )))}
    </group>
  );
}

const REFEREES = [{ x: 6.35, y: 1.62, z: 0, f: -Math.PI / 2 }, { x: -6.2, y: 0, z: 0.4, f: Math.PI / 2 }];
/** 주심(심판대 위)과 부심. 방송 시점 카메라를 가리지 않게 주심은 항상 카메라 반대편에 선다 */
function Referees({ side }: { side: 0 | 1 }) {
  const kit = useMemo<Kit>(() => ({ shirt: '#e8ebf1', ink: '#1a2747', shorts: '#1a2747', pants: '#151c30', number: null, name: '', team: '' }), []);
  const frame = useRef(emptyFrame());
  REFEREES.forEach((r, i) => { const a = frame.current.actors[0][i]; if (a) { a.x = r.x; a.y = r.y; a.z = r.z; a.facing = r.f; a.anim = 'idle'; } });
  const people = useMemo(() => REFEREES.map((_, i): MatchPlayer => ({ id: `referee-${i}`, name: '', number: 0, position: 'S', heightCm: 180, stats: { attack: 0, serve: 0, receive: 0, toss: 0, block: 0, defense: 0, jump: 0, speed: 0, reaction: 0 }, traits: [] })), []);
  const team = useMemo(() => ({ name: '', color: '#ffffff', accent: '#1a2747', starters: [], libero: null, bench: [] }), []);
  return (
    <group rotation={[0, side === 0 ? Math.PI : 0, 0]}>
      {people.map((p, i) => <Actor key={p.id} side={0} slot={i} who={p} team={team} gender="M" frame={frame} kit={kit} />)}
      <group position={[6.35, 0, 0]}>
        <mesh position={[0, 1.57, 0]} castShadow receiveShadow><boxGeometry args={[0.72, 0.07, 0.72]} /><meshStandardMaterial color="#20304f" roughness={0.6} /></mesh>
        {[-1, 1].flatMap((x) => [-1, 1].map((z) => <mesh key={`${x}${z}`} position={[x * 0.36, 0.78, z * 0.34]} rotation={[z * 0.05, 0, -x * 0.06]} castShadow><cylinderGeometry args={[0.025, 0.03, 1.6, 8]} /><meshStandardMaterial color="#c4ccd8" metalness={0.7} roughness={0.35} /></mesh>))}
        {[0.35, 0.72, 1.09].map((y) => <mesh key={y} position={[0.4, y, 0]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.018, 0.018, 0.7, 6]} /><meshStandardMaterial color="#c4ccd8" metalness={0.7} roughness={0.35} /></mesh>)}
        <mesh position={[-0.37, 2.08, 0]}><boxGeometry args={[0.03, 1, 0.74]} /><meshStandardMaterial color="#1c3f86" roughness={0.75} /></mesh>
      </group>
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

export function Arena({ netHeight, names, colors, side }: { side: 0 | 1; netHeight: number; names: [string, string]; colors: [string, string] }) {
  const court = useCourtTexture();
  return (
    <>
      <color attach="background" args={['#1a2233']} />
      <fog attach="fog" args={['#1d2638', 30, 95]} />
      <StageLights />
      <Hall home={colors[0]} away={colors[1]} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow><planeGeometry args={[18, 30]} /><meshPhysicalMaterial map={court.map} roughnessMap={court.rough} roughness={0.8} specularIntensity={0.7} clearcoat={0.16} clearcoatRoughness={0.3} /></mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]}><planeGeometry args={[80, 80]} /><meshStandardMaterial color="#2a3a55" roughness={0.6} /></mesh>
      <Net height={netHeight} />
      <Suspense fallback={null}><Referees side={side} /></Suspense>
      <LedBoards home={colors[0]} away={colors[1]} />
      <Stands />
      <Crowd home={colors[0]} away={colors[1]} />
      <Jumbotron names={names} colors={colors} />
    </>
  );
}
export const FREE_ZONE = COURT.freeZoneX;
