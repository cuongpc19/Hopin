// tạm — chạy ĐÚNG phép tính của site/stats.html trên bản export, để đối chiếu với
// level-stats.mjs trước khi deploy. Xoá sau.
import fs from "node:fs";

const rows = Object.values(JSON.parse(fs.readFileSync(process.argv[2], "utf8")).runs)
  .filter((r) => r && r.at && r.lvl != null);

const filtered = rows.filter((r) => {
  if (r.host === "web" || /^localhost|^127\./.test(r.from || "")) return false;
  if (r.at > Date.now() + 36e5) return false;
  return true;
});

function games(list) {
  const m = new Map();
  for (const r of list) {
    const k = `${r.dev}|${r.lvl}|${r.run ?? r.at}`;
    const cur = m.get(k);
    if (!cur || r.result === "win") m.set(k, { ...r, revives: Math.max(cur?.revives ?? 0, r.revives ?? 0) });
  }
  return [...m.values()];
}
const g = games(filtered);
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);

const lv = new Map();
for (const r of g) {
  if (!lv.has(r.lvl)) lv.set(r.lvl, { devs: new Set(), pass: new Set(), n: 0, w: 0, sigs: new Set() });
  const o = lv.get(r.lvl);
  o.devs.add(r.dev); o.n++; if (r.sig) o.sigs.add(r.sig);
  if (r.result === "win") { o.w++; o.pass.add(r.dev); }
}
console.log(`${rows.length} ban ghi -> ${filtered.length} sau loc -> ${g.length} van`);
console.log("lv | nguoi | van | wr/van | wr/nguoi | bo di | van tay");
for (const n of [5, 10, 15, 20, 25, 30, 35]) {
  const o = lv.get(n); if (!o) continue;
  const nx = lv.get(n + 1);
  const drop = nx ? 100 - pct(nx.devs.size, o.devs.size) : null;
  console.log(`L${String(n).padEnd(3)}| ${String(o.devs.size).padStart(5)} | ${String(o.n).padStart(3)} |` +
    ` ${String(pct(o.w, o.n) + "%").padStart(6)} | ${String(pct(o.pass.size, o.devs.size) + "%").padStart(8)} |` +
    ` ${String(drop == null ? "-" : drop + "%").padStart(5)} | ${[...o.sigs].join(" ")}`);
}
