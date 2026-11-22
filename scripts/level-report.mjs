// Báo cáo THEO LEVEL từ log thật, trong N giờ gần nhất.
//
//   node scripts/level-report.mjs                 # 24h, mọi level có người chơi
//   HOURS=6 LV=20-40 node scripts/level-report.mjs
//
// Cần khoá đọc: FB_SECRET=<khoá>, hoặc để trống thì đọc file đã tải sẵn ở FILE=.
//
// Vì sao là script chứ không phải `node -e` gõ tay: `node -e` chạy mã tuỳ ý nên không thể nằm
// trong danh sách cho phép, và mỗi lần xem số lại phải bấm duyệt một lần. Một file cố định thì
// khai đúng một dòng `Bash(node scripts/level-report.mjs)` là xong.
//
// CỘT "bỏ đi" ĐỌC THẾ NÀO: = người bắt đầu level này mà không bao giờ bắt đầu level sau. Nó
// GỘP hai chuyện khác hẳn nhau — bỏ vì thua, và thắng rồi vẫn bỏ — nên có thêm cột "bỏ sau
// khi thắng" để tách. Cột này cũng THỔI PHỒNG với người đang chơi dở: ai vừa tới level đó và
// chưa quay lại vẫn bị tính là đã bỏ.
import fs from "node:fs";
import { readD, levelFingerprint } from "./genlib.mjs";

const DB = "https://hop-n-7d1af-default-rtdb.asia-southeast1.firebasedatabase.app";
const HOURS = Number(process.env.HOURS || 24);
const [LO, HI] = (process.env.LV || "1-9999").split("-").map(Number);
// Múi giờ dùng để CẮT NGÀY. Mặc định +7 (giờ VN); TZ_OFFSET=0 để khớp cách CrazyGames tính.
const TZ = (process.env.TZ_OFFSET != null ? Number(process.env.TZ_OFFSET) : 7) * 3600e3;
// FROM/TO — chọn khoảng theo NGÀY, cả hai đầu đều TÍNH CẢ NGÀY ĐÓ: FROM=2026-08-11 TO=2026-08-14
// là trọn bốn ngày 11,12,13,14. Đặt FROM thì HOURS bị bỏ qua. Thiếu TO thì lấy tới bây giờ.
const dayMs = (s) => Date.parse(s + "T00:00:00Z") - TZ;
const since = process.env.FROM ? dayMs(process.env.FROM) : Date.now() - HOURS * 3600e3;
const until = process.env.TO ? dayMs(process.env.TO) + 864e5 : Date.now() + 36e5;
if (process.env.FROM && !Number.isFinite(since)) { console.error("FROM/TO phai dang 2026-08-11"); process.exit(1); }

let raw;
if (process.env.FILE) {
  const j = JSON.parse(fs.readFileSync(process.env.FILE, "utf8"));
  raw = Object.values(j.runs || j);
} else if (process.env.FB_SECRET) {
  const q = `orderBy=%22at%22&startAt=${since}&auth=${encodeURIComponent(process.env.FB_SECRET)}`;
  const res = await fetch(`${DB}/runs.json?${q}`);
  if (!res.ok) { console.error("loi", res.status, await res.text()); process.exit(1); }
  raw = Object.values((await res.json()) || {});
} else {
  // Không có khoá thì mượn firebase CLI — nó đã đăng nhập sẵn bằng tài khoản chủ dự án, nên
  // không phải cất khoá bí mật ở đâu cả. Chậm hơn (~10s cho lần npx đầu) nhưng đổi lại cả báo
  // cáo chỉ còn MỘT lệnh, khai một dòng vào danh sách cho phép là không phải bấm duyệt nữa.
  const { execFileSync } = await import("node:child_process");
  const out = execFileSync("npx", ["--yes", "firebase-tools@13", "database:get", "/runs",
    "--order-by", "at", "--start-at", String(since)], { encoding: "utf8", maxBuffer: 1e9, shell: true });
  const line = out.trim().split("\n").filter((l) => l.trim().startsWith("{")).pop();
  if (!line) { console.error("khong doc duoc du lieu tu firebase CLI"); process.exit(1); }
  raw = Object.values(JSON.parse(line) || {});
}

const now = Date.now();
// Chặn CẢ HAI ĐẦU: `until` cắt trên (FROM/TO), và nó cũng loại luôn bản ghi có mốc thời gian
// trong TƯƠNG LAI — đồng hồ máy người chơi lệch là chuyện có thật, dữ liệu đã gặp dòng đề ngày
// 19-20/8 khi mới là 14/8.
const rows = raw.filter((r) => r && r.at >= since && r.at <= Math.min(until, now + 36e5) && r.lvl > 0
  && r.host !== "web" && !/^localhost|^127\./.test(r.from || ""));

// một VÁN = một lượt bấm vào level, gộp các lần hồi sinh của cùng lượt đó
const m = new Map();
for (const r of rows) {
  const k = `${r.dev}|${r.lvl}|${r.run ?? r.at}`;
  const cur = m.get(k);
  if (!cur || r.result === "win") m.set(k, r);
}
const g = [...m.values()];
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
const d = readD();

const lv = new Map();
for (const r of g) {
  if (!lv.has(r.lvl)) lv.set(r.lvl, { devs: new Set(), pass: new Set(), n: 0, w: 0, ms: 0, sigs: new Set(), first: {} });
  const o = lv.get(r.lvl);
  o.devs.add(r.dev); o.n++; o.ms += r.ms || 0;
  if (r.sig) o.sigs.add(r.sig);
  if (r.result === "win") { o.w++; o.pass.add(r.dev); }
}
for (const r of g.sort((a, b) => a.at - b.at)) {
  const o = lv.get(r.lvl);
  if (!(r.dev in o.first)) o.first[r.dev] = r.result === "win";
}

// ---- COHORT=30 — nhóm người CUỐI CÙNG vượt được L30 thì NGÀY ĐẦU họ đi tới đâu? ----------
// Câu hỏi này chỉ trả lời được khi nhìn cả lịch sử, nên nhớ đặt HOURS đủ dài.
// ⚠ Người có ngày đầu trùng ngày ĐẦU TIÊN của dữ liệu thì có thể đã chơi từ trước đó mà không
// có log — cột "ngày đầu" đánh dấu họ để không đọc nhầm thành người mới.
if (process.env.COHORT) {
  const T = Number(process.env.COHORT);
  const day = (ms) => new Date(ms + 7 * 3600e3).toISOString().slice(0, 10);
  const maxAll = new Map(), firstDay = new Map(), maxFirst = new Map();
  for (const r of g) {
    maxAll.set(r.dev, Math.max(maxAll.get(r.dev) || 0, r.lvl));
    const d0 = firstDay.get(r.dev);
    if (!d0 || r.at < d0) firstDay.set(r.dev, r.at);
  }
  for (const r of g) {
    if (day(r.at) !== day(firstDay.get(r.dev))) continue;
    maxFirst.set(r.dev, Math.max(maxFirst.get(r.dev) || 0, r.lvl));
  }
  const cohort = [...maxAll.entries()].filter(([, v]) => v > T).map(([k]) => k);
  const rows2 = cohort.map((k) => ({ dev: k, first: maxFirst.get(k) || 0, all: maxAll.get(k), d: day(firstDay.get(k)) }))
    .sort((a, b) => b.all - a.all);
  const firstDataDay = day(Math.min(...g.map((r) => r.at)));
  console.log(`NHOM vuot L${T}: ${rows2.length} nguoi — ngay DAU HO CHOI thi toi level nao\n`);
  console.log("  may     ngay dau     max ngay dau   max tong cong");
  for (const r of rows2) {
    console.log(`  ${r.dev.padEnd(8)}${r.d}${r.d === firstDataDay ? "*" : " "}${String(r.first).padStart(12)}${String(r.all).padStart(16)}`);
  }
  const v = rows2.map((r) => r.first).sort((a, b) => a - b);
  const med = v.length % 2 ? v[(v.length - 1) / 2] : Math.round((v[v.length / 2 - 1] + v[v.length / 2]) / 2);
  console.log(`\n  trung vi max NGAY DAU = L${med}   (thap nhat L${v[0]}, cao nhat L${v[v.length - 1]})`);
  console.log(`  * = ngay dau trung ngay dau cua du lieu (${firstDataDay}) — co the ho da choi tu truoc do\n`);
}

// ---- STALL=30-45 — bao nhiêu người DỪNG HẲN ở đúng từng level -----------------------------
// Khác cột "bỏ đi" ở bảng dưới: đây là level CAO NHẤT máy đó từng chạm, nên nó bắt được cả
// người vào level rồi thoát giữa chừng — ván bỏ dở KHÔNG ghi log nên level đó không hề xuất
// hiện, và bảng theo level không thể thấy họ.
if (process.env.STALL) {
  const [a, b] = process.env.STALL.split("-").map(Number);
  const maxAll = new Map();
  for (const r of g) maxAll.set(r.dev, Math.max(maxAll.get(r.dev) || 0, r.lvl));
  const vals = [...maxAll.values()];
  console.log(`DUNG HAN o dau (level cao nhat tung cham), L${a}-${b}:`);
  for (let n = a; n <= b; n++) {
    const k = vals.filter((v) => v === n).length;
    if (!k) continue;
    console.log(`  L${String(n).padEnd(4)}${String(k).padStart(4)} nguoi  ${"#".repeat(k)}`);
  }
  console.log("");
}

// ---- TOP=10 — những máy chơi NHIỀU NHẤT, và họ đang ở level nào -------------------------
// "Chơi nhiều nhất" và "đi xa nhất" KHÔNG cùng một người: đứng lì ở một level khó cũng đẩy số
// ván lên rất cao. Nên bảng này in cả hai cột cạnh nhau.
if (process.env.TOP) {
  const K = Number(process.env.TOP);
  const per = new Map();
  for (const r of g) {
    if (!per.has(r.dev)) per.set(r.dev, { n: 0, max: 0, last: 0, lastLv: 0, days: new Set(), ms: 0 });
    const o = per.get(r.dev);
    o.n++; o.ms += r.ms || 0;
    o.max = Math.max(o.max, r.lvl);
    o.days.add(new Date(r.at + 7 * 3600e3).toISOString().slice(0, 10));
    if (r.at > o.last) { o.last = r.at; o.lastLv = r.lvl; }
  }
  const rows2 = [...per.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, K);
  console.log(`TOP ${K} may CHOI NHIEU NHAT:`);
  console.log("  may       van   level cao nhat   level ban cuoi   ngay   gio choi");
  for (const [dev, o] of rows2) {
    console.log(`  ${dev.padEnd(9)}${String(o.n).padStart(4)}${String(o.max).padStart(15)}${String(o.lastLv).padStart(17)}` +
      `${String(o.days.size).padStart(7)}${String((o.ms / 3600e3).toFixed(1)).padStart(10)}`);
  }
  const far = [...per.entries()].sort((a, b) => b[1].max - a[1].max)[0];
  console.log(`\n  di XA nhat: ${far[0]} — level ${far[1].max} (${far[1].n} van)\n`);
}

// ---- SEQ=1 — đường đi của từng máy, và chỗ NHẢY COÓC -------------------------------------
// Bình thường: thắng level n → ván sau là n+1. Bất thường đáng để ý:
//   • nhảy TIẾN >1 bậc  → tiến độ bị nhảy (dùng ?level=, hoặc lưu tiến độ bị lệch)
//   • nhảy sau khi THUA → thua mà vẫn được đi tiếp
//   • level ngoài dải  → bàn thử thách hằng ngày (9001+) hoặc dữ liệu hỏng
if (process.env.SEQ) {
  const seq = new Map();
  for (const r of [...g].sort((a, b) => a.at - b.at)) {
    if (!seq.has(r.dev)) seq.set(r.dev, []);
    seq.get(r.dev).push(r);
  }
  const LEVEL_MAX = Number(process.env.LEVEL_MAX || 586);
  const odd = [];
  for (const [dev, list] of seq) {
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1], b = list[i];
      if (b.lvl > LEVEL_MAX || a.lvl > LEVEL_MAX) continue; // bàn ngoài tiến trình, xét riêng
      const step = b.lvl - a.lvl;
      if (step > 1) odd.push({ dev, from: a.lvl, to: b.lvl, step, res: a.result, at: b.at });
    }
  }
  const out = seq.size;
  console.log(`DUONG DI: ${out} may trong khoang nay`);
  console.log(`  nhay TIEN hon 1 bac: ${odd.length} lan`);
  for (const o of odd.slice(0, 25)) {
    console.log(`    ${o.dev}  L${o.from} (${o.res}) -> L${o.to}   +${o.step} bac   ${new Date(o.at + 7 * 3600e3).toISOString().slice(11, 16)}`);
  }
  const outside = g.filter((r) => r.lvl > LEVEL_MAX);
  if (outside.length) {
    const byLv = {};
    for (const r of outside) byLv[r.lvl] = (byLv[r.lvl] || 0) + 1;
    console.log(`  van o level NGOAI 1-${LEVEL_MAX}: ${outside.length} van — ` +
      Object.entries(byLv).map(([k, v]) => `L${k}×${v}`).join(", "));
  }
  console.log("");
}

// ---- RET=1 — retention D1/D2/D3 tính từ log của chính game -------------------------------
// ⚠ CON SỐ NÀY KHÔNG SO THẲNG ĐƯỢC VỚI CRAZYGAMES. Ta chỉ ghi log khi một ván KẾT THÚC, nên
// "người chơi" ở đây = người đánh xong ít nhất một ván; ai mở game rồi thoát giữa màn đầu thì
// CrazyGames đếm còn ta thì không. Mẫu số của ta nhỏ hơn → retention của ta CAO HƠN của họ.
// TZ=0 để cắt ngày theo UTC (CrazyGames dùng UTC), mặc định +7 giờ VN.
if (process.env.RET) {
  const TZ = (process.env.TZ_OFFSET != null ? Number(process.env.TZ_OFFSET) : 7) * 3600e3;
  const day = (ms) => new Date(ms + TZ).toISOString().slice(0, 10);
  const seen = new Map(); // dev -> Set ngày
  for (const r of g) {
    if (!seen.has(r.dev)) seen.set(r.dev, new Set());
    seen.get(r.dev).add(day(r.at));
  }
  const first = new Map();
  for (const [dev, days] of seen) first.set(dev, [...days].sort()[0]);
  const byCohort = new Map();
  for (const [dev, d0] of first) {
    if (!byCohort.has(d0)) byCohort.set(d0, []);
    byCohort.get(d0).push(dev);
  }
  const plus = (d0, k) => new Date(Date.parse(d0 + "T00:00:00Z") + k * 864e5).toISOString().slice(0, 10);
  const lastDay = day(Math.max(...g.map((r) => r.at)));
  console.log(`RETENTION (ngay cat theo ${TZ ? "gio VN +7" : "UTC"}), tinh tren nguoi DA DANH XONG it nhat 1 van:`);
  console.log("  ngay dau     nguoi      D1        D2        D3");
  let sN = 0, sR = 0;
  for (const d0 of [...byCohort.keys()].sort()) {
    const devs = byCohort.get(d0);
    const cell = (k) => {
      if (plus(d0, k) > lastDay) return "   —   ";
      const n = devs.filter((v) => seen.get(v).has(plus(d0, k))).length;
      return `${String(n).padStart(3)} ${String(pct(n, devs.length) + "%").padStart(4)}`;
    };
    if (plus(d0, 1) <= lastDay) { sN += devs.length; sR += devs.filter((v) => seen.get(v).has(plus(d0, 1))).length; }
    console.log(`  ${d0}${String(devs.length).padStart(8)}   ${cell(1)}  ${cell(2)}  ${cell(3)}`);
  }
  console.log(`\n  D1 gop lai: ${sR}/${sN} = ${pct(sR, sN)}%`);
  // Thẻ "quay lại" trên stats.html KHÔNG phải D1. Nó là "% người chơi từ 2 NGÀY TRỞ LÊN trong
  // khoảng đang xem" — mẫu số là mọi người chơi chứ không riêng người mới, và không đòi hai ngày
  // phải liền nhau. In cạnh nhau để khỏi tưởng hai con số phải bằng nhau.
  // D2/D3 gộp lại + phân bố SỐ NGÀY đã chơi. Cột D1/D2/D3 ở bảng trên là theo từng lứa; ở đây
  // gộp mọi lứa đã đủ thời gian, và thêm câu hỏi thẳng thắn nhất: bao nhiêu người chơi quá 1 ngày.
  for (const k of [2, 3]) {
    let n = 0, r = 0;
    for (const [d0, devs] of byCohort) {
      if (plus(d0, k) > lastDay) continue;
      n += devs.length;
      r += devs.filter((v) => seen.get(v).has(plus(d0, k))).length;
    }
    if (n) console.log(`  D${k} gop lai: ${r}/${n} = ${pct(r, n)}%`);
  }
  {
    const hist = {};
    for (const days of seen.values()) { const k = Math.min(days.size, 5); hist[k] = (hist[k] || 0) + 1; }
    console.log("  so NGAY da choi (moi may):");
    for (const k of [1, 2, 3, 4, 5]) if (hist[k]) console.log(`    ${k === 5 ? "5+" : k} ngay${String(hist[k]).padStart(7)} nguoi  ${String(pct(hist[k], seen.size) + "%").padStart(5)}  ${"#".repeat(pct(hist[k], seen.size))}`);
  }
  const multi = [...seen.values()].filter((s) => s.size > 1).length;
  console.log(`  "quay lai" kieu stats.html (choi >=2 ngay bat ky): ${multi}/${seen.size} = ${pct(multi, seen.size)}%\n`);
}

// ---- DAYQ=1 — mỗi lứa người MỚI của một ngày cư xử thế nào NGAY HÔM ĐÓ -------------------
// Dùng khi retention tụt và cần biết tụt vì AI ĐẾN (nguồn traffic đổi) hay vì HỌ GẶP GÌ (game
// đổi). Nếu lứa sau chơi ít ván hơn, đi nông hơn ngay ngày đầu → chất lượng phiên đầu giảm.
// Nếu họ chơi y hệt lứa trước mà vẫn không quay lại → người đến đã khác, không phải game.
if (process.env.DAYQ) {
  const TZ = (process.env.TZ_OFFSET != null ? Number(process.env.TZ_OFFSET) : 7) * 3600e3;
  const day = (ms) => new Date(ms + TZ).toISOString().slice(0, 10);
  const firstAt = new Map(), daysOf = new Map();
  for (const r of g) {
    if (!firstAt.has(r.dev) || r.at < firstAt.get(r.dev)) firstAt.set(r.dev, r.at);
    if (!daysOf.has(r.dev)) daysOf.set(r.dev, new Set());
    daysOf.get(r.dev).add(day(r.at));
  }
  const coh = new Map();
  for (const [dev, t] of firstAt) {
    const d0 = day(t);
    if (!coh.has(d0)) coh.set(d0, []);
    coh.get(d0).push(dev);
  }
  const d1Runs = new Map(), d1Max = new Map(), d1Build = new Map();
  for (const r of g) {
    if (day(r.at) !== day(firstAt.get(r.dev))) continue;
    d1Runs.set(r.dev, (d1Runs.get(r.dev) || 0) + 1);
    d1Max.set(r.dev, Math.max(d1Max.get(r.dev) || 0, r.lvl));
    if (!d1Build.has(r.dev)) d1Build.set(r.dev, r.build || "?");
  }
  const plus1 = (d0) => new Date(Date.parse(d0 + "T00:00:00Z") + 864e5).toISOString().slice(0, 10);
  const lastDay = day(Math.max(...g.map((r) => r.at)));
  console.log("LUA NGUOI MOI theo ngay — ho lam gi NGAY HOM DAU:");
  console.log("  ngay        nguoi   van/nguoi   max lv (trung vi)   %toi L5   D1      build chinh");
  for (const d0 of [...coh.keys()].sort()) {
    const devs = coh.get(d0);
    if (devs.length < 5) continue;
    const runs = devs.reduce((a, x) => a + (d1Runs.get(x) || 0), 0) / devs.length;
    const mx = devs.map((x) => d1Max.get(x) || 0).sort((a, b) => a - b);
    const med = mx[Math.floor(mx.length / 2)];
    const toL5 = devs.filter((x) => (d1Max.get(x) || 0) >= 5).length;
    const d1 = plus1(d0) > lastDay ? null : devs.filter((x) => daysOf.get(x).has(plus1(d0))).length;
    const bc = {};
    for (const x of devs) bc[d1Build.get(x)] = (bc[d1Build.get(x)] || 0) + 1;
    const top = Object.entries(bc).sort((a, b) => b[1] - a[1])[0];
    console.log(`  ${d0}${String(devs.length).padStart(8)}${runs.toFixed(1).padStart(12)}` +
      `${String(med).padStart(20)}${String(pct(toL5, devs.length) + "%").padStart(10)}` +
      `${String(d1 == null ? "—" : pct(d1, devs.length) + "%").padStart(7)}   ${top[0]} (${pct(top[1], devs.length)}%)`);
  }
  console.log("");
}

// ---- RETSIG=1 — D1 tụt là THẬT hay là nhiễu, và người quay lại vào chơi từ đâu -----------
// Hai câu hỏi tách bạch:
//   a) kiểm định hai tỉ lệ giữa các lứa liền nhau → chênh lệch có vượt nổi sai số không;
//   b) người quay lại mở game ra là chơi level nào → nếu họ về L1 thì TIẾN ĐỘ BỊ MẤT, và đó
//      là thứ giết retention mà không bảng nào khác nhìn thấy.
if (process.env.RETSIG) {
  const TZ = (process.env.TZ_OFFSET != null ? Number(process.env.TZ_OFFSET) : 7) * 3600e3;
  const day = (ms) => new Date(ms + TZ).toISOString().slice(0, 10);
  const firstAt = new Map(), daysOf = new Map();
  for (const r of g) {
    if (!firstAt.has(r.dev) || r.at < firstAt.get(r.dev)) firstAt.set(r.dev, r.at);
    if (!daysOf.has(r.dev)) daysOf.set(r.dev, new Set());
    daysOf.get(r.dev).add(day(r.at));
  }
  const coh = new Map();
  for (const [dev, t] of firstAt) {
    const d0 = day(t);
    if (!coh.has(d0)) coh.set(d0, []);
    coh.get(d0).push(dev);
  }
  const plus1 = (d0) => new Date(Date.parse(d0 + "T00:00:00Z") + 864e5).toISOString().slice(0, 10);
  const lastDay = day(Math.max(...g.map((r) => r.at)));
  const stats = [];
  for (const d0 of [...coh.keys()].sort()) {
    const devs = coh.get(d0);
    if (devs.length < 30 || plus1(d0) > lastDay) continue;
    const back = devs.filter((x) => daysOf.get(x).has(plus1(d0))).length;
    stats.push({ d0, n: devs.length, back, p: back / devs.length });
  }
  // xấp xỉ hàm phân phối chuẩn — đủ chính xác cho việc "có đáng tin không"
  const phi = (z) => { const t = 1 / (1 + 0.2316419 * Math.abs(z)); const d = 0.3989423 * Math.exp(-z * z / 2);
    const pr = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
    return z > 0 ? 1 - pr : pr; };
  console.log("D1 tung lua + kiem dinh voi lua LIEN TRUOC (hai ti le, hai phia):");
  for (let i = 0; i < stats.length; i++) {
    const s = stats[i];
    let note = "";
    if (i > 0) {
      const a = stats[i - 1];
      const pp = (a.back + s.back) / (a.n + s.n);
      const se = Math.sqrt(pp * (1 - pp) * (1 / a.n + 1 / s.n));
      const z = se ? (a.p - s.p) / se : 0;
      const pv = 2 * (1 - phi(Math.abs(z)));
      note = `  z=${z.toFixed(2)}  p=${pv.toFixed(3)}  ${pv < 0.05 ? "<< KHAC THAT SU" : "khong du bang chung"}`;
    }
    // khoảng tin cậy 95% (Wilson) — con số nhỏ thì khoảng này rộng đến giật mình
    const z0 = 1.96, n = s.n, ph = s.p;
    const den = 1 + z0 * z0 / n, ctr = (ph + z0 * z0 / (2 * n)) / den;
    const half = z0 * Math.sqrt(ph * (1 - ph) / n + z0 * z0 / (4 * n * n)) / den;
    console.log(`  ${s.d0}  ${String(s.back).padStart(3)}/${String(s.n).padStart(3)} = ${(100 * s.p).toFixed(1)}%` +
      `  [KTC 95%: ${(100 * (ctr - half)).toFixed(1)}-${(100 * (ctr + half)).toFixed(1)}%]${note}`);
  }
  // So HAI ĐẦU chứ không chỉ từng bước: mỗi bước một mình có thể chìm trong nhiễu trong khi
  // tổng ba bước lại vượt ngưỡng. Đây là chỗ trả lời "tụt thật hay tưởng tượng".
  if (stats.length >= 3) {
    const a = stats[stats.length - 3], b = stats[stats.length - 1];
    const pp = (a.back + b.back) / (a.n + b.n);
    const se = Math.sqrt(pp * (1 - pp) * (1 / a.n + 1 / b.n));
    const z = se ? (a.p - b.p) / se : 0;
    const pv = 2 * (1 - phi(Math.abs(z)));
    console.log(`\n  HAI DAU ${a.d0} (${(100 * a.p).toFixed(1)}%) vs ${b.d0} (${(100 * b.p).toFixed(1)}%):` +
      `  z=${z.toFixed(2)}  p=${pv.toFixed(3)}  ${pv < 0.05 ? "<< CO THAT, khong phai nhieu" : "van chua du bang chung"}`);
  }

  // b) người quay lại chơi tiếp từ level nào
  console.log("\nNGUOI QUAY LAI mo game ra thi choi level nao (so voi level cao nhat hom truoc):");
  let keep = 0, reset = 0;
  for (const [dev, days] of daysOf) {
    const ds = [...days].sort();
    for (let i = 1; i < ds.length; i++) {
      const prevMax = Math.max(...g.filter((r) => r.dev === dev && day(r.at) <= ds[i - 1]).map((r) => r.lvl));
      const back = g.filter((r) => r.dev === dev && day(r.at) === ds[i]).sort((a, b) => a.at - b.at)[0];
      if (!back) continue;
      if (prevMax >= 5 && back.lvl <= 2) reset++; else keep++;
    }
  }
  console.log(`  choi tiep dung cho cu: ${keep} luot   |   ve lai L1-2 du hom truoc da qua L5: ${reset} luot`);
  console.log(reset > keep * 0.2 ? "  ⚠ TIEN DO CO VE BI MAT — dao sau chỗ nay" : "  → tien do duoc giu, khong phai loi luu tien do");
  console.log("");
}

// ---- CHURN=1 — người BỎ HẲN dừng lại ở level nào -----------------------------------------
// Lấy người chỉ chơi ĐÚNG MỘT NGÀY rồi biến mất, xem level cao nhất họ chạm tới hôm đó. Khác
// cột "bỏ đi" của bảng level: cột kia hỏi "ai không sang level sau", còn đây hỏi "ai rời GAME
// và rời ở đâu" — người đi tiếp level sau rồi mới bỏ thì không tính vào đây.
//
// ⚠ Ngày CUỐI của dữ liệu bị loại: người chơi hôm nay chưa có cơ hội quay lại, gộp họ vào sẽ
// biến toàn bộ người mới hôm nay thành "đã bỏ".
if (process.env.CHURN) {
  const TZ = (process.env.TZ_OFFSET != null ? Number(process.env.TZ_OFFSET) : 7) * 3600e3;
  const day = (ms) => new Date(ms + TZ).toISOString().slice(0, 10);
  const daysOf = new Map(), maxOf = new Map(), runsOf = new Map(), lastRes = new Map();
  for (const r of [...g].sort((a, b) => a.at - b.at)) {
    if (!daysOf.has(r.dev)) { daysOf.set(r.dev, new Set()); maxOf.set(r.dev, 0); runsOf.set(r.dev, 0); }
    daysOf.get(r.dev).add(day(r.at));
    maxOf.set(r.dev, Math.max(maxOf.get(r.dev), r.lvl));
    runsOf.set(r.dev, runsOf.get(r.dev) + 1);
    lastRes.set(r.dev, r.result);
  }
  const lastDay = day(Math.max(...g.map((r) => r.at)));
  const churn = [...daysOf.entries()]
    .filter(([, ds]) => ds.size === 1 && ![...ds][0].startsWith(lastDay))
    .map(([dev]) => dev);
  const mx = churn.map((d) => maxOf.get(d)).sort((a, b) => a - b);
  const med = mx[Math.floor(mx.length / 2)];
  const q = (p) => mx[Math.floor(mx.length * p)];
  console.log(`NGUOI BO HAN (chi choi 1 ngay, khong ke ngay cuoi ${lastDay}): ${churn.length} nguoi`);
  console.log(`  level cao nhat ho cham toi — trung vi L${med}   (25% duoi L${q(0.25)}, 75% duoi L${q(0.75)}, 90% duoi L${q(0.9)})`);
  const hist = {};
  for (const v of mx) hist[v] = (hist[v] || 0) + 1;
  console.log("  dung o dau:");
  for (const k of Object.keys(hist).map(Number).sort((a, b) => a - b)) {
    if (k > Number(process.env.CHURN_MAX || 15)) break;
    const n = hist[k];
    console.log(`    L${String(k).padEnd(3)}${String(n).padStart(5)} nguoi  ${String(pct(n, churn.length) + "%").padStart(5)}  ${"#".repeat(Math.round(n / 3))}`);
  }
  const rest = mx.filter((v) => v > Number(process.env.CHURN_MAX || 15)).length;
  console.log(`    tren L${process.env.CHURN_MAX || 15}: ${rest} nguoi (${pct(rest, churn.length)}%)`);
  // ván CUỐI CÙNG của họ là thắng hay thua — bỏ vì bí, hay bỏ dù đang thắng?
  const lostLast = churn.filter((d) => lastRes.get(d) === "lose").length;
  console.log(`  van cuoi cung: ${lostLast} nguoi THUA (${pct(lostLast, churn.length)}%), ` +
    `${churn.length - lostLast} nguoi THANG roi van bo (${pct(churn.length - lostLast, churn.length)}%)`);
  const oneRun = churn.filter((d) => runsOf.get(d) === 1).length;
  console.log(`  chi choi DUNG 1 van roi di: ${oneRun} nguoi (${pct(oneRun, churn.length)}%)`);

  // TÁCH THEO NGÀY: chỗ bỏ có dịch đi không? Nếu một bản build làm hỏng khúc đầu thì trung vị
  // phải tụt và tỉ lệ dừng ở L1-2 phải vọt lên đúng ngày đó.
  const dayOfDev = new Map();
  for (const d of churn) dayOfDev.set(d, [...daysOf.get(d)][0]);
  const byD = new Map();
  for (const d of churn) {
    const k = dayOfDev.get(d);
    if (!byD.has(k)) byD.set(k, []);
    byD.get(k).push(d);
  }
  console.log("\n  theo ngay — cho bo co dich khong:");
  console.log("    ngay        nguoi bo   trung vi   %dung o L1-2   %thang van bo   van/nguoi");
  for (const k of [...byD.keys()].sort()) {
    const arr = byD.get(k);
    if (arr.length < 10) continue;
    const v = arr.map((d) => maxOf.get(d)).sort((a, b) => a - b);
    const m = v[Math.floor(v.length / 2)];
    const low = v.filter((x) => x <= 2).length;
    const won = arr.filter((d) => lastRes.get(d) !== "lose").length;
    const rp = arr.reduce((a, d) => a + runsOf.get(d), 0) / arr.length;
    console.log(`    ${k}${String(arr.length).padStart(11)}${("L" + m).padStart(11)}` +
      `${String(pct(low, arr.length) + "%").padStart(15)}${String(pct(won, arr.length) + "%").padStart(16)}${rp.toFixed(1).padStart(12)}`);
  }
  console.log("");
}

// ---- SIGDAY=1 — mỗi ngày người chơi GẶP bản level nào -------------------------------------
// Đọc từ chính ván chơi chứ không đọc git: git nói cái gì được commit, còn đây nói cái gì THỰC SỰ
// tới tay người chơi. Bản build cũ nằm trong cache trình duyệt vẫn phục vụ level cũ nhiều ngày
// sau khi commit — hai thứ đó lệch nhau là chuyện thường.
if (process.env.SIGDAY) {
  const TZ = (process.env.TZ_OFFSET != null ? Number(process.env.TZ_OFFSET) : 7) * 3600e3;
  const day = (ms) => new Date(ms + TZ).toISOString().slice(0, 10);
  const days = [...new Set(g.map((r) => day(r.at)))].sort();
  const lvls = [...new Set(g.map((r) => r.lvl))].filter((n) => n >= LO && n <= HI).sort((a, b) => a - b);
  console.log("VAN TAY LEVEL theo ngay (sig×so van; ⟵ = doi so voi ngay truoc):");
  console.log("  lv   " + days.map((d) => d.slice(5)).join("            "));
  for (const n of lvls) {
    const cells = days.map((d) => {
      const c = {};
      for (const r of g) if (r.lvl === n && day(r.at) === d && r.sig) c[r.sig] = (c[r.sig] || 0) + 1;
      const e = Object.entries(c).sort((a, b) => b[1] - a[1]);
      return { txt: e.length ? e.map(([s, k]) => `${s}×${k}`).join(" ") : "—", top: e[0]?.[0] || null };
    });
    let changed = false;
    for (let i = 1; i < cells.length; i++) if (cells[i].top && cells[i - 1].top && cells[i].top !== cells[i - 1].top) changed = true;
    console.log(`  L${String(n).padEnd(4)}` + cells.map((c) => c.txt.padEnd(14)).join("") + (changed ? "  ⟵ CO DOI" : ""));
  }
  console.log("");
}

// ---- CUM=1 — phễu + THỜI GIAN CỘNG DỒN qua dải LV ----------------------------------------
// "giây/người" ở đây là TỔNG thời gian một người bỏ ra cho level đó, đã gộp cả những lần chơi
// lại — khác cột "giây" của bảng dưới (thời gian mỗi VÁN). Người thua ba lần rồi mới qua thì
// level đó ăn của họ gấp ba, và đó mới là thứ quyết định họ có ngồi tiếp hay không.
if (process.env.CUM) {
  const lvls = [...new Set(g.map((r) => r.lvl))].filter((n) => n >= LO && n <= HI).sort((a, b) => a - b);
  if (lvls.length) {
    const base = new Set(g.filter((r) => r.lvl === lvls[0]).map((r) => r.dev)).size;
    console.log(`PHEU + THOI GIAN CONG DON (moc L${lvls[0]} = 100%):`);
    console.log("  lv    nguoi   %so voi L" + String(lvls[0]).padEnd(3) + "  giay/nguoi   cong don");
    let cum = 0;
    for (const n of lvls) {
      const rs = g.filter((r) => r.lvl === n);
      const devs = new Set(rs.map((r) => r.dev)).size;
      const sec = rs.reduce((a, r) => a + (r.ms || 0), 0) / 1000 / devs;
      cum += sec;
      console.log(`  L${String(n).padEnd(4)}${String(devs).padStart(6)}${String(pct(devs, base) + "%").padStart(11)}` +
        `${String(Math.round(sec) + "s").padStart(13)}${String((cum / 60).toFixed(1) + " phut").padStart(13)}`);
    }
    console.log(`  → di het L${lvls[0]}-L${lvls[lvls.length - 1]} ton ${(cum / 60).toFixed(1)} phut choi\n`);
  }
}

// ---- D1BY=1 — đi SÂU tới đâu trong ngày đầu thì hôm sau quay lại nhiều tới đó -------------
// Câu hỏi ngược của CHURN: thay vì "người bỏ dừng ở đâu", hỏi "dừng ở đâu thì quay lại".
// Nếu có một mốc mà vượt qua là tỉ lệ quay lại nhảy vọt thì mốc đó chính là chỗ đáng dồn sức
// đẩy người chơi tới, và nó đo được chứ không phải đoán.
if (process.env.D1BY) {
  const TZ = (process.env.TZ_OFFSET != null ? Number(process.env.TZ_OFFSET) : 7) * 3600e3;
  const day = (ms) => new Date(ms + TZ).toISOString().slice(0, 10);
  const firstAt = new Map(), daysOf = new Map();
  for (const r of g) {
    if (!firstAt.has(r.dev) || r.at < firstAt.get(r.dev)) firstAt.set(r.dev, r.at);
    if (!daysOf.has(r.dev)) daysOf.set(r.dev, new Set());
    daysOf.get(r.dev).add(day(r.at));
  }
  const d1Max = new Map(), d1Runs = new Map(), d1Ms = new Map();
  for (const r of g) {
    if (day(r.at) !== day(firstAt.get(r.dev))) continue;
    d1Max.set(r.dev, Math.max(d1Max.get(r.dev) || 0, r.lvl));
    d1Runs.set(r.dev, (d1Runs.get(r.dev) || 0) + 1);
    d1Ms.set(r.dev, (d1Ms.get(r.dev) || 0) + (r.ms || 0));
  }
  const lastDay = day(Math.max(...g.map((r) => r.at)));
  const plus1 = (d0) => new Date(Date.parse(d0 + "T00:00:00Z") + 864e5).toISOString().slice(0, 10);
  // chỉ lấy người mà NGÀY HÔM SAU của họ đã trôi qua hết, không thì họ chưa có cơ hội quay lại
  const elig = [...firstAt.keys()].filter((x) => plus1(day(firstAt.get(x))) <= lastDay);
  const buckets = (process.env.D1_BUCKETS || "1,3,5,8,10,15,20,30,50").split(",").map(Number);
  console.log(`D1 THEO DO SAU NGAY DAU (${elig.length} nguoi da co ngay hom sau troi qua):`);
  console.log("  ngay dau di toi     nguoi   quay lai   D1     phut choi ngay dau");
  for (let i = 0; i < buckets.length; i++) {
    const lo = buckets[i], hi = i + 1 < buckets.length ? buckets[i + 1] - 1 : Infinity;
    const grp = elig.filter((x) => { const m = d1Max.get(x) || 0; return m >= lo && m <= hi; });
    if (!grp.length) continue;
    const back = grp.filter((x) => daysOf.get(x).has(plus1(day(firstAt.get(x))))).length;
    const mins = grp.reduce((a, x) => a + (d1Ms.get(x) || 0), 0) / 1000 / 60 / grp.length;
    const lbl = hi === Infinity ? `L${lo}+` : lo === hi ? `L${lo}` : `L${lo}-${hi}`;
    console.log(`  ${lbl.padEnd(18)}${String(grp.length).padStart(6)}${String(back).padStart(11)}` +
      `${String(pct(back, grp.length) + "%").padStart(7)}${mins.toFixed(1).padStart(14)} phut  ${"#".repeat(pct(back, grp.length))}`);
  }

  // NHÌN NGƯỢC LẠI: lấy riêng NGƯỜI ĐÃ QUAY LẠI, xem hôm trước họ đi tới đâu. Bảng trên trả lời
  // "đi tới X thì quay lại bao nhiêu %"; đoạn này trả lời "ai quay lại thì hôm trước đã đi tới
  // đâu" — cùng dữ liệu, nhưng câu sau mới nói được nên đặt mốc ở chỗ nào.
  {
    const backers = elig.filter((x) => daysOf.get(x).has(plus1(day(firstAt.get(x)))));
    const others = elig.filter((x) => !daysOf.get(x).has(plus1(day(firstAt.get(x)))));
    const med = (a) => { const v = a.map((x) => d1Max.get(x) || 0).sort((p, q) => p - q); return v.length ? v[Math.floor(v.length / 2)] : 0; };
    const avgMin = (a) => a.length ? (a.reduce((s2, x) => s2 + (d1Ms.get(x) || 0), 0) / 1000 / 60 / a.length) : 0;
    console.log(`
  NGUOI QUAY LAI (${backers.length}) — ngay D0 ho di toi: trung vi L${med(backers)}, trung binh ${avgMin(backers).toFixed(0)} phut`);
    console.log(`  NGUOI KHONG QUAY LAI (${others.length}) — trung vi L${med(others)}, trung binh ${avgMin(others).toFixed(0)} phut`);
    const hist = {};
    for (const x of backers) { const m = d1Max.get(x) || 0; const k = m < 5 ? "L1-4" : m < 10 ? "L5-9" : m < 20 ? "L10-19" : m < 50 ? "L20-49" : "L50+"; hist[k] = (hist[k] || 0) + 1; }
    console.log("  ho phan bo o dau:");
    for (const k of ["L1-4", "L5-9", "L10-19", "L20-49", "L50+"]) if (hist[k]) console.log(`    ${k.padEnd(8)}${String(hist[k]).padStart(4)} nguoi  ${String(pct(hist[k], backers.length) + "%").padStart(5)}  ${"#".repeat(pct(hist[k], backers.length))}`);
  }
  console.log("");
}

// ---- D1DROP=1 — quay lai ngay D1 roi BIEN MAT: hom do ho choi o dau ----------------------
// Nhom nay dat gia: ho da vuot qua rao can lon nhat (chiu quay lai), roi van bo. Cai gi xay ra
// trong PHIEN THU HAI moi la thu duoi ho di, va no khac han cau hoi "vi sao nguoi moi bo".
if (process.env.D1DROP) {
  const TZ = (process.env.TZ_OFFSET != null ? Number(process.env.TZ_OFFSET) : 7) * 3600e3;
  const day = (ms) => new Date(ms + TZ).toISOString().slice(0, 10);
  const firstAt = new Map(), daysOf = new Map();
  for (const r of g) {
    if (!firstAt.has(r.dev) || r.at < firstAt.get(r.dev)) firstAt.set(r.dev, r.at);
    if (!daysOf.has(r.dev)) daysOf.set(r.dev, new Set());
    daysOf.get(r.dev).add(day(r.at));
  }
  const plus = (d0, k) => new Date(Date.parse(d0 + "T00:00:00Z") + k * 864e5).toISOString().slice(0, 10);
  const lastDay = day(Math.max(...g.map((r) => r.at)));
  // chi lay nguoi da co ca D1 LAN D2 troi qua, khong thi "khong den D2" co the chi la chua toi luc
  const elig = [...firstAt.keys()].filter((x) => plus(day(firstAt.get(x)), 2) <= lastDay);
  const came1 = elig.filter((x) => daysOf.get(x).has(plus(day(firstAt.get(x)), 1)));
  const quit = came1.filter((x) => !daysOf.get(x).has(plus(day(firstAt.get(x)), 2)));
  const stay = came1.filter((x) => daysOf.get(x).has(plus(day(firstAt.get(x)), 2)));
  const onD1 = (dev) => g.filter((r) => r.dev === dev && day(r.at) === plus(day(firstAt.get(dev)), 1));
  const sum = (list, label) => {
    if (!list.length) { console.log(`  ${label}: khong co ai`); return; }
    const mx = [], mins = [], runs = [], lost = [];
    for (const dv of list) {
      const rs = onD1(dv);
      if (!rs.length) continue;
      mx.push(Math.max(...rs.map((r) => r.lvl)));
      mins.push(rs.reduce((a, r) => a + (r.ms || 0), 0) / 60000);
      runs.push(rs.length);
      lost.push(rs.sort((a, b) => b.at - a.at)[0].result === "lose");
    }
    const med = (a) => { const v = [...a].sort((p, q) => p - q); return v[Math.floor(v.length / 2)]; };
    console.log(`  ${label} (${list.length} nguoi): ngay D1 choi ${med(runs)} van, ${med(mins).toFixed(0)} phut, di toi trung vi L${med(mx)}; van cuoi THUA ${pct(lost.filter(Boolean).length, lost.length)}%`);
    return mx;
  };
  console.log("QUAY LAI D1 ROI BO (khong den D2) — ho lam gi trong phien thu hai:");
  const mxQuit = sum(quit, "BO sau D1") || [];
  sum(stay, "DI TIEP toi D2");
  if (mxQuit.length) {
    const hist = {};
    for (const v of mxQuit) { const k = v < 5 ? "L1-4" : v < 10 ? "L5-9" : v < 20 ? "L10-19" : v < 50 ? "L20-49" : "L50+"; hist[k] = (hist[k] || 0) + 1; }
    console.log("  nguoi bo sau D1 dung o dau (level cao nhat NGAY D1):");
    for (const k of ["L1-4", "L5-9", "L10-19", "L20-49", "L50+"]) if (hist[k]) console.log(`    ${k.padEnd(8)}${String(hist[k]).padStart(4)} nguoi  ${String(pct(hist[k], mxQuit.length) + "%").padStart(5)}  ${"#".repeat(pct(hist[k], mxQuit.length))}`);
  }
  console.log("");
}

const f = (ms) => new Date(ms + 7 * 3600e3).toISOString().replace("T", " ").slice(5, 16);
const at = g.map((r) => r.at).sort((a, b) => a - b);
const devAll = new Set(g.map((r) => r.dev));
console.log(`${HOURS}h: ${f(at[0])} → ${f(at[at.length - 1])} (gio VN) · ${g.length} van · ${devAll.size} nguoi\n`);

// ---- PHỄU: bao nhiêu phần trăm người chơi ĐI ĐƯỢC TỚI level nào -------------------------
// Tính theo level CAO NHẤT mỗi máy chạm tới trong khoảng này. Đây là cận DƯỚI: ai đã qua L40 từ
// hôm trước rồi hôm nay chỉ chơi tiếp từ L41 thì vẫn được tính đúng, nhưng ai không chơi ván nào
// trong khoảng thì không xuất hiện.
{
  const maxLv = new Map();
  for (const r of g) maxLv.set(r.dev, Math.max(maxLv.get(r.dev) || 0, r.lvl));
  const vals = [...maxLv.values()];
  const marks = (process.env.MARKS || "5,10,20,30,50,100,200").split(",").map(Number);
  // Cột "ván" = số ván do NHÓM ĐÓ chơi, tính trên MỌI level họ chơi (kể cả khúc đầu). Người đi
  // sâu chơi nhiều hơn hẳn người mới, nên hai tỉ lệ này lệch nhau rất xa — và chính khoảng lệch
  // đó mới nói lên một nhóm nhỏ đang gánh bao nhiêu phần lượng chơi.
  console.log("PHEU — cham toi moc / phan luot choi ho tao ra:");
  console.log("  moc    nguoi     %nguoi     van      %van");
  for (const t of marks) {
    const who = new Set([...maxLv.entries()].filter(([, v]) => v >= t).map(([k]) => k));
    const games = g.filter((r) => who.has(r.dev)).length;
    console.log(`  L${String(t).padEnd(5)}${String(who.size).padStart(5)}${String(pct(who.size, vals.length) + "%").padStart(10)}` +
      `${String(games).padStart(9)}${String(pct(games, g.length) + "%").padStart(9)}  ${"#".repeat(Math.round(pct(games, g.length) / 3))}`);
  }
  const who30 = new Set([...maxLv.entries()].filter(([, v]) => v > 30).map(([k]) => k));
  const gm30 = g.filter((r) => who30.has(r.dev)).length;
  console.log(`  → TREN L30: ${who30.size}/${vals.length} nguoi = ${pct(who30.size, vals.length)}% nguoi,` +
    ` nhung ${gm30}/${g.length} van = ${pct(gm30, g.length)}% luot choi\n`);
}
console.log("lv   | nguoi | van | wr/van | wr van dau | wr/nguoi | bo di | bo sau khi thang | giay | ban");
for (const n of [...lv.keys()].sort((a, b) => a - b)) {
  if (n < LO || n > HI) continue;
  const o = lv.get(n), nx = lv.get(n + 1);
  const fw = Object.values(o.first).filter(Boolean).length, fn = Object.values(o.first).length;
  const wonNotNext = nx ? [...o.pass].filter((x) => !nx.devs.has(x)).length : null;
  const stale = d[n] ? [...o.sigs].filter((s) => s !== levelFingerprint(d[n])).length : 0;
  console.log(
    `L${String(n).padEnd(4)}| ${String(o.devs.size).padStart(5)} | ${String(o.n).padStart(3)} |` +
    ` ${String(pct(o.w, o.n) + "%").padStart(6)} | ${String(pct(fw, fn) + "%").padStart(10)} |` +
    ` ${String(pct(o.pass.size, o.devs.size) + "%").padStart(8)} |` +
    ` ${String(nx ? 100 - pct(nx.devs.size, o.devs.size) + "%" : "-").padStart(5)} |` +
    ` ${String(wonNotNext == null ? "-" : pct(wonNotNext, o.pass.size) + "%").padStart(16)} |` +
    ` ${String(Math.round(o.ms / o.n / 1000)).padStart(4)} |` +
    ` ${o.sigs.size}${stale ? " (" + stale + " lac ban)" : ""}`
  );
}
