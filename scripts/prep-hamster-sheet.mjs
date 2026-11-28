// Sprite sheet hamster đi bộ (ChatGPT/Codex vẽ, Manythings/hamster-art/v2/hamster_sheet.png):
// lưới 4 cột × 3 hàng, ô 384×384 — hàng 1 đi xuống (mặt trước), hàng 2 đi lên (lưng), hàng 3 đi
// sang phải (nghiêng; sang trái thì lật). Thu mỗi ô về FRAME px, giữ nguyên vị trí trong ô để
// chân mọi khung cùng một đường đáy.
//
// Ra hai sheet chồng khít: ham-walk.png (thân, băng đô thay bằng xám) và ham-walk-band.png (chỉ
// băng đô, trắng, để Phaser tint theo màu khối). Cùng cách tách với prep-hamster.mjs.
//
//   node scripts/prep-hamster-sheet.mjs
import sharp from "sharp";
import fs from "node:fs";

const SRC = "Manythings/hamster-art/v2/";
const OUT = "public/art/hamster/";
const CELL = 384, COLS = 4, ROWS = 3, FRAME = 96;
fs.mkdirSync(OUT, { recursive: true });

const { data, info } = await sharp(SRC + "hamster_sheet.png").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const W = info.width, H = info.height;
if (W !== CELL * COLS || H !== CELL * ROWS) throw new Error(`sheet ${W}x${H}, cần ${CELL * COLS}x${CELL * ROWS}`);
const body = Buffer.from(data), band = Buffer.alloc(W * H * 4);
for (let i = 0; i < W * H; i++) {
  const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2], a = data[i * 4 + 3];
  const k = Math.max(0, Math.min(1, (g - Math.max(r, b) - 40) / 110));
  if (k <= 0) continue;
  const lum = Math.round(Math.min(255, g * 0.95));
  body[i * 4] = Math.round(r + (lum - r) * k);
  body[i * 4 + 1] = Math.round(g + (lum - g) * k);
  body[i * 4 + 2] = Math.round(b + (lum - b) * k);
  band[i * 4] = band[i * 4 + 1] = band[i * 4 + 2] = 255;
  band[i * 4 + 3] = Math.round(a * k);
}
// Đường đáy (chân) và chiều cao nhân vật trong ô, để scene đặt gốc toạ độ ở chân.
let top = CELL, bot = 0;
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (data[(y * W + x) * 4 + 3] > 40) {
  const cy = y % CELL; if (cy < top) top = cy; if (cy > bot) bot = cy;
}
const out = async (buf, name) => {
  const frames = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const cell = await sharp(buf, { raw: { width: W, height: H, channels: 4 } })
      .extract({ left: c * CELL, top: r * CELL, width: CELL, height: CELL })
      .resize(FRAME, FRAME, { kernel: "lanczos3" }).png().toBuffer();
    frames.push({ input: cell, left: c * FRAME, top: r * FRAME });
  }
  await sharp({ create: { width: FRAME * COLS, height: FRAME * ROWS, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(frames).png().toFile(OUT + name);
};
await out(body, "ham-walk.png");
// Bản GIỮ NGUYÊN MÀU (cả băng đô xanh) — game tự đổi màu LÔNG theo màu mẩu con đó nhặt
// (src/game/hamsterTint.ts; user 2026-11-22: "màu của con Hamster là màu mà nó gắp luôn").
await out(data, "ham-walk-src.png");
await out(band, "ham-walk-band.png");
await sharp(SRC + "house.png").trim({ threshold: 1 }).resize(240, null, { kernel: "lanczos3" }).png().toFile(OUT + "house.png");
console.log(`frame ${FRAME}px; nhân vật cao ${bot - top + 1}/${CELL} (đỉnh ${(top / CELL).toFixed(3)}, chân ${(bot / CELL).toFixed(3)})`);
