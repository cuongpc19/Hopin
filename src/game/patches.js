// CHIA TRANH THÀNH MIẾNG — dùng CHUNG cho game (src/game/crumb.ts) và bộ dựng level
// (scripts/build-crumb.mjs). Một chỗ duy nhất: bộ dựng đếm ghế (tổng số trên khối mỗi màu) theo
// đúng phép chia này; hai bản lệch nhau là level không thắng được.
//
// LUẬT (user 2026-11-22): "mỗi lần thu thập, nó thu thập 1 miếng bằng 1 ô vuông; nó có thể là 1
// mảng nhỏ của ô vuông này với 1 mảng nhỏ của ô vuông bên cạnh để thành 1 ô vuông."
//
//  • Mỗi miếng = ĐÚNG `B×B` điểm ảnh (= 1 ô của lưới cũ), CÙNG MÀU, liền nhau.
//  • Đi các ô B×B theo hàng; ô nào còn điểm chưa chia thì lấy phần liền nhau đầu tiên làm hạt,
//    thiếu thì LẤN SANG ô bên cạnh — điểm cùng màu, kề miếng, GẦN TÂM Ô NHẤT trước (miếng gọn) —
//    cho tới đủ B×B. Ô cả một màu → miếng chính là ô vuông đó.
//  • Đuôi: vùng màu không chia hết cho B×B để lại miếng thiếu; miếng nào < ½ ô thì nhập vào miếng
//    cùng màu kề bên nhỏ nhất (miếng đó to hơn 1 ô một chút), còn không có thì để nguyên.

/**
 * @param {ArrayLike<number>} px màu từng điểm ảnh, -1 = trống
 * @param {number} w
 * @param {number} h
 * @param {number} B cạnh ô (4)
 * @returns {{ pieces: { color: number, pix: number[] }[], pid: Int32Array }}
 */
export function buildPieces(px, w, h, B) {
  const FULL = B * B;
  const pid = new Int32Array(w * h).fill(-1);
  /** @type {({ color: number, pix: number[] } | null)[]} */
  const list = [];
  const nb = (p) => {
    const x = p % w, y = (p / w) | 0, out = [];
    if (x > 0) out.push(p - 1);
    if (x < w - 1) out.push(p + 1);
    if (y > 0) out.push(p - w);
    if (y < h - 1) out.push(p + w);
    return out;
  };
  for (let by = 0; by < h; by += B) for (let bx = 0; bx < w; bx += B) {
    const cx = bx + B / 2 - 0.5, cy = by + B / 2 - 0.5;
    for (let y = by; y < Math.min(by + B, h); y++) for (let x = bx; x < Math.min(bx + B, w); x++) {
      const i = y * w + x;
      if (px[i] < 0 || pid[i] >= 0) continue;
      const c = px[i], id = list.length, pix = [];
      // Hạt: phần liền nhau (cùng màu, chưa chia) TRONG ô này.
      const st = [i];
      pid[i] = id;
      while (st.length) {
        const p = st.pop();
        pix.push(p);
        for (const q of nb(p)) {
          const qx = q % w, qy = (q / w) | 0;
          if (qx < bx || qy < by || qx >= bx + B || qy >= by + B) continue;
          if (pid[q] < 0 && px[q] === c) { pid[q] = id; st.push(q); }
        }
      }
      // Thiếu thì lấn sang ô bên cạnh: điểm kề miếng, cùng màu, chưa chia, gần tâm ô nhất.
      while (pix.length < FULL) {
        let best = -1, bd = Infinity;
        for (const p of pix) for (const q of nb(p)) {
          if (pid[q] >= 0 || px[q] !== c) continue;
          const qx = q % w, qy = (q / w) | 0;
          const d = (qx - cx) * (qx - cx) + (qy - cy) * (qy - cy);
          if (d < bd || (d === bd && q < best)) { bd = d; best = q; }
        }
        if (best < 0) break;
        pid[best] = id;
        pix.push(best);
      }
      list.push({ color: c, pix });
    }
  }
  // Đuôi: miếng < ½ ô nhập vào miếng cùng màu kề bên nhỏ nhất.
  for (let id = 0; id < list.length; id++) {
    const P = list[id];
    if (!P || P.pix.length * 2 >= FULL) continue;
    let to = -1, ts = Infinity;
    for (const p of P.pix) for (const q of nb(p)) {
      const o = pid[q];
      if (o < 0 || o === id) continue;
      const Q = list[o];
      if (!Q || Q.color !== P.color) continue;
      if (Q.pix.length < ts || (Q.pix.length === ts && o < to)) { ts = Q.pix.length; to = o; }
    }
    if (to < 0) continue;
    for (const p of P.pix) { pid[p] = to; list[to].pix.push(p); }
    list[id] = null;
  }
  // Đánh số lại liền mạch.
  const pieces = [];
  const remap = new Int32Array(list.length).fill(-1);
  list.forEach((P, k) => { if (P) { remap[k] = pieces.length; pieces.push(P); } });
  for (let i = 0; i < pid.length; i++) if (pid[i] >= 0) pid[i] = remap[pid[i]];
  return { pieces, pid };
}
