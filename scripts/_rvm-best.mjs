// Đối chiếu winrate thật với mô hình, nhưng mỗi level chấm ĐÚNG BẢN ĐƯỢC CHƠI NHIỀU NHẤT.
//
//   node scripts/_rvm-best.mjs <log.json> [LVMAX]
//
// Vì sao khác real-vs-model.mjs: bản kia chỉ nhận level mà MỌI ván đều khớp bản đang nằm trong
// designed.json, nên level nào bị dựng lại giữa chừng là bị loại sạch — mất phần lớn dữ liệu, và
// phần còn lại nghiêng hẳn về level chưa ai đụng tới. Ở đây: gom ván theo VÂN TAY, lấy bản đông
// người chơi nhất, rồi LỘI LỊCH SỬ GIT tìm đúng bản đó mà đo.
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { levelFingerprint } from "./genlib.mjs";
import { gradeBatch } from "./calib.mjs";

const FILE = process.argv[2];
const LVMAX = Number(process.argv[3] || 36);
const MIN_RUNS = Number(process.env.MIN_RUNS || 15);
let raw = JSON.parse(fs.readFileSync(FILE, "utf8"));
if (raw.runs) raw = raw.runs;
const rows = Object.values(raw).filter((r) => r && r.lvl >= 1 && r.lvl <= LVMAX && r.sig
  && r.from === "hop-in-yvm.game-files.crazygames.com");

// gộp lượt đã hồi sinh: dòng sau của cùng lượt có nhiều ô chờ hơn và dài hơn
const by = {};
for (const r of rows) { const k = r.dev + "|" + r.lvl; (by[k] = by[k] || []).push(r); }
const drop = new Set();
for (const k in by) { const a = by[k].sort((x, y) => x.at - y.at);
  for (let i = 1; i < a.length; i++) { const p = a[i - 1], c = a[i];
    if (p.result === "lose" && c.bays > p.bays && c.ms > p.ms) drop.add(p); } }

// bản NÀO của mỗi level được chơi nhiều nhất
const agg = new Map();
for (const r of rows) {
  if (drop.has(r)) continue;
  const key = r.lvl + "|" + r.sig;
  const b = agg.get(key) ?? { lvl: r.lvl, sig: r.sig, n: 0, w: 0, devs: new Set() };
  b.n++; if (r.result === "win") b.w++; b.devs.add(r.dev);
  agg.set(key, b);
}
const best = new Map();
for (const b of agg.values()) {
  const cur = best.get(b.lvl);
  if (!cur || b.devs.size > cur.devs.size) best.set(b.lvl, b);
}

// lội lịch sử git: vân tay -> đối tượng level
const git = (a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1e9 });
const commits = git(["log", "--format=%h", "--", "src/levels/designed.json"]).trim().split("\n");
const want = new Map([...best.values()].map((b) => [b.lvl + "|" + b.sig, null]));
let scanned = 0;
for (const c of commits) {
  if ([...want.values()].every((v) => v)) break;
  let D; try { D = JSON.parse(git(["show", `${c}:src/levels/designed.json`])); } catch { continue; }
  D = D.levels || D;
  scanned++;
  for (const [k, v] of want) {
    if (v) continue;
    const [lv, sig] = k.split("|");
    const L = D[lv];
    if (L && levelFingerprint(L) === sig) want.set(k, L);
  }
}
console.error(`quet ${scanned} commit; tim thay ${[...want.values()].filter(Boolean).length}/${want.size} ban`);

const use = [...best.values()].filter((b) => b.n >= MIN_RUNS && want.get(b.lvl + "|" + b.sig));
use.sort((a, b) => a.lvl - b.lvl);
const g = gradeBatch(use.map((b) => want.get(b.lvl + "|" + b.sig)), { n: 200, tag: "rvmbest" });

console.log(`| Level | bản | ván | người | Winrate THẬT | B | D | (B+D)/2 nắn |`);
console.log(`|---:|---|---:|---:|---:|---:|---:|---:|`);
const errs = [];
use.forEach((b, i) => {
  const real = Math.round((100 * b.w) / b.n), m = g[i];
  errs.push({ lv: b.lvl, real, b: m.b, d: m.d, cal: m.win, n: b.n });
  console.log(`| L${b.lvl} | ${b.sig} | ${b.n} | ${b.devs.size} | ${real}% | ${m.b} | ${m.d} | ${m.win}% |`);
});
const mae = (k) => (errs.reduce((s, e) => s + Math.abs(e[k] - e.real), 0) / errs.length).toFixed(1);
const bias = (k) => (errs.reduce((s, e) => s + (e[k] - e.real), 0) / errs.length).toFixed(1);
console.log(`\n${errs.length} level (moi level lay ban dong nguoi choi nhat, >=${MIN_RUNS} van):`);
console.log("            MAE     bias");
for (const [k, lbl] of [["b", "B"], ["d", "D"], ["cal", "(B+D)/2"]])
  console.log(`  ${lbl.padEnd(9)}${mae(k).padStart(5)}${bias(k).padStart(9)}`);
let dw = 0, bw = 0;
for (const e of errs) { const a = Math.abs(e.real - e.b), c = Math.abs(e.real - e.d); if (c < a) dw++; else if (a < c) bw++; }
console.log(`  theo tung level: D sat hon ${dw}, B sat hon ${bw}, hoa ${errs.length - dw - bw}`);
