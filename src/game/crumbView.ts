// Vẽ tranh MẨU BÁNH: ảnh pixel liền mạch (không còn ô keycap rời), mỗi điểm ảnh một màu có nhiễu
// sáng ±5% cho ra chất "vụn bánh", cộng một lớp cạnh tối lệch xuống vài px để mỗi mảng có gờ dày
// ở mép dưới (giống tranh khối trong video mẫu). Hamster nhặt mẩu nào thì xoá điểm ảnh của mẩu đó.
import Phaser from "phaser";
import { COLORS, shade } from "./palette";
import type { CrumbBoard } from "./crumb";

export class CrumbView {
  private top: Phaser.Textures.CanvasTexture;
  private side: Phaser.Textures.CanvasTexture;
  private topBuf: ImageData;
  private sideBuf: ImageData;
  private dirty = false;

  constructor(scene: Phaser.Scene, private board: CrumbBoard, x: number, y: number, size: number, depth: number, thick = 3) {
    const { w, h, px } = board;
    for (const k of ["crumb-top", "crumb-side"]) if (scene.textures.exists(k)) scene.textures.remove(k);
    this.top = scene.textures.createCanvas("crumb-top", w, h)!;
    this.side = scene.textures.createCanvas("crumb-side", w, h)!;
    this.top.setFilter(Phaser.Textures.FilterMode.NEAREST);
    this.side.setFilter(Phaser.Textures.FilterMode.NEAREST);
    this.topBuf = this.top.context.createImageData(w, h);
    this.sideBuf = this.side.context.createImageData(w, h);
    const T = this.topBuf.data, S = this.sideBuf.data;
    for (let i = 0; i < w * h; i++) {
      if (px[i] < 0) continue;
      const base = COLORS[px[i]];
      // Băm TRỘN (i×K thuần cho bit cao lặp đều → sọc chéo trên tranh).
      let hs = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b);
      hs = Math.imul(hs ^ (hs >>> 13), 0xc2b2ae35);
      hs = (hs ^ (hs >>> 16)) >>> 0;
      const f = 0.975 + ((hs & 255) / 255) * 0.05; // ±2.5% (trước ±5%) — user 2026-11-22: tranh "rối mắt"
      const r = Math.min(255, ((base >> 16) & 255) * f), g = Math.min(255, ((base >> 8) & 255) * f), b = Math.min(255, (base & 255) * f);
      const c = (r << 16) | (g << 8) | b, s = shade(c, 0.62), o = i * 4;
      T[o] = c >> 16; T[o + 1] = (c >> 8) & 255; T[o + 2] = c & 255; T[o + 3] = 255;
      S[o] = s >> 16; S[o + 1] = (s >> 8) & 255; S[o + 2] = s & 255; S[o + 3] = 255;
    }
    this.dirty = true;
    this.flush();
    const H = (size * h) / w;
    scene.add.image(x, y + thick, "crumb-side").setOrigin(0).setDisplaySize(size, H).setDepth(depth);
    scene.add.image(x, y, "crumb-top").setOrigin(0).setDisplaySize(size, H).setDepth(depth + 0.1);
  }

  erase(k: number) {
    const T = this.topBuf.data, S = this.sideBuf.data;
    for (const p of this.board.patches[k].pix) { T[p * 4 + 3] = 0; S[p * 4 + 3] = 0; }
    this.dirty = true;
  }

  /** Đẩy thay đổi lên GPU — gọi mỗi khung, chỉ làm việc khi có mẩu vừa bị nhặt. */
  flush() {
    if (!this.dirty) return;
    this.top.context.putImageData(this.topBuf, 0, 0);
    this.side.context.putImageData(this.sideBuf, 0, 0);
    this.top.refresh();
    this.side.refresh();
    this.dirty = false;
  }
}
