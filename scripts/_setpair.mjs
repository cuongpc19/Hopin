// CHUYỂN CẶP XE ĐÔI sang hai xe khác của một bàn.
//
//   node scripts/_setpair.mjs <lvl> <i> <j>     # i, j là CHỈ SỐ xe, phải liền nhau
//
// Gỡ hết pairId cũ rồi gắn lại đúng một cặp. Xe nối dây bắt buộc LIỀN NHAU trong hàng
// (ChestView.group đi theo cụm liên tiếp), nên j phải bằng i+1.
import { readD, writeD } from "./genlib.mjs";

const [lvl, i, j] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4])];
const d = readD();
const L = d[lvl];
if (!L) { console.log(`khong co level ${lvl}`); process.exit(1); }
if (j !== i + 1) { console.log(`xe noi day phai lien nhau: ${i} va ${j}`); process.exit(1); }
if (!L.chests[i] || !L.chests[j]) { console.log("chi so xe khong ton tai"); process.exit(1); }

const old = L.chests.map((c, k) => (c.pairId != null ? k : -1)).filter((k) => k >= 0);
for (const c of L.chests) delete c.pairId;
L.chests[i].pairId = 0;
L.chests[j].pairId = 0;
writeD(d);
console.log(`L${lvl}: cap cu ${old.length ? old.join("+") : "khong co"} -> cap moi ${i}+${j}`);
L.chests.forEach((c, k) =>
  console.log(" ", String(k).padStart(2), "mau", String(c.color).padStart(2), "x", String(c.count).padStart(4), c.pairId != null ? "<= xe doi" : "")
);
