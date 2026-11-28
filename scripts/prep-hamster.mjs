// Tách tranh hamster (ChatGPT/Codex vẽ, Manythings/hamster-art) thành sprite cho game.
//
// Băng đô vẽ bằng XANH LÁ PHẲNG #00FF00 để code đổi màu: mỗi con chạy theo màu khối của nó.
// Tách làm hai lớp chồng khít nhau:
//   *-body.png  — thân, chỗ băng đô thay bằng xám cùng độ sáng (không còn xanh lá)
//   *-band.png  — chỉ băng đô, TRẮNG, alpha = mức "xanh lá" của điểm ảnh → Phaser setTint(màu)
// Không tint cả con: tint làm đục nét viền (xem memory pixel-flow-art-pipeline).
//
//   node scripts/prep-hamster.mjs
import sharp from "sharp";
import fs from "node:fs";

const SRC = "Manythings/hamster-art/";
const OUT = "public/art/hamster/";
fs.mkdirSync(OUT, { recursive: true });

async function split(name, size) {
  const img = sharp(SRC + name + ".png").ensureAlpha().trim({ threshold: 1 });
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height;
  const body = Buffer.from(data), band = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2], a = data[i * 4 + 3];
    const k = Math.max(0, Math.min(1, (g - Math.max(r, b) - 40) / 110)); // 0 = không xanh, 1 = xanh phẳng
    if (k <= 0) continue;
    const lum = Math.round(Math.min(255, g * 0.95));
    body[i * 4] = Math.round(r + (lum - r) * k);
    body[i * 4 + 1] = Math.round(g + (lum - g) * k);
    body[i * 4 + 2] = Math.round(b + (lum - b) * k);
    band[i * 4] = band[i * 4 + 1] = band[i * 4 + 2] = 255;
    band[i * 4 + 3] = Math.round(a * k);
  }
  const fit = (buf) => sharp(buf, { raw: { width: W, height: H, channels: 4 } })
    .resize(size, size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 }, kernel: "lanczos3" }).png();
  await fit(body).toFile(OUT + name.replace("_", "-") + "-body.png");
  await fit(band).toFile(OUT + name.replace("_", "-") + "-band.png");
  console.log(name, W + "x" + H, "→", size);
}

await split("hamster_run", 128);
await split("hamster_cheer", 320);
await sharp(SRC + "burrow.png").trim({ threshold: 1 })
  .resize(220, 220, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toFile(OUT + "burrow.png");
console.log("burrow → 220");
