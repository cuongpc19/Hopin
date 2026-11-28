// Kiểu cho patches.js (file JS thuần để scripts/build-crumb.mjs dùng chung được).
export function buildPieces(
  px: ArrayLike<number>,
  w: number,
  h: number,
  B: number,
): { pieces: { color: number; pix: number[] }[]; pid: Int32Array };
