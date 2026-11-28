// Mẩu bánh hamster khuân về (user 2026-11-22: "trông hơi kiểu vụn vụn 1 tý, cho kiểu mang bánh
// về"). Vẽ bằng code: một miếng bánh mép lởm chởm, lỗ xốp, mặt trên bóng, kèm vài vụn nhỏ. Tông
// TRẮNG-XÁM để game tint ra đúng màu mẩu vừa nhặt (tint nhân màu → chỗ xám thành bóng đậm).
//
//   node scripts/make-crumb.mjs  → public/art/hamster/crumb.png
import sharp from "sharp";

const N = 64, buf = Buffer.alloc(N * N * 4);
let seed = 7;
const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);

// Miếng chính + 3 vụn nhỏ: [tâm x, tâm y, bán kính, pha nhiễu]
const blobs = [[30, 31, 21, 0.3], [53, 46, 4.2, 1.7], [9, 50, 3.4, 2.9], [50, 17, 3.0, 4.1]];
// Lỗ xốp trên miếng chính
const pores = Array.from({ length: 9 }, () => [16 + rnd() * 30, 18 + rnd() * 28, 1.2 + rnd() * 1.8]);

const edgeR = (b, th) => b[2] * (1 + 0.13 * Math.sin(3 * th + b[3]) + 0.08 * Math.sin(5 * th + 2 * b[3]) + 0.06 * Math.sin(11 * th + b[3]));
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
  let a = 0, lum = 0;
  for (const b of blobs) {
    const dx = x + 0.5 - b[0], dy = y + 0.5 - b[1], d = Math.hypot(dx, dy), R = edgeR(b, Math.atan2(dy, dx));
    if (d > R + 1) continue;
    const cov = Math.max(0, Math.min(1, R + 0.5 - d)); // khử răng cưa mép
    // Sáng từ trên-trái, mép tối dần thành viền.
    let L = 0.97 - 0.22 * ((dy - dx) / (b[2] * 2) + 0.5) - (d > R - 2.2 ? 0.32 : 0);
    if (b === blobs[0]) for (const [px, py, pr] of pores) if (Math.hypot(x + 0.5 - px, y + 0.5 - py) < pr) L -= 0.22;
    if (b === blobs[0] && dy < -b[2] * 0.35 && d < R - 4) L += 0.06; // mặt trên bóng
    if (cov > a) { a = cov; lum = L; }
  }
  if (a <= 0) continue;
  const v = Math.round(Math.max(0.35, Math.min(1, lum)) * 255), o = (y * N + x) * 4;
  buf[o] = buf[o + 1] = buf[o + 2] = v;
  buf[o + 3] = Math.round(a * 255);
}
await sharp(buf, { raw: { width: N, height: N, channels: 4 } }).png().toFile("public/art/hamster/crumb.png");
console.log("→ public/art/hamster/crumb.png");
