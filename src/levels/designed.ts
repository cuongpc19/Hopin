import type { Level } from "../game/level";
import data from "./designed.json";

// Levels are stored as DATA in designed.json (keyed by level number) so the level
// editor — run via `npm run dev` and opened at http://localhost:5173/editor — can
// write straight into the game (see the /api/save-level middleware in vite.config.ts).
// You can also hand-edit designed.json directly.
//
// HAMSTER FEAST (2026-11-24, user: "dọn đi rồi build lại"): cả 100 level là level hamster (crumb.json) —
// bộ level XE này (2.4 MB) chỉ còn dùng ở bản DEV (trang /editor-xe, ?level=>100). Bản build bỏ hẳn:
// `import.meta.env.DEV` = false lúc build nên Rollup tỉa luôn file JSON khỏi bundle. Với L1-100 khung
// level xe trùng giá trị mặc định (slam bật, đường vuông, không khay, không đặt bays) nên level hamster
// chạy y hệt khi rơi về khung tự sinh của getLevel().
export const DESIGNED_LEVELS: Record<number, Level> = (import.meta.env.DEV ? data : {}) as unknown as Record<number, Level>;
