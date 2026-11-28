// make-covers — ba tấm bìa CrazyGames của HAMSTER FEAST (2026-11-24, thay bìa "Hop in" của game xe;
// bản cũ dựng từ public/art/hopin2.jpg nằm trong lịch sử git).
//
// Quy cách của họ (docs.crazygames.com/requirements/game-covers):
//   ngang  1920×1080 (16:9) · dọc 800×1200 (2:3) · vuông 800×800 (1:1)
//   cùng phong cách · chỉ có chữ tên game · không viền · không icon/logo store.
//   Góc TRÊN-TRÁI (~41% ngang × 22% dọc) bị nhãn của store che → tên game đặt góc trên-phải.
//
// Nguồn: store/crazygames/src/hamster-{landscape,portrait,square}.png, vẽ bằng Codex image_gen theo
// poster art/hamster/splash.jpg (cùng nét, cùng hamster, cùng logo).
//   • dọc 1024×1536 và vuông 1024×1024 đúng tỉ lệ → chỉ thu nhỏ;
//   • ngang 1536×1024 là 3:2 → KHÔNG cắt (cắt xuống 16:9 mất chân hamster hoặc đỉnh chữ), mà NỚI hai
//     bên thành 1820×1024 bằng chính màu nền tường: mỗi hàng lấy màu mép tranh, lọc trung vị theo
//     chiều dọc (±120 hàng) để khay/nhà chạm mép không kéo thành vệt, rồi phóng lên 1920×1080.
//
//   node scripts/make-covers.mjs
import sharp from "sharp";
import { mkdirSync } from "node:fs";

const SRC = "store/crazygames/src";
const OUT = "store/crazygames";
mkdirSync(OUT, { recursive: true });

await sharp(`${SRC}/hamster-portrait.png`).resize(800, 1200, { fit: "cover" }).jpeg({ quality: 92 }).toFile(`${OUT}/cover-portrait-800x1200.jpg`);
await sharp(`${SRC}/hamster-square.png`).resize(800, 800, { fit: "cover" }).jpeg({ quality: 92 }).toFile(`${OUT}/cover-square-800x800.jpg`);

{
  const { data, info } = await sharp(`${SRC}/hamster-landscape.png`).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const targetW = Math.round((h * 16) / 9); // 1820 khi h = 1024
  const padL = Math.floor((targetW - w) / 2), padR = targetW - w - padL;
  // màu mép mỗi hàng → trung vị dọc, khử khay/nhà chạm mép
  const edge = (x) => Array.from({ length: h }, (_, y) => { const o = (y * w + x) * 3; return [data[o], data[o + 1], data[o + 2]]; });
  const median = (col) => col.map((_, y) => [0, 1, 2].map((k) => { const v = []; for (let d = -120; d <= 120; d++) { const yy = Math.min(h - 1, Math.max(0, y + d)); v.push(col[yy][k]); } v.sort((a, b) => a - b); return v[v.length >> 1]; }));
  const L = median(edge(3)), R = median(edge(w - 4));
  const out = Buffer.alloc(targetW * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < targetW; x++) {
    const o = (y * targetW + x) * 3; let c;
    if (x < padL) c = L[y]; else if (x >= padL + w) c = R[y];
    else { const s = (y * w + (x - padL)) * 3; c = [data[s], data[s + 1], data[s + 2]]; }
    out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2];
  }
  await sharp(out, { raw: { width: targetW, height: h, channels: 3 } }).resize(1920, 1080).jpeg({ quality: 92 }).toFile(`${OUT}/cover-landscape-1920x1080.jpg`);
}

for (const f of ["cover-landscape-1920x1080", "cover-portrait-800x1200", "cover-square-800x800"]) {
  const m = await sharp(`${OUT}/${f}.jpg`).metadata();
  console.log(`${OUT}/${f}.jpg  ${m.width}x${m.height}`);
}
