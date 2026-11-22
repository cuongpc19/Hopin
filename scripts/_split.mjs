// CHIA LẠI HÀNG XE của một bàn thành N xe, mỗi xe tối thiểu MIN ghế.
//
//   node scripts/_split.mjs <lvl> <so xe> [min=10]
//
// Cách làm: gộp các xe LIỀN NHAU CÙNG MÀU thành "khối" (cùng màu liền nhau thì ranh giới cũ
// không mang nghĩa gì), rồi chia mỗi khối thành k phần bằng nhau. Thứ tự khối giữ nguyên —
// thứ tự hàng xe là đòn bẩy độ khó mạnh nhất, đụng vào là đổi hẳn độ khó của bàn.
//
// ⚠ MIN KHÔNG PHẢI LÚC NÀO CŨNG ĐẠT ĐƯỢC. Bất biến ghế=ô buộc tổng ghế của một màu bằng đúng
// số ô màu đó trên board, nên màu chỉ có 2 ô thì xe của nó vĩnh viễn 2 ghế. Khối nào nhỏ hơn
// 2*MIN thì để nguyên một xe và script BÁO RA, chứ không âm thầm phá bất biến.
import { readD, writeD } from "./genlib.mjs";

const lvl = process.argv[2];
const want = Number(process.argv[3]);
const MIN = Number(process.argv[4] || 10);
const d = readD();
const L = d[lvl];
if (!L) { console.log(`khong co level ${lvl}`); process.exit(1); }

// gộp khối liền nhau cùng màu (và cùng cờ buried)
const runs = [];
for (const c of L.chests) {
  const last = runs[runs.length - 1];
  if (last && last.color === c.color && !!last.buried === !!c.buried) last.count += c.count;
  else runs.push({ color: c.color, count: c.count, buried: c.buried });
}
// khối chia được = đủ chỗ cho ít nhất 2 xe trên MIN
const can = runs.filter((r) => r.count >= 2 * MIN);
const fixed = runs.length - can.length;
const pool = can.reduce((s, r) => s + r.count, 0);
let budget = want - fixed;                       // số xe dành cho các khối chia được
if (budget < can.length) budget = can.length;    // mỗi khối ít nhất 1 xe

// chia số xe theo TỈ LỆ số ghế, phần dư lớn nhất được cộng trước (largest remainder)
const share = can.map((r) => (r.count / pool) * budget);
const k = share.map((x) => Math.max(1, Math.floor(x)));
let left = budget - k.reduce((a, b) => a + b, 0);
const order = share.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0]);
for (let t = 0; left > 0; t++, left--) {
  const i = order[t % order.length][1];
  if (Math.floor(can[i].count / (k[i] + 1)) >= MIN) k[i]++; else left++; // đầy rồi thì bỏ qua
  if (t > 500) break;
}

const out = [];
const warn = [];
for (const r of runs) {
  const i = can.indexOf(r);
  if (i < 0) { out.push({ ...r }); if (r.count < MIN) warn.push(`mau ${r.color} chi co ${r.count} o`); continue; }
  const n = k[i];
  const base = Math.floor(r.count / n);
  let rem = r.count % n;
  for (let j = 0; j < n; j++) out.push({ color: r.color, count: base + (rem-- > 0 ? 1 : 0), ...(r.buried ? { buried: true } : {}) });
}
const before = L.chests.reduce((s, c) => s + c.count, 0);
const after = out.reduce((s, c) => s + c.count, 0);
if (before !== after) { console.log(`LECH GHE ${before} -> ${after}, khong ghi`); process.exit(1); }
L.chests = out;
writeD(d);
console.log(`L${lvl}: ${L.chests.length} xe (dat ${want}), ghe ${after} khong doi`);
console.log(`  ${out.map((c) => `${c.color}x${c.count}${c.buried ? "?" : ""}`).join(" · ")}`);
console.log(`  nho nhat: ${Math.min(...out.map((c) => c.count))}`);
if (warn.length) console.log(`  ⚠ khong the dat min ${MIN}: ${warn.join(", ")} — bat bien ghe=o cam`);
