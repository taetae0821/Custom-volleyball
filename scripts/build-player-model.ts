/**
 * 배구 선수 모델(남/여 스킨드 메시 + 동작 13종 + 텍스처)을 만들어 GLB 로 내보낸다. 실행: npm run model
 * 몸은 MakeHuman 의 CC0 인체 메시를 변형한 것이고, 유니폼·보호대·신발·머리카락·텍스처·동작은 이 스크립트가 만든다.
 * 정면은 +z, 발바닥은 y=0, 기준 신장 1.90m.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { buildHuman, type Sex } from './model/human';
import { buildClips, buildRig } from './model/rig';
import { clothNormal, eyeTexture, hairTexture, skinTexture } from './model/textures';

// GLTFExporter 가 쓰는 브라우저 API 의 최소 구현
class NodeFileReader {
  result: ArrayBuffer | string | null = null;
  onloadend: (() => void) | null = null;
  readAsArrayBuffer(b: Blob): void { void b.arrayBuffer().then((r) => { this.result = r; this.onloadend?.(); }); }
  readAsDataURL(b: Blob): void {
    void b.arrayBuffer().then((r) => { this.result = `data:${b.type};base64,${Buffer.from(r).toString('base64')}`; this.onloadend?.(); });
  }
}
(globalThis as Record<string, unknown>).FileReader = NodeFileReader;

const OUT = 'apps/client/public/models';
mkdirSync(OUT, { recursive: true });
for (const sex of ['M', 'F'] as Sex[]) {
  const { joints, parts, paint } = await buildHuman(sex);
  const { bones, skeleton } = buildRig(joints);
  const clips = buildClips(joints);
  const root = new THREE.Group(); root.name = 'Player';
  root.add(bones.get('hips') as THREE.Bone);
  root.updateMatrixWorld(true);
  const info: string[] = [];
  for (const [name, part] of Object.entries(parts)) {
    const g = part.mesh.geometry({ morphs: part.morphs, color: part.color });
    const m = new THREE.SkinnedMesh(g, new THREE.MeshStandardMaterial({ name, metalness: 0, roughness: 0.7, vertexColors: part.color !== undefined }));
    m.name = name; root.add(m); m.bind(skeleton, new THREE.Matrix4());
    info.push(`${name} ${part.mesh.t.length}`);
  }
  const glb = (await new GLTFExporter().parseAsync(root, { binary: true, animations: clips, onlyVisible: false })) as ArrayBuffer;
  const f = `${OUT}/player_${sex.toLowerCase()}`;
  writeFileSync(`${f}.glb`, Buffer.from(glb));
  const png = skinTexture(sex, paint); writeFileSync(`${f}_skin.png`, png);
  console.log(`${f}.glb ${(glb.byteLength / 1024).toFixed(0)}KB, skin ${(png.length / 1024).toFixed(0)}KB\n  삼각형: ${info.join(', ')}`);
}
for (const [n, b] of [['eye', eyeTexture()], ['hair', hairTexture()], ['cloth_n', clothNormal()]] as const) { writeFileSync(`${OUT}/${n}.png`, b); console.log(`${n}.png ${(b.length / 1024).toFixed(0)}KB`); }
