// _tuneN — dựng lại hàng xe cho LEVEL THƯỜNG (không chia hết cho 5) đã bị commit thay art
// 95b055b xoá mất hàng xe: L86 trở đi hiện là 44-88 xe, một nửa dưới 10 slime, không xe đôi.
//
// Đường cong giữ nguyên cái user đã chốt cho dải thường (2026-08-13):
//   • winrate 70-90%  (thang ĐÃ HIỆU CHUẨN, không phải thang thô — level dễ thì D ghim ~100
//     nên đòi B và D cùng đứng gần một mốc là vô nghĩa ở đây, xem LEVEL-DESIGN §10.1)
//   • 25% số level nhắm ~70%, rải đều theo dải level chứ không dồn một chỗ
//   • ít xe, không đuôi xe vụn
//
//   node scripts/_tuneN.mjs --scan (RANGE/SHARD/NSHARD) > qn-i.json
//   node scripts/_tuneN.mjs --pick qn-*.json            (DRY=1 xem trước)
import fs from "node:fs";
import { readD, writeD } from "./genlib.mjs";
import { gradeBatch } from "./calib.mjs";
import { lossProfile, positionPenalty } from "./design-core.mjs";
import { build } from "./gen-design.mjs";

const N_B = Number(process.env.N_B || 40);
const TRIALS = Number(process.env.TRIALS || 40);
const d = readD();
const [R0, R1] = (process.env.RANGE || "86-285").split("-").map(Number);
export const ALL = Object.keys(d).map(Number).filter((n) => n >= R0 && n <= R1 && n % 5 !== 0).sort((a, b) => a - b);
// mỗi level thứ TƯ trong dải lấy mốc 70% → đúng 25%, rải đều (user: "chia đều cho các khoảng level")
export const target = (n) => (ALL.indexOf(n) % 4 === 1 ? 70 : 85);
const BAND = 10;   // 70±10 và 85±10 → phủ đúng dải 70-90 user đặt
const off = (w, t) => Math.max(0, Math.abs(w - t) - BAND);

function ladderFor(n) {
  const caps = (process.env.CAPS || "130,95,65").split(",").map(Number);
  const waves = (process.env.WAVES || "1,2,3").split(",").map(Number);
  // level nhắm 70% cần núm khó; level nhắm 85% thì áp lực 0 là đủ (§8.8: đừng quét ngược hướng)
  const press = target(n) >= 85 ? [0, 0.15] : [0, 0.15, 0.3];
  const mins = (process.env.MINCAR_LADDER || "22,40").split(",").map(Number);
  const out = [];
  for (const cap of caps) for (const wave of waves) for (const pressure of press) for (const minCar of mins)
    out.push({ cap, wave, pressure, lay: 0, minCar });
  return out;
}

if (process.argv.includes("--scan")) {
  const SHARD = Number(process.env.SHARD || 0), NSHARD = Number(process.env.NSHARD || 1);
  const todo = ALL.filter((_, i) => i % NSHARD === SHARD);
  const jobs = [];
  for (const n of todo) ladderFor(n).forEach((r) => jobs.push({ n, r }));
  console.error(`shard ${SHARD}: ${todo.length} level = ${jobs.length} phep do`);
  const CH = Number(process.env.CHUNK || 60);
  const rows = [];
  for (let s = 0; s < jobs.length; s += CH) {
    const part = jobs.slice(s, s + CH).map((j) => ({ ...j, L: build(d[j.n], j.n, j.r) }));
    const g = gradeBatch(part.map((j) => j.L), { n: N_B, trials: TRIALS, tag: `tn_${SHARD}_${s}` });
    part.forEach((j, i) => rows.push({ n: j.n, b: g[i].b, d: g[i].d, win: g[i].win, cars: j.L.chests.length, rung: j.r }));
    console.error(`  ${Math.min(s + CH, jobs.length)}/${jobs.length}`);
  }
  console.log(JSON.stringify(rows));
  process.exit(0);
}

if (process.argv.includes("--pick")) {
  const files = process.argv.slice(process.argv.indexOf("--pick") + 1);
  const rows = files.flatMap((f) => JSON.parse(fs.readFileSync(f, "utf8")));
  const byLv = {};
  for (const r of rows) (byLv[r.n] = byLv[r.n] || []).push(r);
  const out = {};
  console.log("lv   | moc | win  |  B  |  D  | thua@ | xe | vun | doi | nac");
  for (const n of Object.keys(byLv).map(Number).sort((a, b) => a - b)) {
    const t = target(n);
    const cands = byLv[n].slice().sort((a, b) => off(a.win, t) - off(b.win, t));
    let near = cands.filter((r) => off(r.win, t) === 0);
    if (!near.length) near = cands.slice(0, 8);
    const pool = near.slice(0, 8);
    for (const r of pool) r.lossAt = lossProfile(build(d[n], n, r.rung)).lossAt;
    const key = (r) => off(r.win, t) + (r.win >= 90 ? 0 : positionPenalty(r.lossAt)) + r.cars * 0.25;
    const best = pool.slice().sort((a, b) => key(a) - key(b))[0];
    const L = build(d[n], n, best.rung);
    out[n] = L;
    const tiny = L.chests.filter((c) => c.count < 10).length;
    const tw = new Set(L.chests.filter((c) => c.pairId != null).map((c) => c.pairId)).size;
    console.log(`L${String(n).padEnd(4)}| ${String(t).padStart(3)} | ${String(best.win).padStart(3)}% | ${String(best.b).padStart(3)} | ${String(best.d).padStart(3)} |` +
      ` ${String(best.lossAt ?? "-").padStart(4)}% | ${String(L.chests.length).padStart(2)} | ${String(tiny).padStart(3)} | ${String(tw).padStart(3)} |` +
      ` cap${best.rung.cap} w${best.rung.wave} p${best.rung.pressure} mc${best.rung.minCar}${off(best.win, t) ? "   << lech " + off(best.win, t) : ""}`);
  }
  if (process.env.DRY === "1") { console.log("\nDRY=1 — khong ghi"); process.exit(0); }
  for (const n of Object.keys(out)) d[n] = out[n];
  writeD(d);
  console.log("\nda ghi src/levels/designed.json");
  process.exit(0);
}

console.log("dung: --scan (RANGE/SHARD/NSHARD) > qn.json ; --pick qn*.json");
