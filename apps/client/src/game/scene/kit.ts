import * as THREE from 'three';

export interface Kit { shirt: string; ink: string; shorts: string; number: number | null; name: string; team: string; /** 긴바지 색. 심판만 입는다 */ pants?: string }

const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return { c, g: c.getContext('2d') as CanvasRenderingContext2D }; };
const texture = (c: HTMLCanvasElement) => { const t = new THREE.CanvasTexture(c); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
const tone = (hex: string, l: number) => `#${new THREE.Color(hex).offsetHSL(0, 0, l).getHexString()}`;

/**
 * 유니폼 상의. 왼쪽 절반이 앞판, 오른쪽 절반이 뒤판이다.
 * 가로는 몸 중심에서 ±0.5m, 세로는 높이 1.66m(위)~0.9m(아래). 실제 구단 유니폼 디자인은 쓰지 않는다.
 */
export function jerseyTexture(k: Kit): THREE.CanvasTexture {
  const W = 1024, H = 780; const { c, g } = canvas(W * 2, H);
  const Y = (y: number) => ((1.66 - y) / 0.76) * H; const S = W; // 1m = W px
  for (const back of [false, true]) {
    g.save(); g.translate(back ? W : 0, 0); g.beginPath(); g.rect(0, 0, W, H); g.clip();
    const cx = W / 2; const X = (x: number) => cx + x * S;
    const base = g.createLinearGradient(0, 0, 0, H); base.addColorStop(0, tone(k.shirt, 0.02)); base.addColorStop(0.55, k.shirt); base.addColorStop(1, tone(k.shirt, -0.07));
    g.fillStyle = base; g.fillRect(0, 0, W, H);
    // 어깨에서 옆구리로 떨어지는 배색
    for (const s of [-1, 1]) {
      g.fillStyle = tone(k.shirt, -0.1); g.beginPath(); g.moveTo(X(s * 0.16), Y(1.4)); g.quadraticCurveTo(X(s * 0.105), Y(1.2), X(s * 0.12), Y(0.9)); g.lineTo(X(s * 0.3), Y(0.9)); g.lineTo(X(s * 0.3), Y(1.4)); g.fill();
      g.strokeStyle = k.ink; g.lineWidth = 7; g.beginPath(); g.moveTo(X(s * 0.16), Y(1.4)); g.quadraticCurveTo(X(s * 0.105), Y(1.2), X(s * 0.12), Y(0.9)); g.stroke();
    }
    // 가는 사선 무늬
    g.globalAlpha = 0.05; g.strokeStyle = '#ffffff'; g.lineWidth = 3; for (let i = -H; i < W; i += 22) { g.beginPath(); g.moveTo(i, H); g.lineTo(i + H, 0); g.stroke(); } g.globalAlpha = 1;
    g.fillStyle = k.ink; g.textAlign = 'center'; g.textBaseline = 'middle';
    if (k.number !== null) {
      const outline = tone(k.shirt, -0.18); g.strokeStyle = outline; g.lineJoin = 'round';
      const text = (s: string, y: number, font: string, max: number, lw: number) => { g.font = font; g.lineWidth = lw; g.strokeText(s, cx, Y(y), max); g.fillText(s, cx, Y(y), max); };
      if (back) { text(k.name, 1.448, '800 50px "Pretendard Variable", Pretendard, sans-serif', 230, 6); text(String(k.number), 1.282, '700 262px "Barlow Condensed", sans-serif', 250, 12); } else {
        text(k.team, 1.398, '800 30px "Pretendard Variable", Pretendard, sans-serif', 190, 4); text(String(k.number), 1.302, '700 142px "Barlow Condensed", sans-serif', 170, 8);
      }
    } else { g.fillStyle = tone(k.shirt, -0.5); g.fillRect(X(0.07), Y(1.4), 0.06 * S, 0.035 * S); }
    g.restore();
  }
  return texture(c);
}

/** 반바지. 가로는 ±0.3m, 세로는 1.16m~0.7m */
export function shortsTexture(k: Kit): THREE.CanvasTexture {
  const W = 256, H = 196; const { c, g } = canvas(W * 2, H);
  g.fillStyle = k.shorts; g.fillRect(0, 0, W * 2, H);
  for (const o of [0, W]) for (const s of [-1, 1]) {
    const x = o + W / 2 + s * 0.158 * (W / 0.6); g.fillStyle = k.shirt; g.fillRect(x - 5 + s * 5, 0, 13, H); g.fillStyle = k.ink; g.fillRect(x - 6 + s * -2, 0, 3, H);
  }
  if (k.number !== null) { g.fillStyle = k.ink; g.font = '700 34px "Barlow Condensed", sans-serif'; g.textAlign = 'center'; g.fillText(String(k.number), W / 2 + 0.085 * (W / 0.6), ((1.16 - 0.9) / 0.46) * H); }
  return texture(c);
}
