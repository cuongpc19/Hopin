// Tính RETENTION (D1/D3/D7) từ ván chơi thật trên Firebase RTDB.
//
//   FB_SECRET=<khoá> node scripts/retention.mjs           # lọc máy test, giờ VN
//   FB_SECRET=<khoá> node scripts/retention.mjs --all      # đếm cả máy nhà/localhost
//   FB_SECRET=<khoá> TZ_OFFSET=0 node scripts/retention.mjs # bucket theo UTC thay vì +7
//
// ⚠ ĐỌC ĐƯỢC GÌ TỪ ĐÂY: mỗi ván (POST khi THẮNG/THUA) mang `dev` (mã máy, sinh 1 lần/trình
// duyệt, xem playlog.deviceId) + `at` (Date.now() ms). Retention ở đây = "hôm sau QUAY LẠI
// và chơi xong ≥1 ván", THẤP hơn D1 chuẩn (mở-app) của GA4 vì ai mở rồi thoát giữa ván không
// tạo dòng nào. Đây là proxy, không phải con số chính thức. Xem chú thích telemetry.ts.
//
// Khoá bí mật: Firebase console → ⚙ Project settings → Service accounts → Database secrets.
// KHÔNG commit khoá.
const DB = "https://hop-n-7d1af-default-rtdb.asia-southeast1.firebasedatabase.app";
const SECRET = process.env.FB_SECRET;
const ALL = process.argv.includes("--all");
const TZ_OFFSET = Number(process.env.TZ_OFFSET ?? 7); // giờ; VN = +7 (khớp asia-southeast1)

if (!SECRET) {
  console.error("Thieu FB_SECRET. Xem chu thich dau file.");
  process.exit(1);
}

const res = await fetch(`${DB}/runs.json?auth=${encodeURIComponent(SECRET)}`);
if (!res.ok) {
  console.error(`Doc that bai: HTTP ${res.status} ${res.statusText}`);
  process.exit(1);
}
const raw = await res.json();
if (!raw) {
  console.log("Chua co van nao.");
  process.exit(0);
}
const rows = Object.values(raw);
console.log(`Tai ve ${rows.length} van.`);

// ---- lọc máy test ----------------------------------------------------------
// Mặc định bỏ localhost + IP nội bộ (máy dev), giữ lại người chơi thật. --all để đếm hết.
const isLocal = (from) =>
  !from ||
  from === "?" ||
  from === "localhost" ||
  from === "127.0.0.1" ||
  from.startsWith("192.168.") ||
  from.startsWith("10.") ||
  from.endsWith(".local");
const kept = ALL ? rows : rows.filter((r) => !isLocal(r.from));
console.log(`Dung ${kept.length} van sau khi loc (bo ${rows.length - kept.length} van test; --all de giu).`);

// ---- gom theo thiết bị → tập các NGÀY thiết bị đó có chơi ------------------
const DAY_MS = 86400000;
const dayKey = (at) => Math.floor((at + TZ_OFFSET * 3600000) / DAY_MS); // số ngày kể từ epoch, theo TZ
const days = new Map(); // dev -> Set<dayKey>
for (const r of kept) {
  if (typeof r.at !== "number" || !r.dev) continue;
  if (!days.has(r.dev)) days.set(r.dev, new Set());
  days.get(r.dev).add(dayKey(r.at));
}
if (days.size === 0) {
  console.log("Khong co van hop le (thieu dev/at).");
  process.exit(0);
}

// Ngày mới nhất CÓ dữ liệu — cohort nào mà "ngày kế" vượt quá mốc này thì chưa đủ dữ liệu để
// kết luận (hôm sau chưa tới / chưa ai chơi), nên loại khỏi phép tính, không tính là "rơi".
let lastDay = -Infinity;
for (const set of days.values()) for (const d of set) if (d > lastDay) lastDay = d;
const dayLabel = (k) => new Date(k * DAY_MS - TZ_OFFSET * 3600000).toISOString().slice(0, 10);

// ---- cohort theo NGÀY ĐẦU của thiết bị, rồi đo DN --------------------------
const cohort = new Map(); // firstDay -> dev[]
for (const [dev, set] of days) {
  const first = Math.min(...set);
  if (!cohort.has(first)) cohort.set(first, []);
  cohort.get(first).push(dev);
}

const N_LIST = [1, 3, 7];
const overall = Object.fromEntries(N_LIST.map((n) => [n, { cohort: 0, ret: 0 }]));

const cohortDays = [...cohort.keys()].sort((a, b) => a - b);
console.log("\nngay dau  | user moi | D1            | D3            | D7");
for (const d of cohortDays) {
  const devs = cohort.get(d);
  const cells = N_LIST.map((n) => {
    // Chỉ tính DN khi ngày (d+n) đã có cơ hội xuất hiện trong dữ liệu.
    if (d + n > lastDay) return "  -   (chua du)";
    const ret = devs.filter((dev) => days.get(dev).has(d + n)).length;
    overall[n].cohort += devs.length;
    overall[n].ret += ret;
    const pct = Math.round((100 * ret) / devs.length);
    return `${String(pct).padStart(3)}% (${ret}/${devs.length})`.padEnd(13);
  });
  console.log(`${dayLabel(d)}| ${String(devs.length).padStart(8)} | ${cells.join(" | ")}`);
}

console.log("\n=== TONG (co trong so theo cohort du du lieu) ===");
for (const n of N_LIST) {
  const o = overall[n];
  if (o.cohort === 0) {
    console.log(`D${n}: chua du du lieu (can it nhat 1 cohort da qua ${n} ngay).`);
  } else {
    console.log(`D${n}: ${Math.round((100 * o.ret) / o.cohort)}%  (${o.ret}/${o.cohort} thiet bi quay lai)`);
  }
}
console.log(
  `\nTong thiet bi (sau loc): ${days.size}. Luu y: 'user' = trinh duyet/thiet bi (dev id),` +
    ` va chi dem VAN DA XONG — xem dau file.`,
);
