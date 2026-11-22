// _tune5 — dựng lại HÀNG XE cho mọi level chia hết cho 5 từ L29 trở đi (user 2026-08-13).
//
// Luật user đặt trong một tin nhắn:
//   • %5 (n>=29)  → B và D CÙNG nằm 40-50
//   • %15         → B và D CÙNG nằm 30-40
//   • %5 từ L40   → 50% số level dùng lớp-2
//   • %15 từ L40  → ~5% slime là "?" (cụm CÙNG MỘT MÀU, nằm cạnh nhau)
//   • L15/L30/L35 → dễ hơn 10 điểm so với mốc của nhóm mình
// "đừng lệch nhau quá nhiều" → thêm phạt |B−D| vào bộ chọn, không chỉ dựa vào dải.
//
//   node scripts/_tune5.mjs --scan   (LEVELS=.. SHARD=.. NSHARD=..)  > q-i.json
//   node scripts/_tune5.mjs --pick q-*.json          (DRY=1 để xem trước)
import fs from "node:fs";
import { readD, writeD, isC, mkRng } from "./genlib.mjs";
import { gradeBatch } from "./calib.mjs";
import { measure2 } from "./simcore2.mjs";
import { lossProfile, positionPenalty } from "./design-core.mjs";
import { build } from "./gen-design.mjs";

const N_B = Number(process.env.N_B || 60);
const TRIALS = Number(process.env.TRIALS || 60);

// ---- ai được lớp-2: đúng MỘT NỬA số level %5 từ L40 (user: "tỷ lệ 50%") ------------------
// Chọn tất định bằng seed để đợt quét nào cũng ra cùng danh sách, nhưng rải chứ không xen kẽ
// máy móc (40,50,60… thì người chơi đoán được).
export function layer2Levels(all) {
  const pool = all.filter((n) => n >= 40);
  const rng = mkRng(20260813);
  const idx = pool.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  return new Set(idx.slice(0, Math.round(pool.length / 2)).map((i) => pool[i]));
}

// ---- slime "?" theo CỤM MỘT MÀU ----------------------------------------------------------
// genlib.makeHidden rải blob không phân biệt màu; user muốn "cùng 1 màu ở gần nhau", nên ở đây
// blob bị ép nằm gọn trong MỘT thành phần liên thông của MỘT màu. Chỉ lấy ô lõi (cả 4 ô kề đều
// là slime) — ô rìa mà ẩn thì tia đứng ngoài không bao giờ mở được nó ra.
export function addHiddenColorBlobs(L, frac, seed) {
  const { cols, rows, board } = L;
  const N = board.length;
  const slime = (i) => i >= 0 && i < N && isC(board[i]);
  const elig = new Set();
  for (let r = 1; r < rows - 1; r++) for (let c = 1; c < cols - 1; c++) {
    const i = r * cols + c;
    if (slime(i) && slime(i - cols) && slime(i + cols) && slime(i - 1) && slime(i + 1)) elig.add(i);
  }
  const total = board.reduce((a, v) => a + (isC(v) ? 1 : 0), 0);
  const want = Math.round(total * frac);
  if (want < 6 || elig.size < 6) return 0;

  // thành phần liên thông CÙNG MÀU trong tập ô lõi
  const seen = new Set(), comps = [];
  for (const s of elig) {
    if (seen.has(s)) continue;
    const col = board[s], st = [s], comp = [];
    seen.add(s);
    while (st.length) {
      const i = st.pop(); comp.push(i);
      const r = (i / cols) | 0, c = i % cols;
      for (const j of [r > 0 ? i - cols : -1, r < rows - 1 ? i + cols : -1, c > 0 ? i - 1 : -1, c < cols - 1 ? i + 1 : -1])
        if (j >= 0 && elig.has(j) && !seen.has(j) && board[j] === col) { seen.add(j); st.push(j); }
    }
    if (comp.length >= 6) comps.push(comp);
  }
  if (!comps.length) return 0;

  const rng = mkRng(seed);
  for (let i = comps.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [comps[i], comps[j]] = [comps[j], comps[i]]; }
  const hidden = new Array(N).fill(-1);
  let have = 0;
  for (const comp of comps) {
    if (have >= want) break;
    // mọc BFS từ một ô trong cụm → phần lấy ra vẫn liền khối, không rỗ
    const start = comp[Math.floor(rng() * comp.length)];
    const inComp = new Set(comp), q = [start], mark = new Set([start]);
    while (q.length && have < want) {
      const i = q.shift();
      hidden[i] = board[i]; have++;
      const r = (i / cols) | 0, c = i % cols;
      for (const j of [r > 0 ? i - cols : -1, r < rows - 1 ? i + cols : -1, c > 0 ? i - 1 : -1, c < cols - 1 ? i + 1 : -1])
        if (j >= 0 && inComp.has(j) && !mark.has(j)) { mark.add(j); q.push(j); }
    }
  }
  if (have < 6) return 0;
  L.hidden = hidden;
  return have;
}

// ---- cấu hình từng level -----------------------------------------------------------------
const d = readD();
export const ALL = Object.keys(d).map(Number).filter((n) => n % 5 === 0 && n >= 30).sort((a, b) => a - b);
const LAY_SET = layer2Levels(ALL);

export function cfg(n) {
  const is15 = n % 15 === 0;
  // Mốc trên THANG THÔ: user nói "cả mô hình B và D", tức B và D đều phải đứng trong dải.
  let t = is15 ? 35 : 45;          // 30-40 / 40-50
  if (n === 30) t = 45;            // "dễ hơn 10%" so với mốc nhóm mình
  if (n === 35) t = 55;
  const lay = n >= 40 && LAY_SET.has(n) ? [40] : [0];
  // L30/L35 không nằm trong luật lớp-2 (luật chỉ từ L40) nhưng là level cổng — để thang tự chọn.
  const lays = n === 30 || n === 35 ? [0, 40] : lay;
  const hid = is15 && n >= 40 ? 0.05 : 0;
  return { t, band: 5, lays, hid };
}

export function buildX(src, n, rung) {
  const L = build(src, n, rung);
  if (rung.hid) addHiddenColorBlobs(L, rung.hid, n * 7919 + 101);
  return L;
}

// ---- thang ------------------------------------------------------------------------------
function ladderFor(n) {
  const c = cfg(n);
  const caps = (process.env.CAPS || "130,95,65,45,30").split(",").map(Number);
  const waves = (process.env.WAVES || "1,2,3,5").split(",").map(Number);
  const press = (process.env.PRESS || "0,0.15,0.3,0.45").split(",").map(Number);
  const mins = (process.env.MINCAR_LADDER || "12,22,40").split(",").map(Number);
  const out = [];
  for (const cap of caps) for (const wave of waves) for (const pressure of press)
    for (const lay of c.lays) for (const minCar of mins)
      out.push({ cap, wave, pressure, lay, minCar, hid: c.hid });
  return out;
}

const offBand = (v, t, b) => Math.max(0, Math.abs(v - t) - b);
// Nấc chỉ có B (chặng quét rộng) thì chấm bằng B thôi — KHÔNG mất nấc hợp lệ nào: điều kiện là
// CẢ HAI cùng trong dải, nên nấc đã trượt B thì D có đẹp mấy cũng vô ích. Lọc bằng B chỉ để
// LỌT thêm vài nấc mà D sẽ loại ở chặng sau, nên chặng sau lấy dư ứng viên (TOPK) là đủ bù.
export const distOf = (r, n) => {
  const c = cfg(n);
  const db = offBand(r.b, c.t, c.band);
  return r.d == null ? db : Math.max(db, offBand(r.d, c.t, c.band));
};
// "B và D đừng lệch nhau quá nhiều": chấp nhận 15 điểm (sai số của thước ~8 mỗi bên), quá thì phạt.
const spreadPen = (r) => (r.d == null ? 0 : Math.max(0, Math.abs(r.b - r.d) - 15) * 0.6);

if (process.argv.includes("--scan")) {
  const SHARD = Number(process.env.SHARD || 0), NSHARD = Number(process.env.NSHARD || 1);
  const todo = (process.env.LEVELS ? process.env.LEVELS.split(",").map(Number) : ALL).filter((_, i) => i % NSHARD === SHARD);
  // ⚠ Dựng hàng xe LƯỜI, từng mẻ một. Dựng sẵn cả 1080 nấc trước khi đo tốn 7 phút chết ở đầu
  // mỗi shard mà không đo được gì, và nếu bị giết giữa chừng thì mất trắng.
  const jobs = [];
  for (const n of todo) ladderFor(n).forEach((r, ri) => jobs.push({ n, ri, r }));
  // ONLYB: chặng quét rộng chỉ cần B (D tốn 63% thời gian mà không lọc thêm được nấc nào —
  // xem chú thích ở distOf). Chặng --verify vẫn chấm bằng CẢ HAI.
  const ONLYB = process.env.ONLYB === "1";
  console.error(`shard ${SHARD}: ${todo.length} level = ${jobs.length} phep do${ONLYB ? " (chi B)" : ""}`);
  const CH = Number(process.env.CHUNK || 60);
  const rows = [];
  for (let s = 0; s < jobs.length; s += CH) {
    const part = jobs.slice(s, s + CH).map((j) => ({ ...j, L: buildX(d[j.n], j.n, j.r) }));
    const g = ONLYB
      ? part.map((j) => ({ b: measure2(j.L, N_B), d: null, win: null }))
      : gradeBatch(part.map((j) => j.L), { n: N_B, trials: TRIALS, tag: `t5_${SHARD}_${s}` });
    part.forEach((j, i) => rows.push({ n: j.n, ri: j.ri, b: g[i].b, d: g[i].d, win: g[i].win, cars: j.L.chests.length, rung: j.r }));
    // ghi sau MỖI mẻ: bị giết giữa chừng thì vẫn còn phần đã đo (bản trước mất trắng 22 phút)
    if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(rows));
    console.error(`  ${Math.min(s + CH, jobs.length)}/${jobs.length}`);
  }
  if (!process.env.OUT) console.log(JSON.stringify(rows));
  process.exit(0);
}

// ---- chặng 2: đo LẠI ứng viên tốt nhất ở độ phân giải cao -------------------------------
// §10.1/§10.3: quét ở N_B thấp lệch 2-8 điểm và KHÔNG cùng chiều, nên nấc chọn ở thang thô
// bắt buộc phải đo lại trước khi chốt — nhất là khi dải chỉ rộng 10 điểm.
if (process.argv.includes("--verify")) {
  const files = process.argv.slice(process.argv.indexOf("--verify") + 1).filter((f) => !f.startsWith("-"));
  const rows = files.flatMap((f) => JSON.parse(fs.readFileSync(f, "utf8")));
  const TOPK = Number(process.env.TOPK || 12);
  const SHARD = Number(process.env.SHARD || 0), NSHARD = Number(process.env.NSHARD || 1);
  const byLv = {};
  for (const r of rows) (byLv[r.n] = byLv[r.n] || []).push(r);
  const lvls = Object.keys(byLv).map(Number).sort((a, b) => a - b).filter((_, i) => i % NSHARD === SHARD);
  const jobs = [];
  for (const n of lvls) {
    const top = byLv[n].slice().sort((a, b) => (distOf(a, n) + spreadPen(a) + a.cars * 0.05) - (distOf(b, n) + spreadPen(b) + b.cars * 0.05)).slice(0, TOPK);
    for (const r of top) jobs.push({ n, r, L: buildX(d[n], n, r.rung) });
  }
  console.error(`verify shard ${SHARD}: ${lvls.length} level x ${TOPK} = ${jobs.length} phep do (n=${N_B})`);
  const CH = Number(process.env.CHUNK || 24);
  const out = [];
  for (let s = 0; s < jobs.length; s += CH) {
    const part = jobs.slice(s, s + CH);
    const g = gradeBatch(part.map((j) => j.L), { n: N_B, trials: TRIALS, tag: `v5_${SHARD}_${s}` });
    part.forEach((j, i) => out.push({ n: j.n, b: g[i].b, d: g[i].d, win: g[i].win, cars: j.L.chests.length, rung: j.r.rung }));
    console.error(`  ${Math.min(s + CH, jobs.length)}/${jobs.length}`);
  }
  console.log(JSON.stringify(out));
  process.exit(0);
}

if (process.argv.includes("--pick")) {
  const files = process.argv.slice(process.argv.indexOf("--pick") + 1);
  const rows = files.flatMap((f) => JSON.parse(fs.readFileSync(f, "utf8")));
  const byLv = {};
  for (const r of rows) (byLv[r.n] = byLv[r.n] || []).push(r);
  const out = {}, report = [];
  for (const n of Object.keys(byLv).map(Number).sort((a, b) => a - b)) {
    const cands = byLv[n].slice().sort((a, b) => distOf(a, n) - distOf(b, n));
    let near = cands.filter((r) => distOf(r, n) <= 8);
    if (!near.length) near = cands.filter((r) => distOf(r, n) <= 15);
    const pool = (near.length ? near : cands).slice(0, 10);
    for (const r of pool) r.lossAt = lossProfile(buildX(d[n], n, r.rung)).lossAt;
    const key = (r) => distOf(r, n) + spreadPen(r) + positionPenalty(r.lossAt) + r.cars * 0.25;
    const best = pool.slice().sort((a, b) => key(a) - key(b))[0];
    const L = buildX(d[n], n, best.rung);
    out[n] = L; report.push({ n, ...best, L });
  }
  const c0 = cfg(30);
  console.log("lv   | moc   |  B  |  D  | thua@ | xe | lop2 | hid | doi | nac");
  for (const r of report) {
    const c = cfg(r.n);
    const lay = r.L.layer2 ? r.L.layer2.filter((v) => v >= 0).length : 0;
    const hid = r.L.hidden ? r.L.hidden.filter((v) => v >= 0).length : 0;
    const tw = new Set(r.L.chests.filter((x) => x.pairId != null).map((x) => x.pairId)).size;
    console.log(`L${String(r.n).padEnd(4)}| ${c.t - c.band}-${c.t + c.band} | ${String(r.b).padStart(3)} | ${String(r.d).padStart(3)} |` +
      ` ${String(r.lossAt ?? "-").padStart(4)}% | ${String(r.cars).padStart(2)} | ${String(lay).padStart(4)} | ${String(hid).padStart(3)} | ${String(tw).padStart(3)} |` +
      ` cap${r.rung.cap} w${r.rung.wave} p${r.rung.pressure} mc${r.rung.minCar}${distOf(r, r.n) > 0 ? "   << lech " + distOf(r, r.n) : ""}`);
  }
  void c0;
  if (process.env.DRY === "1") { console.log("\nDRY=1 — khong ghi"); process.exit(0); }
  for (const r of report) d[r.n] = r.L;
  writeD(d);
  console.log("\nda ghi src/levels/designed.json");
  process.exit(0);
}

console.log("dung: --scan (LEVELS/SHARD/NSHARD) > q.json ; --pick q*.json");
