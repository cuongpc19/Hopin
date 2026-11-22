// tạm — B tốn bao nhiêu, D tốn bao nhiêu trong một phép đo. Xoá sau.
import { readD } from "./genlib.mjs";
import { measure2 } from "./simcore2.mjs";
import { measureDBatch } from "./calib.mjs";
import { build } from "./gen-design.mjs";

const d = readD();
const n = Number(process.env.LV || 105);
const rungs = [];
for (const cap of [130, 65, 30]) for (const wave of [1, 2, 3]) for (const pressure of [0, 0.15])
  rungs.push({ cap, wave, pressure, lay: 0, minCar: 22 });
const t0 = Date.now();
const Ls = rungs.map((r) => build(d[n], n, r));
const tBuild = Date.now() - t0;
const t1 = Date.now();
for (const L of Ls) measure2(L, 24);
const tB = Date.now() - t1;
const t2 = Date.now();
measureDBatch(Ls, { trials: 24, tag: "probe" });
const tD = Date.now() - t2;
console.log(`L${n} ${rungs.length} nac — dung ${tBuild}ms | B ${tB}ms | D ${tD}ms`);
console.log(`moi nac: dung ${(tBuild / rungs.length).toFixed(0)}ms | B ${(tB / rungs.length).toFixed(0)}ms | D ${(tD / rungs.length).toFixed(0)}ms`);
