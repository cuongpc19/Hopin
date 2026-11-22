// TÁCH ĐÔI MỖI XE của một bàn: số xe gấp đôi, sức chứa mỗi xe còn một nửa.
//
// Vì sao chia đôi TẠI CHỖ chứ không xáo lại: thứ tự hàng xe là đòn bẩy độ khó mạnh nhất
// (10 hoán vị của một bàn từng cho winrate 2%→94% với cùng số ghế). Cắt đôi ngay tại chỗ
// giữ nguyên trình tự màu, nên thay đổi duy nhất là kích cỡ xe — đúng thứ user yêu cầu.
//
// Bất biến ghế=ô giữ nguyên vì tổng hai nửa bằng đúng xe cũ.
//   node scripts/_dbl.mjs <lvl>
import { readD, writeD } from "./genlib.mjs";

const lvl = process.argv[2];
const d = readD();
const L = d[lvl];
if (!L) { console.log(`khong co level ${lvl}`); process.exit(1); }

const out = [];
for (const c of L.chests) {
  if (c.count <= 1) { out.push({ ...c }); continue; } // xe 1 ghế không cắt được nữa
  const a = Math.ceil(c.count / 2);
  out.push({ ...c, count: a }, { ...c, count: c.count - a });
}
const before = L.chests.reduce((s, c) => s + c.count, 0);
const after = out.reduce((s, c) => s + c.count, 0);
if (before !== after) { console.log(`LECH GHE ${before} -> ${after}, khong ghi`); process.exit(1); }
L.chests = out;
writeD(d);
console.log(`L${lvl}: ${L.chests.length / 2 | 0}... xe ${before === after ? "" : "!"}`);
console.log(`  xe: ${out.length} (truoc ${out.length - (out.length - L.chests.length)})`);
console.log(`  ghe: ${after} (khong doi)`);
console.log(`  ${out.map((c) => `${c.color}x${c.count}${c.buried ? "?" : ""}`).join(" · ")}`);
