// tạm — ghi nấc dễ đã chọn cho L11 và L20. Xoá sau.
import { readD, writeD, levelFingerprint } from "./genlib.mjs";
import { measure2 } from "./simcore2.mjs";
import { build } from "./gen-design.mjs";

const d = readD();
const PICK = {
  11: { cap: 130, wave: 1, pressure: 0, lay: 0, minCar: 22 },
  20: { cap: 130, wave: 2, pressure: 0, lay: 0, minCar: 40 },
};
for (const [k, r] of Object.entries(PICK)) {
  const n = Number(k);
  const before = { cars: d[n].chests.length, lay: d[n].layer2 ? d[n].layer2.filter((v) => v >= 0).length : 0, sig: levelFingerprint(d[n]) };
  const L = build(d[n], n, r);
  d[n] = L;
  console.log(`L${n}: ${before.cars} xe/lop2 ${before.lay} (${before.sig})  ->  ${L.chests.length} xe/lop2 0 (${levelFingerprint(L)})  B(n=200)=${measure2(L, 200)}`);
}
if (process.env.DRY === "1") { console.log("DRY=1 — khong ghi"); process.exit(0); }
writeD(d);
console.log("da ghi src/levels/designed.json");
