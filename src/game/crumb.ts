// HAMSTER mode — bàn MẨU BÁNH (user 2026-11-22).
//
// Board là ảnh pixel liền mạch (~100×100 điểm ảnh) chứ không còn lưới ô keycap. Hamster nhặt
// từng MẨU: phần cùng màu, liền nhau, nằm trong một ô BLOCK×BLOCK điểm ảnh (mẩu vụn < 4 điểm
// nhập vào mẩu cùng màu kề bên). Số trên mỗi khối = số MẨU nó phải nhặt.
//
// LUẬT VỚI TỚI (user chọn "từ 4 cạnh vào"): một mẩu nhặt được khi có ít nhất một điểm ảnh của nó
// nằm ở mép ảnh hoặc kề (4 hướng) một điểm trống THÔNG RA NGOÀI. Lỗ trống kín bên trong tranh
// không tính cho tới khi có đường thông tới nó.
//
// Phép chia miếng nằm ở src/game/patches.js, dùng CHUNG với scripts/build-crumb.mjs — bộ dựng
// đếm ghế (tổng số trên khối mỗi màu) theo đúng phép chia đó.
import crumbData from "../levels/crumb.json";
import type { Chest } from "./level";
import { buildPieces } from "./patches.js";

export interface CrumbLevel {
  w: number;
  h: number;
  block: number;
  px: Int16Array; // màu từng điểm ảnh, -1 = trống
  chests: Chest[];
  lanes: number;
  bays: number;
}

interface RawCrumb { w: number; h: number; block: number; px: string; chests: Chest[]; lanes?: number; bays?: number; tier?: "normal" | "hard" | "superhard" }
const RAW = crumbData as Record<string, RawCrumb>;

export const CRUMB_LEVEL_COUNT = Object.keys(RAW).length;

/** Nhãn khó GHI TRONG DỮ LIỆU level hamster — đặt tay khi luật theo số level không đúng ý. Đổi L4↔L5
 *  (2026-11-24) user vẫn muốn L5 mang nhãn HARD, L4 không ("vẫn để nhãn level 5 là hard"): L4 normal, L5 hard.
 *  Không ghi → null, dùng luật cũ. */
export function crumbTier(n: number): "normal" | "hard" | "superhard" | null {
  return RAW[String(n)]?.tier ?? null;
}

export function crumbLevel(n: number): CrumbLevel | null {
  const r = RAW[String(n)];
  if (!r) return null;
  const px = new Int16Array(r.w * r.h);
  for (let i = 0; i < px.length; i++) {
    const ch = r.px.charCodeAt(i);
    px[i] = ch === 46 /* . */ ? -1 : ch - 97;
  }
  return { w: r.w, h: r.h, block: r.block, px, chests: r.chests.map((c) => ({ ...c })), lanes: r.lanes ?? 4, bays: r.bays ?? 5 };
}

export interface Patch {
  color: number;
  pix: number[];
  cx: number; // tâm (toạ độ điểm ảnh)
  cy: number;
}

export function buildPatches(px: Int16Array, w: number, h: number, B: number): { patches: Patch[]; pid: Int32Array } {
  // Phép chia ở src/game/patches.js — DÙNG CHUNG với scripts/build-crumb.mjs (mỗi miếng = đúng
  // một ô B×B, có thể ghép phần lẻ của ô bên cạnh). Ở đây chỉ thêm tâm miếng.
  const { pieces, pid } = buildPieces(px, w, h, B);
  const patches: Patch[] = pieces.map((P) => {
    let sx = 0, sy = 0;
    for (const p of P.pix) { sx += p % w; sy += (p / w) | 0; }
    return { color: P.color, pix: P.pix, cx: sx / P.pix.length + 0.5, cy: sy / P.pix.length + 0.5 };
  });
  return { patches, pid };
}

/** Trạng thái sống của bàn: mẩu nào còn, điểm trống nào đã thông ra ngoài. */
export class CrumbBoard {
  readonly w: number;
  readonly h: number;
  readonly px: Int16Array; // màu hiện tại, -1 = trống
  readonly patches: Patch[];
  readonly pid: Int32Array;
  readonly alive: Uint8Array; // 1 = mẩu còn trên bàn
  readonly reserved: Uint8Array; // 1 = đã có hamster nhận, đang chạy tới
  private open: Uint8Array; // điểm trống thông ra ngoài
  aliveCount: number;

  constructor(L: CrumbLevel) {
    this.w = L.w;
    this.h = L.h;
    this.px = Int16Array.from(L.px);
    const { patches, pid } = buildPatches(this.px, L.w, L.h, L.block);
    this.patches = patches;
    this.pid = pid;
    this.alive = new Uint8Array(patches.length).fill(1);
    this.reserved = new Uint8Array(patches.length);
    this.aliveCount = patches.length;
    this.open = new Uint8Array(L.w * L.h);
    const border: number[] = [];
    for (let x = 0; x < L.w; x++) border.push(x, (L.h - 1) * L.w + x);
    for (let y = 0; y < L.h; y++) border.push(y * L.w, y * L.w + L.w - 1);
    this.flood(border);
  }

  private flood(seeds: number[]) {
    const { w, h, px, open } = this;
    const st = seeds.slice();
    while (st.length) {
      const p = st.pop()!;
      if (open[p] || px[p] >= 0) continue;
      open[p] = 1;
      const x = p % w, y = (p / w) | 0;
      if (x > 0) st.push(p - 1);
      if (x < w - 1) st.push(p + 1);
      if (y > 0) st.push(p - w);
      if (y < h - 1) st.push(p + w);
    }
  }

  /** Mẩu k còn trên bàn, chưa ai nhận, và với tới được. */
  canTake(k: number): boolean {
    if (!this.alive[k] || this.reserved[k]) return false;
    const { w, h, open } = this;
    for (const p of this.patches[k].pix) {
      const x = p % w, y = (p / w) | 0;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) return true;
      if (open[p - 1] || open[p + 1] || open[p - w] || open[p + w]) return true;
    }
    return false;
  }

  /** Các mẩu màu `color` đang nhặt được. */
  takeable(color: number): number[] {
    const out: number[] = [];
    for (let k = 0; k < this.patches.length; k++) if (this.patches[k].color === color && this.canTake(k)) out.push(k);
    return out;
  }

  hasTakeable(color: number): boolean {
    for (let k = 0; k < this.patches.length; k++) if (this.patches[k].color === color && this.canTake(k)) return true;
    return false;
  }

  reserve(k: number) { this.reserved[k] = 1; }

  /** Hamster nhấc mẩu khỏi bàn: điểm ảnh thành trống và thông ra ngoài. */
  take(k: number) {
    if (!this.alive[k]) return;
    this.alive[k] = 0;
    this.reserved[k] = 0;
    this.aliveCount--;
    const pix = this.patches[k].pix;
    for (const p of pix) this.px[p] = -1;
    this.flood(pix);
    this.version++;
  }

  // ---- ĐƯỜNG ĐI trong tranh -----------------------------------------------------------------
  // Hamster chỉ được đi trên phần ĐÃ TRỐNG thông ra ngoài, không giẫm lên tranh. Một lượt BFS
  // từ mép ảnh qua các điểm trống cho mọi điểm: khoảng cách tới mép + điểm kề đi về phía mép.
  // Tính lại lười, mỗi lần bàn đổi (take) nhiều nhất một lần.
  version = 0;
  private fieldVer = -1;
  private dist!: Int32Array;
  private parent!: Int32Array;

  private ensureField() {
    if (this.fieldVer === this.version) return;
    const { w, h, open } = this;
    const N = w * h;
    if (!this.dist) { this.dist = new Int32Array(N); this.parent = new Int32Array(N); }
    const dist = this.dist, parent = this.parent;
    dist.fill(-1);
    const q = new Int32Array(N);
    let head = 0, tail = 0;
    for (let i = 0; i < N; i++) {
      if (!open[i]) continue;
      const x = i % w, y = (i / w) | 0;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) { dist[i] = 0; parent[i] = -1; q[tail++] = i; }
    }
    while (head < tail) {
      const p = q[head++], x = p % w, y = (p / w) | 0, d = dist[p] + 1;
      const nb = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1];
      for (const n of nb) if (n >= 0 && open[n] && dist[n] < 0) { dist[n] = d; parent[n] = p; q[tail++] = n; }
    }
    this.fieldVer = this.version;
  }

  /**
   * Đường tới mẩu k: điểm chạm (điểm ảnh của mẩu) + chuỗi điểm trống dẫn ra mép, xếp TỪ MÉP VÀO.
   * `cost` = số bước trong tranh. null nếu chưa với tới.
   */
  route(k: number): { cost: number; pts: number[]; contact: number } | null {
    this.ensureField();
    const { w, h, open, dist } = this;
    let best = Infinity, contact = -1, start = -1;
    for (const p of this.patches[k].pix) {
      const x = p % w, y = (p / w) | 0;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
        // Ưu tiên cạnh dưới (gần nhà) khi hoà.
        const c = y === h - 1 ? -0.5 : 0;
        if (c < best) { best = c; contact = p; start = -1; }
        continue;
      }
      for (const n of [p - 1, p + 1, p - w, p + w]) {
        if (!open[n]) continue;
        const c = dist[n] + 1;
        if (c < best) { best = c; contact = p; start = n; }
      }
    }
    if (contact < 0) return null;
    const pts: number[] = [];
    for (let n = start; n >= 0; n = this.parent[n]) pts.push(n);
    pts.reverse(); // mép → mẩu
    return { cost: Math.max(0, best), pts, contact };
  }

  /** Điểm ảnh p có đi qua được không (trống thông ra ngoài, hoặc thuộc mẩu k). */
  passable(p: number, k: number): boolean {
    return this.open[p] === 1 || this.pid[p] === k;
  }
}
