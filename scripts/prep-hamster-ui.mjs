// Đưa tranh giao diện chủ đề hamster (ChatGPT/Codex vẽ, Manythings/hamster-art/ui/{a,b,c}) vào
// public/art/hamster/ui/ ở cỡ game dùng (user 2026-11-22: "Design lại Home, in-game, kể cả
// booster và background để phù hợp theme con Hamster nhặt đồ. Báo ChatGPT làm phần này").
//
//   node scripts/prep-hamster-ui.mjs
//
// Ảnh nền → JPG (không cần trong suốt, nhẹ hơn PNG ~8 lần). Icon / nhân vật → PNG đã cắt sát
// viền trong suốt rồi thu nhỏ. File nào chưa có thì bỏ qua, chạy lại khi ChatGPT vẽ xong.
import sharp from "sharp";
import fs from "node:fs";

const SRC = "Manythings/hamster-art/ui/";
const OUT = "public/art/hamster/ui/";
fs.mkdirSync(OUT, { recursive: true });

const jobs = [
  ["a/bg_game.png", "bg-game.jpg", { w: 720, jpg: true }],
  ["a/bg_home.png", "bg-home.jpg", { w: 720, jpg: true }],
  ["a/home_mascot.png", "mascot.png", { w: 360 }],
  ["b/booster_add.png", "booster-add.png", { w: 192 }],
  ["b/booster_hand.png", "booster-hand.png", { w: 192 }],
  ["b/booster_shuffle.png", "booster-refresh.png", { w: 192 }],
  ["b/booster_magnet.png", "booster-magnet.png", { w: 192 }],
  ["c/win_hero.png", "win-hero.png", { w: 360 }],
  ["c/lose_hero.png", "lose-hero.png", { w: 360 }],
  ["c/nav_shop.png", "nav-shop.png", { w: 160 }],
  ["c/nav_trophy.png", "nav-trophy.png", { w: 160 }],
  ["c/daily_icon.png", "daily.png", { w: 160 }],
];
for (const [src, out, o] of jobs) {
  if (!fs.existsSync(SRC + src)) { console.log("chưa có", src); continue; }
  let img = sharp(SRC + src);
  if (o.jpg) await img.resize(o.w).jpeg({ quality: 84, mozjpeg: true }).toFile(OUT + out);
  else await img.ensureAlpha().trim({ threshold: 1 }).resize(o.w, o.w, { fit: "inside" }).png().toFile(OUT + out);
  console.log(src, "→", out, Math.round(fs.statSync(OUT + out).size / 1024) + " KB");
}
