import * as THREE from 'three';
import { encodePng } from './png';
import { noise } from './mesh';

const clamp = (x: number) => Math.max(0, Math.min(1, x)); const ss = THREE.MathUtils.smoothstep;
type C3 = [number, number, number];
const mix = (a: C3, b: C3, t: number): C3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export function eyeTexture(N = 128): Buffer {
  const img = new Uint8Array(N * N * 3);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = (x + 0.5) / N - 0.5, dy = (y + 0.5) / N - 0.5; const r = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
    let c: C3 = mix([0.9, 0.88, 0.87], [0.78, 0.68, 0.66], ss(r, 0.3, 0.5));
    const f = 0.5 + 0.5 * noise(a * 9, r * 14); const iris = mix(mix([0.2, 0.11, 0.06], [0.36, 0.21, 0.11], f), [0.07, 0.04, 0.03], ss(r, 0.17, 0.225));
    c = mix(iris, c, ss(r, 0.222, 0.243)); c = mix([0.01, 0.01, 0.012], c, ss(r, 0.088, 0.1));
    if (dy < 0) c = mix(c, [0.3, 0.25, 0.25], 0.55 * ss(-dy, 0.1, 0.24));
    if (Math.hypot(dx + 0.055, dy + 0.065) < 0.026) c = [1, 1, 1];
    img.set(c.map((v) => Math.round(clamp(v) * 255)), (y * N + x) * 3);
  }
  return encodePng(N, N, img);
}

/** 왼쪽 절반: 촘촘한 결. 오른쪽 절반: 끝이 갈라지는 머리카락 다발 4종 (알파) */
export function hairTexture(N = 512): Buffer {
  const img = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N; const k = (y * N + x) * 4;
    const fine = 0.5 + 0.5 * noise(u * 210, v * 3.2, 1); const mid = 0.5 + 0.5 * noise(u * 60, v * 2, 5);
    let l = 0.42 + 0.38 * fine + 0.2 * mid; let a = 1;
    // 헤어라인: 결이 불규칙하게 끊긴다
    if (u < 0.48 && v > 0.88) a = clamp((0.5 + 0.5 * noise(u * 190, v * 5, 6) - (v - 0.88) * 7.5 + 0.12) * 6);
    if (u >= 0.48 && u < 0.5) l = 0.12;
    if (u >= 0.5) {
      const c = ((u - 0.5) * 8) % 1; const id = Math.floor((u - 0.5) * 8); const s = 0.5 + 0.5 * noise(c * 26 + id * 40, v * 1.6, id); const s2 = 0.5 + 0.5 * noise(c * 60 + id * 90, v * 2.6, id + 9);
      const side = ss(c, 0.02, 0.2) * (1 - ss(c, 0.8, 0.98)); const need = 0.12 + 0.62 * v ** 1.6 + (1 - side) * 0.55;
      a = clamp((s * 0.62 + s2 * 0.38 - need) * 7 + 0.5); l = 0.4 + 0.45 * s2 + 0.2 * v;
    }
    img[k] = img[k + 1] = img[k + 2] = Math.round(clamp(l) * 255); img[k + 3] = Math.round(a * 255);
  }
  return encodePng(N, N, img);
}

/** 옷 주름과 직물 결 법선맵. 앞/뒤판 좌표계와 같은 배치를 쓴다 */
export function clothNormal(N = 512): Buffer {
  const h = (x: number, y: number): number => {
    const u = x / N, v = y / N; const cx = ((u * 2) % 1) - 0.5; const ax = Math.abs(cx); const warp = noise(u * 7, v * 5, 2) * 0.35;
    // 가슴 아래로 길게 떨어지는 주름, 겨드랑이에서 비스듬히 당겨지는 주름
    const drape = noise(cx * 15 + warp * 2, v * 2.2, 3) * ss(v, 0.3, 0.95); const pull = noise((v * 9 - ax * 9) + warp, ax * 5 + (cx > 0 ? 9 : 0), 8) * ss(ax, 0.05, 0.16) * (1 - ss(v, 0.35, 0.8));
    return drape * 2.4 + pull * 1.3 + noise(u * 30, v * 22, 4) * 0.12 + Math.sin(x * 1.57) * Math.sin(y * 1.57) * 0.03;
  };
  const img = new Uint8Array(N * N * 3);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const n = new THREE.Vector3((h(x - 1, y) - h(x + 1, y)) * 2.4, (h(x, y + 1) - h(x, y - 1)) * 2.4, 1).normalize();
    img.set([n.x, n.y, n.z].map((c) => Math.round((c * 0.5 + 0.5) * 255)), (y * N + x) * 3);
  }
  return encodePng(N, N, img);
}
