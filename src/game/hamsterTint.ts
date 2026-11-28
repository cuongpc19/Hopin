// HAMSTER MANG MÀU MẨU NÓ NHẶT (user 2026-11-22: "cái màu của con Hamster là màu mà nó gắp luôn
// nhé. Hiện tại là mỗi dây ở đầu thì khó nhìn").
//
// Đổi màu LÔNG của sprite sheet gốc (public/art/hamster/ham-walk-src.png, lông cam
// rgb(246,165,55)) sang màu đích, giữ độ sáng tương đối để còn bóng đổ. Viền nâu, mắt, tai/chân
// hồng và bụng kem giữ nguyên — mặt vẫn rõ trên cả hamster đen. Băng đô xanh → trắng kem.
// Không dùng setTint cả con: tint nhân màu làm đục nét viền (memory pixel-flow-art-pipeline).
//
// Mỗi màu dựng MỘT lần thành spritesheet `ham-c<id>` (12 khung 96×96: hàng 1 đi xuống, hàng 2 đi
// lên, hàng 3 đi ngang).
import Phaser from "phaser";
import { COLORS } from "./palette";

export const HAM_SRC = "ham-walk-src";
export const HAM_FRAME = 96;
const L0 = 174; // độ sáng tông lông chính

export function hamsterSheet(scene: Phaser.Scene, colorId: number): string {
  const key = `ham-c${colorId}`;
  if (scene.textures.exists(key)) return key;
  const src = scene.textures.get(HAM_SRC).getSourceImage() as HTMLImageElement;
  const cv = document.createElement("canvas");
  cv.width = src.width;
  cv.height = src.height;
  const g = cv.getContext("2d")!;
  g.drawImage(src, 0, 0);
  const d = g.getImageData(0, 0, cv.width, cv.height), p = d.data;
  const hex = COLORS[colorId] ?? 0xffffff;
  const tr = hex >> 16, tg = (hex >> 8) & 255, tb = hex & 255;
  const cl = (v: number) => Math.max(0, Math.min(1, v));
  for (let i = 0; i < p.length; i += 4) {
    if (!p[i + 3]) continue;
    const r = p[i], gg = p[i + 1], b = p[i + 2];
    const L = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
    const kG = cl((gg - Math.max(r, b) - 40) / 110); // băng đô xanh lá phẳng
    if (kG > 0) {
      const f = Math.min(1.05, L / 177);
      p[i] = r + (Math.min(255, 255 * f) - r) * kG;
      p[i + 1] = gg + (Math.min(255, 248 * f) - gg) * kG;
      p[i + 2] = b + (Math.min(255, 236 * f) - b) * kG;
      continue;
    }
    const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), v = mx / 255, s = mx ? (mx - mn) / mx : 0;
    let h = 0;
    if (mx !== mn) {
      if (mx === r) h = ((gg - b) / (mx - mn)) % 6;
      else if (mx === gg) h = (b - r) / (mx - mn) + 2;
      else h = (r - gg) / (mx - mn) + 4;
      h = (h * 60 + 360) % 360;
    }
    // Lông = cam (hue 18-50°), đậm (s), không quá tối (v); mép mờ dần để viền không bị răng cưa.
    const wh = h >= 18 && h <= 50 ? 1 : h >= 12 && h < 18 ? (h - 12) / 6 : h > 50 && h <= 58 ? (58 - h) / 8 : 0;
    const w = wh * cl((s - 0.38) / 0.22) * cl((v - 0.28) / 0.12);
    if (w <= 0) continue;
    const f = L / L0;
    p[i] = r + (Math.min(255, tr * f) - r) * w;
    p[i + 1] = gg + (Math.min(255, tg * f) - gg) * w;
    p[i + 2] = b + (Math.min(255, tb * f) - b) * w;
  }
  g.putImageData(d, 0, 0);
  scene.textures.addSpriteSheet(key, cv as unknown as HTMLImageElement, { frameWidth: HAM_FRAME, frameHeight: HAM_FRAME });
  return key;
}
