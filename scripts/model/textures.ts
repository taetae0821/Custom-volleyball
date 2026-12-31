import * as THREE from 'three';
import { encodePng } from './png';
import { noise } from './mesh';
import type { Sex, SkinPaint } from './human';

const clamp = (x: number) => Math.max(0, Math.min(1, x)); const ss = THREE.MathUtils.smoothstep;
type C3 = [number, number, number];
const mix = (a: C3, b: C3, t: number): C3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** 피부색에 곱하는 텍스처: 입술, 눈썹, 홍조, 두피, 수염 자국 */
export function skinTexture(sex: Sex, s: SkinPaint, N = 1024): Buffer {
  const img = new Uint8Array(N * N * 3).fill(255); const hit = new Uint8Array(N * N);
  const { eye, eyeR, joints: J } = s; const p = new THREE.Vector3(); const M = sex === 'M';
  const shade = (lip: number, head: number): C3 => {
    let c: C3 = [1, 0.985, 0.975];
    const m = noise(p.x * 45, p.y * 45, p.z * 45) * 0.6 + noise(p.x * 110, p.y * 110, p.z * 110) * 0.4;
    c = mix(c, [0.955, 0.9, 0.87], clamp(0.35 + m * 0.5));
    const blush = (x: number, y: number, z: number, r: number, k: number) => { c = mix(c, [0.97, 0.78, 0.74], k * Math.exp(-((Math.abs(p.x) - x) ** 2 + (p.y - y) ** 2 + (p.z - z) ** 2) / (r * r))); };
    for (const j of [J.foreL, J.shinL]) blush(j.x, j.y, j.z, 0.05, 0.35);
    if (p.x !== 0 && Math.abs(p.x) > J.handL.x * 0.97) c = mix(c, [0.98, 0.86, 0.82], 0.4);
    if (head < 0.4) return c;
    const ax = Math.abs(p.x), ex = eye.x, front = p.z > eye.z - 0.03;
    blush(0.036, eye.y - 0.034, eye.z + 0.005, 0.02, 0.32); blush(0, eye.y - 0.036, eye.z + 0.035, 0.012, 0.3); blush(0.078, eye.y - 0.01, eye.z - 0.085, 0.022, 0.4);
    if (M && front) c = mix(c, [0.86, 0.87, 0.88], 0.3 * ss(eye.y - 0.045 - p.y, 0, 0.02) * ss(p.y, eye.y - 0.14, eye.y - 0.11));
    if (front) {
      c = mix(c, M ? [0.83, 0.56, 0.53] : [0.86, 0.46, 0.47], ss(lip, 0.3, 0.62) * (M ? 0.8 : 0.95));
      // 입술 사이 선
      // 눈꺼풀 가장자리와 쌍꺼풀 그늘
      const de = Math.hypot(ax - ex, p.y - eye.y, p.z - eye.z) / eyeR;
      c = mix(c, [0.36, 0.25, 0.22], 0.75 * (1 - ss(de, 1.0, 1.13)) * (p.y > eye.y ? 1 : 0.5));
      c = mix(c, [0.8, 0.64, 0.6], 0.45 * Math.exp(-(((ax - ex) / 0.018) ** 2) - ((p.y - eye.y - 0.004) / 0.011) ** 2));
      // 눈썹: 바깥으로 갈수록 가늘고 살짝 내려간다
      const t = (ax - (ex - 0.0165)) / 0.043;
      if (t > -0.1 && t < 1.1) {
        const cy = eye.y + (M ? 0.0195 : 0.021) + 0.0055 * Math.sin(clamp(t) * 2.5) - 0.004 * clamp(t) ** 3; const h = (M ? 0.0046 : 0.0032) * (1 - 0.6 * clamp(t) ** 2) * ss(t, -0.1, 0.12) * (1 - ss(t, 0.85, 1.08));
        const strand = 0.72 + 0.5 * noise((ax * 0.8 + (p.y - cy) * 1.1) * 1500, p.y * 260);
        c = mix(c, [0.16, 0.12, 0.105], clamp((1 - ss(Math.abs(p.y - cy), h * 0.35, h * 1.15)) * strand * (M ? 0.95 : 0.85)));
      }
    }
    // 머리카락 밑 두피는 어둡게 해서 틈이 보이지 않게 한다
    const a = Math.abs(Math.atan2(p.x, p.z - (eye.z - 0.075)));
    const y0 = eye.y + (a < 0.9 ? (M ? 0.069 : 0.061) : a < 1.35 ? 0.03 : a < 1.9 ? 0.034 : -0.035);
    if (!(ax > 0.071 && a > 1.1 && a < 2.1 && p.y < eye.y + 0.03)) c = mix(c, [0.2, 0.16, 0.15], 0.92 * ss(p.y + 0.004 * noise(p.x * 300, p.y * 300, p.z * 300), y0, y0 + 0.012));
    return c;
  };
  for (const t of s.tris) {
    const V = t.v.map((i) => s.verts[i]) as [SkinPaint['verts'][number], SkinPaint['verts'][number], SkinPaint['verts'][number]];
    const x = t.uv.map((u) => u[0] * N), y = t.uv.map((u) => u[1] * N) as [number, number, number]; const [x0, x1, x2] = x as [number, number, number]; const [y0, y1, y2] = y as [number, number, number];
    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0); if (Math.abs(area) < 1e-9) continue;
    const L = t.v.map((i) => s.lips[i] as number); const H = V.map((v) => v.w.get('head') ?? 0);
    const pad = 2.5;
    for (let py = Math.max(0, Math.floor(Math.min(y0, y1, y2) - pad)); py <= Math.min(N - 1, Math.max(y0, y1, y2) + pad); py++) for (let px = Math.max(0, Math.floor(Math.min(x0, x1, x2) - pad)); px <= Math.min(N - 1, Math.max(x0, x1, x2) + pad); px++) {
      const qx = px + 0.5, qy = py + 0.5;
      let b1 = ((qx - x0) * (y2 - y0) - (x2 - x0) * (qy - y0)) / area, b2 = ((x1 - x0) * (qy - y0) - (qx - x0) * (y1 - y0)) / area; let b0 = 1 - b1 - b2;
      const inside = b0 >= -1e-4 && b1 >= -1e-4 && b2 >= -1e-4; const k = py * N + px;
      if (!inside) {
        if (hit[k]) continue;
        b0 = Math.max(0, b0); b1 = Math.max(0, b1); b2 = Math.max(0, b2); const q = b0 + b1 + b2; b0 /= q; b1 /= q; b2 /= q;
        if (Math.hypot(b0 * x0 + b1 * x1 + b2 * x2 - qx, b0 * y0 + b1 * y1 + b2 * y2 - qy) > pad) continue;
      }
      p.set(0, 0, 0).addScaledVector(V[0].p, b0).addScaledVector(V[1].p, b1).addScaledVector(V[2].p, b2);
      const c = shade(b0 * (L[0] as number) + b1 * (L[1] as number) + b2 * (L[2] as number), b0 * (H[0] as number) + b1 * (H[1] as number) + b2 * (H[2] as number));
      for (let i = 0; i < 3; i++) img[k * 3 + i] = Math.round(clamp(c[i] as number) * 255);
      hit[k] = inside ? 1 : 0;
    }
  }
  return encodePng(N, N, img);
}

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
