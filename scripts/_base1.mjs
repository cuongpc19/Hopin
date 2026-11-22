// tạm — đo winrate hiện tại của các level chia hết cho 5. Xoá sau khi tune xong.
import { readD } from "./genlib.mjs";
import { gradeBatch } from "./calib.mjs";

const d = readD();
const [R0, R1] = (process.env.RANGE || "30-60").split("-").map(Number);
const nums = [];
for (const k of Object.keys(d).map(Number).sort((a, b) => a - b))
  if (k % 5 === 0 && k >= R0 && k <= R1) nums.push(k);
const NB = Number(process.env.N_B || 60), TR = Number(process.env.TRIALS || 60);
const t0 = Date.now();
const g = gradeBatch(nums.map((n) => d[n]), { n: NB, trials: TR, tag: "base" + R0 });
console.error("giay:", ((Date.now() - t0) / 1000).toFixed(1), "cho", nums.length, "level");
const out = {};
nums.forEach((n, i) => {
  out[n] = { b: g[i].b, d: g[i].d, win: g[i].win, cars: d[n].chests.length };
  console.error(`L${n}\tB=${g[i].b}\tD=${g[i].d}\twin=${g[i].win}\txe=${d[n].chests.length}`);
});
console.log(JSON.stringify(out));
