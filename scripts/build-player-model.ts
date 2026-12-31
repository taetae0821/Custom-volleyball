/**
 * 배구 선수 모델(남/여 스킨드 메시 + 동작 13종 + 얼굴/체형 변형 + 텍스처)을 만들어 GLB 로 내보낸다. 실행: npm run model
 * 몸, 피부, 눈썹, 머리카락 일부는 MakeHuman 의 CC0 자산이고 유니폼·보호대·신발·동작은 이 스크립트가 만든다. 설치된 Chrome 이 필요하다.
 * 정면은 +z, 발바닥은 y=0, 기준 신장 1.90m.
 */
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { buildHuman, MH_HAIR, type Sex } from './model/human';
import { openImages } from './model/images';
import { assetDir } from './model/makehuman';
import { buildClips, buildRig } from './model/rig';
import { encodeShapes } from './model/shapes';
import { clothNormal, eyeTexture, hairTexture } from './model/textures';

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
/** 클라이언트의 game/scene/look.ts 가 같은 이름으로 부른다 */
const SKINS: Record<Sex, Record<string, string>> = {
  M: { asian1: 'young_asian_male', asian2: 'middleage_asian_male', white1: 'young_caucasian_male', white2: 'young_caucasian_male2', black1: 'young_african_male' },
  F: { asian1: 'young_asian_female', asian2: 'middleage_asian_female', white1: 'young_caucasian_female', white2: 'young_caucasian_female2', black1: 'young_african_female' },
};
async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  const dir = await assetDir(); const img = await openImages(); const png = (d: string) => `${d}/${readdirSync(d).find((f) => f.endsWith('.png') && !f.includes('normal')) ?? ''}`;
  const save = (n: string, b: Buffer) => { writeFileSync(`${OUT}/${n}`, b); console.log(`${n} ${(b.length / 1024).toFixed(0)}KB`); };
  try {
    for (const sex of ['M', 'F'] as Sex[]) {
      const { joints, parts, skinUv, shapes } = await buildHuman(sex);
      const { bones, skeleton } = buildRig(joints);
      const root = new THREE.Group(); root.name = 'Player';
      root.add(bones.get('hips') as THREE.Bone);
      root.updateMatrixWorld(true);
      const info: string[] = [];
      for (const [name, part] of Object.entries(parts)) {
        const g = part.mesh.geometry({ color: part.color });
        const m = new THREE.SkinnedMesh(g, new THREE.MeshStandardMaterial({ name, metalness: 0, roughness: 0.7, vertexColors: part.color !== undefined }));
        m.name = name; root.add(m); m.bind(skeleton, new THREE.Matrix4());
        info.push(`${name} ${part.mesh.t.length}`);
      }
      const s = sex.toLowerCase();
      save(`player_${s}.glb`, Buffer.from((await new GLTFExporter().parseAsync(root, { binary: true, animations: buildClips(joints), onlyVisible: false })) as ArrayBuffer));
      save(`shape_${s}.bin`, encodeShapes(shapes, Object.fromEntries(Object.entries(parts).map(([n, p]) => [n, p.mesh.v]))));
      console.log(`  삼각형: ${info.join(', ')}`);
      for (const [n, d] of Object.entries(SKINS[sex])) save(`skin_${s}_${n}.webp`, await img.skin(png(`${dir}/skins/${d}`), skinUv));
    }
    for (const h of new Set([...MH_HAIR.M, ...MH_HAIR.F])) save(`hair_${h}.webp`, await img.hair(png(`${dir}/hair/${h}`)));
    save('brows.webp', await img.brows(Array.from({ length: 12 }, (_, i) => png(`${dir}/eyebrows/eyebrow${String(i + 1).padStart(3, '0')}`))));
    save('lashes_m.webp', await img.lashes(png(`${dir}/eyelashes/eyelashes04`))); save('lashes_f.webp', await img.lashes(png(`${dir}/eyelashes/eyelashes01`)));
    save('eye.png', eyeTexture()); save('hair.png', hairTexture()); save('cloth_n.png', clothNormal());
  } finally { await img.close(); }
}
main().catch((e: unknown) => { console.error(e); process.exit(1); });
