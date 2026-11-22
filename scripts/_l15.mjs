// tạm — dựng lại L15 cho B≈65, D≈80 (user 2026-08-14). Xoá sau.
//
// Hai chặng: B lọc rộng (rẻ) → B+D chấm ứng viên ở độ phân giải cao. Lọc bằng B không bỏ sót
// nấc hợp lệ nào vì mốc B là một điều kiện độc lập phải thoả.
import fs from "node:fs";
import { readD, writeD } from "./genlib.mjs";
import { measure2 } from "./simcore2.mjs";
import { gradeBatch } from "./calib.mjs";
import { lossProfile } from "./design-core.mjs";
import { build } from "./gen-design.mjs";

const N = Number(process.env.LV || 15);
const TB = Number(process.env.TB || 65), TD = Number(process.env.TD || 80);
const d = readD();

const rungs = [];
for (const cap of [130, 95, 65, 45, 30]) for (const wave of [1, 2, 3, 5]) for (const pressure of [0, 0.15, 0.3])
  for (const lay of [40, 0]) for (const minCar of [22, 40])
    rungs.push({ cap, wave, pressure, lay, minCar });

if (process.argv.includes("--b")) {
  const SHARD = Number(process.env.SHARD || 0), NSHARD = Number(process.env.NSHARD || 1);
  const mine = rungs.map((r, i) => ({ r, i })).filter((_, i) => i % NSHARD === SHARD);
  const out = [];
  for (const { r, i } of mine) {
    const L = build(d[N], N, r);
    out.push({ i, r, b: measure2(L, Number(process.env.N_B || 80)), cars: L.chests.length });
    if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(out));
  }
  if (!process.env.OUT) console.log(JSON.stringify(out));
  process.exit(0);
}

if (process.argv.includes("--bd")) {
  const files = process.argv.slice(process.argv.indexOf("--bd") + 1).filter((f) => !f.startsWith("-"));
  const rows = files.flatMap((f) => JSON.parse(fs.readFileSync(f, "utf8")));
  // giữ nấc mà B đã ở gần mốc — cửa sổ rộng 15 điểm để chịu được sai số quét
  const near = rows.filter((x) => Math.abs(x.b - TB) <= Number(process.env.WIN || 15)).sort((a, b) => Math.abs(a.b - TB) - Math.abs(b.b - TB)).slice(0, Number(process.env.TOPK || 14));
  console.error(`${rows.length} nac -> ${near.length} ung vien co B gan ${TB}`);
  const Ls = near.map((x) => build(d[N], N, x.r));
  const g = gradeBatch(Ls, { n: 200, trials: 200, tag: "l15bd" });
  const cand = near.map((x, i) => ({ ...x, b: g[i].b, d: g[i].d, raw: g[i].raw, win: g[i].win, L: Ls[i] }));
  cand.sort((a, b) => (Math.abs(a.b - TB) + Math.abs(a.d - TD)) - (Math.abs(b.b - TB) + Math.abs(b.d - TD)));
  console.log(" B  |  D  | tb  | hc  | xe | lop2 | thua@ | nac");
  for (const c of cand.slice(0, 10)) {
    const lay = c.L.layer2 ? c.L.layer2.filter((v) => v >= 0).length : 0;
    console.log(`${String(c.b).padStart(3)} | ${String(c.d).padStart(3)} | ${String(c.raw).padStart(3)} | ${String(c.win).padStart(3)} | ${String(c.L.chests.length).padStart(2)} | ${String(lay).padStart(4)} |` +
      ` ${String(lossProfile(c.L).lossAt ?? "-").padStart(4)}% | cap${c.r.cap} w${c.r.wave} p${c.r.pressure} mc${c.r.minCar}`);
  }
  const best = cand[0];
  if (process.env.WRITE === "1") { d[N] = best.L; writeD(d); console.log(`\nda ghi L${N}: B=${best.b} D=${best.d} xe=${best.L.chests.length}`); }
  else console.log("\n(chua ghi — WRITE=1 de ghi)");
  process.exit(0);
}
console.log("dung: --b (SHARD/NSHARD/OUT) ; --bd f*.json");
