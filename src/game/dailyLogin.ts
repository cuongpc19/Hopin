// QUÀ ĐĂNG NHẬP HẰNG NGÀY (user 2026-11-24: "làm daily login, tặng user 1 booster và coin ở ngày đầu,
// ngày 2 quay lại tặng gấp đôi"). Luật (học bản "DAILY BONUS" của Loop Sort/MarbleSort — game Newgame
// không có tính năng này):
//   • Mỗi NGÀY LỊCH (giờ máy, YYYY-MM-DD) nhận được một lần.
//   • Quay lại đúng ngày hôm sau → lên ngày kế; lỡ một ngày → về lại Ngày 1.
//   • Hết 7 ngày thì vòng lại Ngày 1.
//   • Ngày 1 = 1 booster + 100 xu; Ngày 2 = GẤP ĐÔI (2 booster + 200 xu); các ngày sau tăng dần,
//     Ngày 7 là rương lớn. Số liệu ở LOGIN_DAYS — chỉnh ở đây.
// Chỉ mở từ khi người chơi có booster đầu tiên (Add mở ở L6), để booster tặng dùng được ngay.
// Không đụng Phaser: GameScene đọc trạng thái, vẽ pop-up và trao quà.
import { platform } from "../platform";

const KEY = "pf_login"; // {streak, last} — "Chơi lại từ đầu" xoá khoá này (wipeProgress)
export const LOGIN_FROM_LEVEL = 6;
export const LOGIN_DAYS: { coins: number; boosters: number }[] = [
  { coins: 100, boosters: 1 },
  { coins: 200, boosters: 2 }, // gấp đôi ngày 1
  { coins: 250, boosters: 2 },
  { coins: 300, boosters: 3 },
  { coins: 400, boosters: 3 },
  { coins: 500, boosters: 4 },
  { coins: 800, boosters: 5 },
];

export function dayKey(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function read(): { streak: number; last: string } {
  try {
    const v = JSON.parse(platform.storage.getItem(KEY) ?? "null");
    if (v && typeof v.streak === "number" && typeof v.last === "string") return v;
  } catch { /* hỏng/thiếu → như người mới */ }
  return { streak: 0, last: "" };
}

/** `day` = ngày (1..7) đang mời nhận, hoặc ngày vừa nhận nếu hôm nay đã nhận. `done` = số ô đã tick. */
export function loginState(now = new Date()): { day: number; claimable: boolean; done: number } {
  const { streak, last } = read();
  const N = LOGIN_DAYS.length;
  const today = dayKey(now);
  if (last === today) { const d = ((Math.max(1, streak) - 1) % N) + 1; return { day: d, claimable: false, done: d }; }
  const yest = dayKey(new Date(now.getTime() - 864e5));
  const next = last === yest ? (streak % N) + 1 : 1;
  return { day: next, claimable: true, done: next - 1 };
}

/** Ghi đã nhận hôm nay; trả quà của ngày đó. */
export function claimLogin(now = new Date()): { day: number; coins: number; boosters: number } {
  const st = loginState(now);
  try { platform.storage.setItem(KEY, JSON.stringify({ streak: st.day, last: dayKey(now) })); } catch { /* storage unavailable */ }
  return { day: st.day, ...LOGIN_DAYS[st.day - 1] };
}
