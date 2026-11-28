// ĐOÀN HAMSTER — luật đi (user 2026-11-22):
//  • "Hamster chạy ra từ Ô xếp ở trên để đi nhặt đồ chứ không phải từ nhà."
//  • "Không cần đi men theo các đường góc mà tự tìm đường thẳng ngắn nhất, vẫn theo hàng lối."
//  • "Đoạn chạy về nhà học animation của video: chạy xếp hàng rồi vào nhà với tốc độ nhanh hơn."
//  • "Các hamster không di chuyển đè lên tranh nhé, trừ khi có khe nhỏ."
//  • (thay ý thứ hai ở trên) "game Ant… di chuyển lúc lấy bánh theo viền, còn lúc về thì như mình."
//
// LUẬT:
//  1. Mỗi con XUẤT PHÁT từ khối của nó ở ô chờ, đi thẳng lên mép dưới khay rồi MEN THEO VIỀN TRONG
//     của khay theo chiều ngắn hơn, tới điểm trên viền gần mẩu nhất thì rẽ vào, đi thẳng qua sàn
//     đã trống tới chỗ đứng (học game Ant "Colony Flow"; xem trySend).
//  2. KHÔNG ĐÈ LÊN TRANH: tính cả KHUNG THÂN (rộng ~20px, cao ~27px tính từ chân), không chỉ
//     điểm đặt chân. Một chỗ chỉ đi được khi cả khung thân nằm trên chỗ trống (NavGrid). Con nào
//     cũng nhặt mẩu bằng cách ĐỨNG SÁT CẠNH mẩu (đứng dưới: đỉnh đầu chạm mẩu; đứng trên: chân
//     chạm mẩu; đứng bên: vai chạm mẩu).
//  3. "Trừ khi có khe nhỏ": mẩu nằm trong khe hẹp hơn thân hamster (không có chỗ đứng nào) thì
//     mới cho lách vào theo đường điểm trống cũ — chấp nhận đè lên tranh một chút. Luật chơi
//     (mẩu nào nhặt được) KHÔNG đổi; đây chỉ là chuyện vẽ đường đi.
//  4. Các con của cùng một khối ra cách nhau đều và nhắm những mẩu sát nhau → đi thành hàng.
//  5. Về: đi THẲNG xuống một đoạn → LƯỢN CONG nhập LÀN VỀ (đường ngang dưới đáy tranh, như đàn ong
//     trong video) → chạy theo làn, CÙNG TỐC ĐỘ lượt đi → chui thẳng vào cửa nhà. KHÔNG con nào chờ con nào
//     ở lượt về (đàn ong trong video cũng bay chồng lên nhau).
//  6. Tới mẩu thì GẶM vài nhát (vụn bánh văng ra) rồi mới nhấc mẩu lên đầu.
import Phaser from "phaser";
import type { CrumbBoard } from "./crumb";

export interface FleetGeom {
  bx: number; // góc trên-trái tranh (màn hình)
  by: number;
  ps: number; // px màn hình / điểm ảnh
  laneY: number; // làn về: đường ngang dưới đáy tranh
  laneX0: number; // đầu trái của làn
  door: { x: number; y: number }; // cửa nhà (cuối phải của làn)
  /** Mặt khay. Có thì KHUNG THÂN hamster không bao giờ được thò ra ngoài nó (trái/phải/trên). */
  tray?: { x: number; y: number; w: number; h: number };
}

export interface FleetOpts {
  speed?: number;
  laneSpeed?: number;
  height?: number; // chiều cao KHUNG sprite (nhân vật ≈ 79% khung)
  pickMs?: number; // đứng giữ mẩu sau khi nhấc
  gnawMs?: number; // gặm trước khi nhấc
  depth?: number;
  house?: Phaser.GameObjects.Image; // để nhà "nảy" khi có con nhảy vào
}

type Pt = { x: number; y: number };
/**
 * Trường BFS. Lượt VỀ: b = từ dưới lên trong lòng tranh · s = thêm hai dải bên (trong khay).
 * Lượt ĐI: r = gốc là CẢ DẢI SÀN TRỐNG quanh tranh (giữa tranh và viền khay) — ô gốc của chỗ đứng
 * chính là chỗ hamster rời viền rẽ vào (xem trySend).
 */
type Field = "b" | "s" | "r";

interface Ham<O> {
  c: Phaser.GameObjects.Container;
  body: Phaser.GameObjects.Sprite;
  crumb: Phaser.GameObjects.Image;
  owner: O;
  k: number;
  color: number;
  pts: Pt[];
  i: number;
  phase: "out" | "pick" | "back" | "lane" | "in";
  inner: Pt[]; // lượt đi: đoạn trong tranh, từ điểm NGOÀI tranh (gốc) → chỗ đứng. Đường lui dự phòng cho lượt về.
  mergeIdx: number; // lượt về: pts[mergeIdx] = đầu cung lượn (chỗ chờ nhập làn)
  joinIdx: number; // lượt về: pts[joinIdx] = cuối cung lượn, đã nằm trên làn
  seq: number; // thứ tự nhận mẩu — chỉ chờ những mẩu được nhận TRƯỚC mình
  picked: boolean; // đã gặm xong + nhấc mẩu
  bites: number;
  bs: number; // scale gốc của thân
  wait: number;
  animT: number;
  dir: "down" | "up" | "side";
}

/**
 * Lưới tìm đường cho CHÂN hamster, phủ tranh + một viền M điểm ảnh quanh nó. Ô (ex,ey) đi được
 * khi khung thân [ex−hw, ex+hw] × [ey−hh, ey] không chứa điểm ảnh tranh nào còn lại. BFS từ phần
 * sàn trống bên ngoài tranh cho khoảng cách + ô cha + ô gốc (xem Field). Tính lại lười theo
 * board.version (và theo số lần nhận mẩu, với lưới kế hoạch của lượt đi).
 */
class NavGrid {
  readonly M: number;
  readonly EW: number;
  readonly EH: number;
  private ver = -1;
  private S: Int32Array; // tổng tiền tố của "điểm ảnh đặc"
  free: Uint8Array;
  D: Int32Array;
  par: Int32Array;
  root: Int32Array;
  // BFS "TỪ DƯỚI LÊN": chỉ xuất phát từ hàng đáy, chỉ đi trong dải cột của tranh (±2) và không
  // lên dải trên — hamster đi thẳng lên qua phần đã trống thay vì vòng ra mép khay
  // (user 2026-11-22: "sao mấy con hamster vẫn đi ở mép viền thế").
  Db: Int32Array;
  parB: Int32Array;
  rootB: Int32Array;
  // BFS "TRONG KHAY": mọi chỗ trống trong mặt khay (hai dải bên + dải trên); `free` đã chặn phần
  // khung thân thò ra ngoài khay.
  Ds: Int32Array;
  parS: Int32Array;
  rootS: Int32Array;

  /**
   * `lim`: giới hạn mặt khay tính theo ĐIỂM ẢNH TRANH (cột/hàng, có thể âm) — khung thân phải nằm
   * trong [x0, x1] và không cao hơn hàng y0. Chỉ xét điểm đặt chân là KHÔNG đủ: con đứng trên mép
   * trên của tranh thì chân trong khay mà thân thò qua vành gỗ (user 2026-11-22: "vẫn thấy Hamster
   * khi chạy tìm bánh, vẫn chạy ra khỏi viền").
   */
  private pver = -1;

  /**
   * `plan`: có thì đây là lưới KẾ HOẠCH — mẩu đã có hamster nhận (reserved) coi như ĐÃ TRỐNG, và
   * lưới tính lại mỗi khi con số plan() đổi (mỗi lần có mẩu mới được nhận).
   */
  constructor(private board: CrumbBoard, readonly hw: number, readonly hh: number, private lim?: { x0: number; x1: number; y0: number }, private plan?: () => number) {
    this.M = hh + 2;
    this.EW = board.w + 2 * this.M;
    this.EH = board.h + 2 * this.M;
    const N = this.EW * this.EH;
    this.S = new Int32Array((this.EW + 1) * (this.EH + 1));
    this.free = new Uint8Array(N);
    this.D = new Int32Array(N);
    this.par = new Int32Array(N);
    this.root = new Int32Array(N);
    this.Db = new Int32Array(N);
    this.parB = new Int32Array(N);
    this.rootB = new Int32Array(N);
    this.Ds = new Int32Array(N);
    this.parS = new Int32Array(N);
    this.rootS = new Int32Array(N);
  }

  private solidSum(x0: number, y0: number, x1: number, y1: number): number {
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(this.EW - 1, x1); y1 = Math.min(this.EH - 1, y1);
    if (x0 > x1 || y0 > y1) return 0;
    const W1 = this.EW + 1, S = this.S;
    return S[(y1 + 1) * W1 + x1 + 1] - S[y0 * W1 + x1 + 1] - S[(y1 + 1) * W1 + x0] + S[y0 * W1 + x0];
  }

  ensure() {
    const B = this.board;
    const pv = this.plan ? this.plan() : 0;
    if (this.ver === B.version && this.pver === pv) return;
    this.ver = B.version;
    this.pver = pv;
    const planned = !!this.plan;
    const { EW, EH, M, hw, hh } = this;
    const W1 = EW + 1, S = this.S;
    for (let y = 0; y < EH; y++) {
      let row = 0;
      for (let x = 0; x < EW; x++) {
        const bx = x - M, by = y - M;
        if (bx >= 0 && by >= 0 && bx < B.w && by < B.h) {
          const i = by * B.w + bx;
          if (B.px[i] >= 0 && !(planned && B.reserved[B.pid[i]])) row++;
        }
        S[(y + 1) * W1 + x + 1] = S[y * W1 + x + 1] + row;
      }
    }
    const L = this.lim;
    for (let y = 0; y < EH; y++) for (let x = 0; x < EW; x++) {
      const inTray = !L || (x - hw - M >= L.x0 && x + hw - M <= L.x1 && y - hh - M >= L.y0);
      this.free[y * EW + x] = inTray && this.solidSum(x - hw, y - hh, x + hw, y) === 0 ? 1 : 0;
    }
    if (planned) {
      // Lưới LƯỢT ĐI: chỉ cần trường "r" — gốc = mọi ô trống NGOÀI khung tranh (dải sàn giữa tranh
      // và viền khay, nơi hamster men theo).
      this.bfs(this.D, this.par, this.root, (x, y) => x < M || y < M || x >= M + B.w || y >= M + B.h, () => true);
    } else {
      // Lưới LƯỢT VỀ (đội bánh): b = thẳng xuống trong lòng tranh; s = mọi chỗ trống trong khay, kể
      // cả dải PHÍA TRÊN tranh (giới hạn khay đã nằm trong `free`) — con nhặt mẩu ở mép trên phải đi
      // dọc dải trên ra một bên rồi mới xuống được.
      const x0 = M - 2, x1 = M + B.w + 1, yTop = M - 2;
      this.bfs(this.Db, this.parB, this.rootB, (x, y) => y === EH - 1 && x >= x0 && x <= x1, (x, y) => x >= x0 && x <= x1 && y >= yTop);
      this.bfs(this.Ds, this.parS, this.rootS, (x, y) => y === EH - 1 || x === 0 || x === EW - 1, () => true);
    }
  }

  field(f: Field): { D: Int32Array; par: Int32Array; root: Int32Array } {
    return f === "b" ? { D: this.Db, par: this.parB, root: this.rootB } : f === "s" ? { D: this.Ds, par: this.parS, root: this.rootS } : { D: this.D, par: this.par, root: this.root };
  }

  private bfs(D: Int32Array, par: Int32Array, root: Int32Array, src: (x: number, y: number) => boolean, dom: (x: number, y: number) => boolean) {
    const { EW, EH, free } = this;
    D.fill(-1);
    const q = new Int32Array(EW * EH);
    let head = 0, tail = 0;
    for (let y = 0; y < EH; y++) for (let x = 0; x < EW; x++) {
      const i = y * EW + x;
      if (!free[i] || !src(x, y)) continue;
      D[i] = 0; par[i] = -1; root[i] = i; q[tail++] = i;
    }
    while (head < tail) {
      const p = q[head++], x = p % EW, y = (p / EW) | 0, d = D[p] + 1;
      for (let e = 0; e < 4; e++) { // không cấp mảng mỗi ô: lưới kế hoạch tính lại mỗi lần gửi một con
        const n = e === 0 ? (x > 0 ? p - 1 : -1) : e === 1 ? (x < EW - 1 ? p + 1 : -1) : e === 2 ? (y > 0 ? p - EW : -1) : y < EH - 1 ? p + EW : -1;
        if (n < 0 || !free[n] || D[n] >= 0 || !dom(n % EW, (n / EW) | 0)) continue;
        D[n] = d; par[n] = p; root[n] = root[p]; q[tail++] = n;
      }
    }
  }

  /**
   * Ô đứng tốt nhất để nhặt mẩu k (sát cạnh mẩu, khung thân không đè tranh). `crumb`: khung MẨU BÁNH
   * trên đầu (nửa rộng + hàng trên/dưới, tính theo điểm ảnh, đo từ chân) — chỗ đứng mà bánh vừa nhấc
   * lên đã chạm điểm ảnh khác của tranh (bàn THẬT, trừ chính mẩu k) bị cộng phạt, nên hamster đứng
   * thẳng giữa miếng thay vì lệch sang mép.
   */
  stand(k: number, f: Field = "r", crumb?: { cw: number; r0: number; r1: number }): number {
    this.ensure();
    const { EW, EH, M, hw, hh } = this;
    const D = this.field(f).D;
    const B = this.board, W = B.w;
    let best = -1, bd = Infinity;
    const crumbHits = (x: number, y: number): number => {
      if (!crumb) return 0;
      let n = 0;
      const X = x - M, Y = y - M;
      for (let yy = Math.max(0, Y - crumb.r1); yy <= Math.min(B.h - 1, Y - crumb.r0); yy++)
        for (let xx = Math.max(0, X - crumb.cw); xx <= Math.min(W - 1, X + crumb.cw); xx++) {
          const i = yy * W + xx;
          if (B.px[i] >= 0 && B.pid[i] !== k) n++;
        }
      return n;
    };
    const tryCell = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= EW || y >= EH) return;
      const i = y * EW + x;
      if (D[i] < 0 || D[i] >= bd) return;
      const c = D[i] + 8 * crumbHits(x, y);
      if (c < bd) { bd = c; best = i; }
    };
    for (const p of this.board.patches[k].pix) {
      const X = (p % W) + M, Y = ((p / W) | 0) + M;
      tryCell(X, Y + 1 + hh); // đứng DƯỚI: đỉnh đầu chạm mẩu
      tryCell(X, Y - 1); // đứng TRÊN: chân chạm mẩu
      tryCell(X - 1 - hw, Y + (hh >> 1)); // đứng TRÁI
      tryCell(X + 1 + hw, Y + (hh >> 1)); // đứng PHẢI
    }
    return best;
  }

  /** Chuỗi ô từ viền lưới tới ô `cell` (theo ô cha). */
  path(cell: number, f: Field = "r"): number[] {
    const par = this.field(f).par;
    const out: number[] = [];
    for (let n = cell; n >= 0; n = par[n]) out.push(n);
    return out.reverse();
  }

  freeAt(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= this.EW || y >= this.EH) return true; // ngoài lưới = ngoài tranh xa
    return this.free[y * this.EW + x] === 1;
  }
}

export class HamsterFleet<O> {
  private hams: Ham<O>[] = [];
  readonly speed: number;
  readonly laneSpeed: number;
  readonly H: number;
  readonly pickMs: number;
  readonly gnawMs: number;
  readonly depth: number;
  private hopX: number; // cuối làn về: ngay trong cửa nhà (nhà vẽ đè lên → hamster "chui vào")
  private house?: Phaser.GameObjects.Image;
  private houseS = 1;
  private houseTw?: Phaser.Tweens.Tween;
  // GỬI NỐI ĐUÔI, KHÔNG CHỜ (user 2026-11-22: "k cần chờ hamster về hoặc hamster kia ăn xong thì mới
  // ra. Hamster trước ra thì hamster sau tự tính được nó sẽ ăn miếng nào và ra luôn"): con sau lập
  // kế hoạch trên bàn "SẼ LÀ" — mọi mẩu đã có con nhận coi như đã trống. `nav` là lưới kế hoạch đó
  // (lượt đi); `navCarry` vẫn là bàn THẬT (lượt về). Luật chơi + dò bế tắc (CrumbBoard.canTake,
  // GameScene.computeReachableColors) vẫn theo bàn thật. Con nào tới sớm hơn kế hoạch thì đứng chờ
  // trước mẩu chưa kịp bị ăn (xem hitsPending) — chờ kiểu này không thể vòng tròn: đường của một con
  // chỉ băng qua những mẩu được nhận TRƯỚC nó.
  private planVer = 0;
  // Thứ tự nhận của từng mẩu. Luật "chỉ chờ mẩu nhận trước mình" là thứ bảo đảm không có vòng chờ:
  // thiếu nó, con đi đường "khe nhỏ" (được đè lên tranh) có thể chờ một mẩu nhận SAU nó, trong khi
  // chủ mẩu đó lại chờ mẩu của nó — đo trên L1: 20 con đứng kẹt vĩnh viễn.
  private resSeq: Int32Array = new Int32Array(0);
  private seq = 0;
  private planKey = -1;
  private planOpen?: Uint8Array;
  private planExp?: Uint8Array; // mẩu đã lộ trên bàn kế hoạch (xem plannedTakeable/peelGain)
  private planExpKey = -1;
  /** Mỗi mẩu sẽ lộ ra nếu ăn mẩu này = "gần hơn" ngần ấy px (≈ 3 bề rộng mẩu). Xem peelGain. */
  static readonly PEEL_PX = 48;
  private nav: NavGrid;
  // Lượt VỀ hamster đội mẩu bánh trên đầu → khung cao hơn ~1/3. Lưới riêng cho nó
  // (user 2026-11-22: "khi mang đồ về, nó di chuyển lại lỗi đè lên tranh").
  private navCarry: NavGrid;
  // Lề quanh tranh khi đi vòng bên ngoài, tính theo KHUNG THÂN (chân ở đáy khung).
  private mL: number;
  private mT: number;
  private mB: number;
  private mBCarry: number;
  private halfW = 0;
  private bodyH = 0;
  private crumbBox = { cw: 2, r0: 7, r1: 11 };
  private topY = -Infinity;
  /**
   * VIỀN cho LƯỢT ĐI (toạ độ CHÂN), học game Ant "Colony Flow" (user 2026-11-22: "game Ant… di
   * chuyển lúc lấy bánh theo viền, còn lúc về thì như mình"): hình chữ nhật sát viền trong của
   * khay. Cạnh dưới nằm ngay trên làn về.
   */
  private rimR: { xL: number; xR: number; yT: number; yB: number };
  paused = false;
  /** Đo (dev): khoảng cách chân ↔ tâm miếng và màu của con vừa nhặt. */
  lastPickDist = 0;
  lastPickColor = -1;
  /** Mỗi nhát gặm (scene phát tiếng gặm, có giãn cách). */
  onBite?: () => void;
  onPick?: (k: number, owner: O) => void;
  onHome?: (owner: O) => void;

  constructor(
    private scene: Phaser.Scene,
    private board: CrumbBoard,
    private g: FleetGeom,
    private sheetFor: (color: number) => string,
    private crumbTint: (color: number) => number,
    opts: FleetOpts = {},
  ) {
    this.speed = opts.speed ?? 105;
    // Về CÙNG TỐC ĐỘ với đi (user 2026-11-22: "di chuyển về nhanh quá, để di chuyển về chạy tốc độ
    // giống di chuyển đi"). Trước đây làn về chạy 185.
    this.laneSpeed = opts.laneSpeed ?? this.speed;
    this.H = opts.height ?? 34;
    this.pickMs = opts.pickMs ?? 130;
    this.gnawMs = opts.gnawMs ?? 360;
    this.depth = opts.depth ?? 20;
    this.hopX = g.door.x - 8;
    this.house = opts.house;
    if (this.house) this.houseS = this.house.scaleX;
    const halfW = this.H * 0.3, bodyH = this.H * 0.79; // nửa bề ngang + chiều cao nhân vật (px)
    // MẨU BÁNH TO GẤP ĐÔI (user 2026-11-24: "miếng bánh trên đầu hamster vẽ to gấp đôi trông cường điệu hoá 1 tý"):
    // cạnh 0.92H (trước 0.46H), đáy vẫn đặt trên đầu ở 0.70H → đỉnh 1.62H (trước 1.16H). Khung lượt về nâng theo.
    const carryH = this.H * 1.62; // chân → đỉnh mẩu bánh trên đầu (xem spawn/crumbY)
    const T = g.tray;
    const lim = T ? { x0: Math.ceil((T.x - g.bx) / g.ps), x1: Math.floor((T.x + T.w - g.bx) / g.ps) - 1, y0: Math.ceil((T.y - g.by) / g.ps) } : undefined;
    const hwC = Math.ceil(halfW / g.ps), hhB = Math.ceil(bodyH / g.ps), hhC = Math.ceil(carryH / g.ps);
    this.nav = new NavGrid(board, hwC, hhB, lim, () => this.planVer);
    // Lượt về: mẩu bánh trên đầu được phép chồng lên VÀNH GỖ phía trên một chút (THÂN thì không).
    // Dải trống phía trên tranh (34px) thấp hơn hamster + bánh (~39px): thiếu điều này con nhặt mẩu
    // ở mép trên không có đường về hợp lệ nào, và đường dự phòng cũ đi thẳng xuống XUYÊN QUA TRANH
    // (user 2026-11-22: "di chuyển vẫn đang bị đè lên tranh kìa" — lộ ra khi lượt đi chuyển sang men viền).
    const limC = lim ? { ...lim, y0: lim.y0 - (hhC - hhB) } : undefined;
    this.navCarry = new NavGrid(board, hwC, hhC, limC);
    this.halfW = halfW;
    this.bodyH = bodyH;
    // Khung mẩu bánh trên đầu theo điểm ảnh (xem spawn: rộng 0.92H, từ 0.70H tới 1.62H trên chân).
    this.crumbBox = { cw: Math.ceil((0.46 * this.H) / g.ps + 0.5) - 1, r0: Math.ceil((0.7 * this.H) / g.ps - 0.5), r1: Math.floor((1.62 * this.H) / g.ps) };
    // Vòng qua góc TRÊN của tranh: không lên cao hơn mức thân còn nằm trong khay.
    this.topY = T ? T.y + bodyH + 1 : -Infinity;
    this.mL = halfW + 2;
    this.mT = 3;
    this.mB = bodyH + 2;
    this.mBCarry = carryH + 2;
    // Viền: cách vành khay RIM_IN px (tính theo khung thân). Cạnh dưới: trên làn về một chút, nhưng
    // thân không được chạm hàng dưới cùng của tranh. Không có khay thì vòng sát ngoài khung tranh.
    const RIM_IN = 3, P = HamsterFleet.CURVE_PAD;
    const bw = board.w * g.ps, bh = board.h * g.ps;
    const yBmin = g.by + bh + bodyH + 2;
    this.rimR = T
      ? { xL: T.x + halfW + RIM_IN, xR: T.x + T.w - halfW - RIM_IN, yT: T.y + bodyH + RIM_IN, yB: Math.min(T.y + T.h - RIM_IN, Math.max(yBmin, g.laneY - 12)) }
      : { xL: g.bx - this.mL - P, xR: g.bx + bw + this.mL + P, yT: g.by - this.mT - P, yB: Math.max(yBmin, g.laneY - 12) };
  }

  private get bw() { return this.board.w * this.g.ps; }
  private get bh() { return this.board.h * this.g.ps; }

  // ---------------------------------------------------------------- hình học

  private px(p: number): Pt {
    const W = this.board.w, { bx, by, ps } = this.g;
    return { x: bx + ((p % W) + 0.5) * ps, y: by + (((p / W) | 0) + 0.5) * ps };
  }

  /** Ô lưới NavGrid → toạ độ màn hình của CHÂN. */
  private cell(i: number, grid: NavGrid = this.nav): Pt {
    const { bx, by, ps } = this.g, M = grid.M, EW = grid.EW;
    return { x: bx + ((i % EW) - M + 0.5) * ps, y: by + (((i / EW) | 0) - M + 0.5) * ps };
  }

  /** Đoạn a→b (của CHÂN) có làm khung thân đè lên khung tranh không. Liang–Barsky. */
  private hitsRect(a: Pt, b: Pt, carry = false): boolean {
    const x0 = this.g.bx - this.mL + 1, x1 = this.g.bx + this.bw + this.mL - 1;
    const y0 = this.g.by - this.mT + 1, y1 = this.g.by + this.bh + (carry ? this.mBCarry : this.mB) - 1;
    let t0 = 0, t1 = 1;
    const dx = b.x - a.x, dy = b.y - a.y;
    const clip = (p: number, q: number) => {
      if (Math.abs(p) < 1e-9) return q >= 0;
      const r = q / p;
      if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
      return true;
    };
    if (!clip(-dx, a.x - x0) || !clip(dx, x1 - a.x) || !clip(-dy, a.y - y0) || !clip(dy, y1 - a.y)) return false;
    return t1 - t0 > 1e-4;
  }

  /** Đường ngắn nhất từ a tới b (cả hai ngoài tranh) vòng qua góc khung nếu bị chắn. */
  private around(a: Pt, b: Pt, carry = false): Pt[] {
    if (!this.hitsRect(a, b, carry)) return [b];
    const mB = carry ? this.mBCarry : this.mB;
    const { bx, by } = this.g;
    // Góc đẩy ra thêm CURVE_PAD: đường đi được nắn cong (spline) sau đó, mà cung cong luôn lẹm vào
    // phía trong khúc quanh — tức phía tranh.
    const p = HamsterFleet.CURVE_PAD;
    const ty = Math.min(by - this.mT, Math.max(by - this.mT - p, this.topY));
    const C: Pt[] = [
      { x: bx - this.mL - p, y: ty }, { x: bx + this.bw + this.mL + p, y: ty },
      { x: bx + this.bw + this.mL + p, y: by + this.bh + mB + p }, { x: bx - this.mL - p, y: by + this.bh + mB + p },
    ];
    let best: Pt[] | null = null, bl = Infinity;
    const tryPath = (P: Pt[]) => {
      let prev = a;
      for (const p of P) { if (this.hitsRect(prev, p, carry)) return; prev = p; }
      const l = this.pathLen(a, P);
      if (l < bl) { bl = l; best = P; }
    };
    for (let i = 0; i < 4; i++) {
      tryPath([C[i], b]);
      tryPath([C[i], C[(i + 1) % 4], b]);
      tryPath([C[i], C[(i + 3) % 4], b]);
    }
    if (best) return best;
    // `a` nằm SẴN trong khung lề quanh tranh (vd. đứng ngay trên mép trên) thì mọi đoạn đều "cắt
    // khung" → trước đây trả [b]: một đường thẳng XUYÊN QUA TRANH. Bước ra cạnh khung gần nhất trước.
    const x0 = bx - this.mL, x1 = bx + this.bw + this.mL, y0 = by - this.mT, y1 = by + this.bh + mB;
    if (a.x > x0 && a.x < x1 && a.y > y0 && a.y < y1) {
      const o = [{ x: x0 - 1, y: a.y }, { x: x1 + 1, y: a.y }, { x: a.x, y: y0 - 1 }, { x: a.x, y: y1 + 1 }]
        .sort((u, v) => Math.hypot(u.x - a.x, u.y - a.y) - Math.hypot(v.x - a.x, v.y - a.y))[0];
      return [o, ...this.around(o, b, carry)];
    }
    return [b];
  }

  /** Lấy mẫu dọc đường gấp khúc mỗi ~step px (giữ cả các đỉnh). */
  private dense(P: Pt[], step: number): Pt[] {
    const out: Pt[] = [{ ...P[0] }];
    for (let i = 1; i < P.length; i++) {
      const a = P[i - 1], b = P[i], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
      for (let s = 1; s <= n; s++) out.push({ x: a.x + ((b.x - a.x) * s) / n, y: a.y + ((b.y - a.y) * s) / n });
    }
    return out;
  }

  private static readonly CURVE_PAD = 12;

  /**
   * ĐƯỜNG CONG MỀM qua các điểm mốc (Catmull-Rom hướng tâm — không vòng xoắn, không vọt lố khi
   * hai đoạn dài ngắn chênh nhau), lấy mẫu mỗi ~6px. Giống đàn ong trong video: cả dòng lượn
   * theo một cung chứ không gãy góc (user 2026-11-22: "đường di chuyển chưa đẹp, xem lại video").
   */
  private spline(P: Pt[], step = 6): Pt[] {
    const out: Pt[] = [{ ...P[0] }];
    const knot = (a: Pt, b: Pt) => Math.max(1e-3, Math.sqrt(Math.hypot(b.x - a.x, b.y - a.y)));
    for (let i = 0; i < P.length - 1; i++) {
      const p1 = P[i], p2 = P[i + 1];
      const p0 = i > 0 ? P[i - 1] : { x: 2 * p1.x - p2.x, y: 2 * p1.y - p2.y };
      const p3 = i + 2 < P.length ? P[i + 2] : { x: 2 * p2.x - p1.x, y: 2 * p2.y - p1.y };
      const t0 = 0, t1 = t0 + knot(p0, p1), t2 = t1 + knot(p1, p2), t3 = t2 + knot(p2, p3);
      const n = Math.max(1, Math.ceil(Math.hypot(p2.x - p1.x, p2.y - p1.y) / step));
      for (let s = 1; s <= n; s++) {
        const t = t1 + ((t2 - t1) * s) / n;
        const L = (a: Pt, b: Pt, ta: number, tb: number) => ({ x: ((tb - t) * a.x + (t - ta) * b.x) / (tb - ta), y: ((tb - t) * a.y + (t - ta) * b.y) / (tb - ta) });
        const A1 = L(p0, p1, t0, t1), A2 = L(p1, p2, t1, t2), A3 = L(p2, p3, t2, t3);
        const B1 = L(A1, A2, t0, t2), B2 = L(A2, A3, t1, t3);
        out.push(L(B1, B2, t1, t2));
      }
    }
    return out;
  }

  private pathLen(start: Pt, P: Pt[]): number {
    let s = 0, prev = start;
    for (const p of P) { s += Math.hypot(p.x - prev.x, p.y - prev.y); prev = p; }
    return s;
  }

  // ---------------------------------------------------------------- viền (lượt đi)
  // Viền là vòng kín BL → TL → TR → BR → BL (lên tường trái, qua cạnh trên, xuống tường phải, về
  // dọc cạnh dưới); vị trí trên viền đo bằng quãng đường s tính từ BL theo chiều đó.

  /** Điểm gần p nhất trên viền + vị trí s của nó. */
  private rimProject(p: Pt): { s: number; q: Pt } {
    const { xL, xR, yT, yB } = this.rimR, Lh = yB - yT, Lw = xR - xL;
    const cx = Math.max(xL, Math.min(xR, p.x)), cy = Math.max(yT, Math.min(yB, p.y));
    const opts = [
      { q: { x: xL, y: cy }, s: yB - cy },
      { q: { x: cx, y: yT }, s: Lh + (cx - xL) },
      { q: { x: xR, y: cy }, s: Lh + Lw + (cy - yT) },
      { q: { x: cx, y: yB }, s: 2 * Lh + Lw + (xR - cx) },
    ];
    let best = opts[0], bd = Infinity;
    for (const o of opts) { const d = Math.hypot(p.x - o.q.x, p.y - o.q.y); if (d < bd) { bd = d; best = o; } }
    return best;
  }

  /** Đi dọc viền từ s0 tới s1 theo chiều NGẮN HƠN: các góc đi qua (theo thứ tự) + quãng đường. */
  private rimWalk(s0: number, s1: number): { len: number; corners: Pt[] } {
    const { xL, xR, yT, yB } = this.rimR, Lh = yB - yT, Lw = xR - xL, P = 2 * (Lh + Lw);
    const C = [{ s: 0, p: { x: xL, y: yB } }, { s: Lh, p: { x: xL, y: yT } }, { s: Lh + Lw, p: { x: xR, y: yT } }, { s: 2 * Lh + Lw, p: { x: xR, y: yB } }];
    const mod = (v: number) => ((v % P) + P) % P;
    const fwd = mod(s1 - s0), back = P - fwd;
    const forward = fwd <= back, len = forward ? fwd : back;
    const corners = C.map((c) => ({ off: forward ? mod(c.s - s0) : mod(s0 - c.s), p: c.p }))
      .filter((c) => c.off > 1e-6 && c.off < len - 1e-6)
      .sort((a, b) => a.off - b.off)
      .map((c) => ({ ...c.p }));
    return { len, corners };
  }

  /**
   * Nối các mốc bằng đoạn thẳng, mỗi góc bo một cung (Bézier bậc hai, bán kính r[i] nhưng không quá
   * nửa hai đoạn kề), lấy mẫu mỗi ~step px. Khác spline: đoạn thẳng giữ thẳng (đi sát viền), chỉ góc cong.
   */
  private roundPath(W: Pt[], r: number[], step = 6): Pt[] {
    const P: Pt[] = [], R: number[] = [];
    for (let i = 0; i < W.length; i++) {
      if (P.length && Math.hypot(W[i].x - P[P.length - 1].x, W[i].y - P[P.length - 1].y) < 0.5) continue;
      P.push(W[i]); R.push(r[i] ?? 0);
    }
    const out: Pt[] = [{ ...P[0] }];
    const line = (a: Pt, b: Pt) => {
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
      for (let s = 1; s <= n; s++) out.push({ x: a.x + ((b.x - a.x) * s) / n, y: a.y + ((b.y - a.y) * s) / n });
    };
    let cur = P[0];
    for (let i = 1; i < P.length; i++) {
      const b = P[i];
      if (i === P.length - 1) { line(cur, b); break; }
      const a = P[i - 1], c = P[i + 1];
      const lab = Math.hypot(b.x - a.x, b.y - a.y), lbc = Math.hypot(c.x - b.x, c.y - b.y);
      const rr = Math.min(R[i], lab / 2, lbc / 2);
      if (rr < 0.5) { line(cur, b); cur = b; continue; }
      const p1 = { x: b.x - ((b.x - a.x) / lab) * rr, y: b.y - ((b.y - a.y) / lab) * rr };
      const p2 = { x: b.x + ((c.x - b.x) / lbc) * rr, y: b.y + ((c.y - b.y) / lbc) * rr };
      line(cur, p1);
      const n = Math.max(2, Math.ceil((1.6 * rr) / step));
      for (let s = 1; s <= n; s++) {
        const t = s / n, u = 1 - t;
        out.push({ x: u * u * p1.x + 2 * u * t * b.x + t * t * p2.x, y: u * u * p1.y + 2 * u * t * b.y + t * t * p2.y });
      }
      cur = p2;
    }
    return out;
  }

  /**
   * Mốc đường từ khối ở ô chờ tới điểm `exit` (sàn trống quanh tranh): thẳng lên mép dưới viền →
   * dọc viền theo chiều ngắn hơn → rời viền ở điểm gần `exit` nhất → tới `exit`. Trả mốc + bán kính
   * bo từng mốc + quãng đường (để so giá giữa các mẩu).
   */
  private rimRoute(from: Pt, exit: Pt): { W: Pt[]; r: number[]; len: number } {
    const { xL, xR, yB } = this.rimR, Lh = yB - this.rimR.yT, Lw = xR - xL;
    const ex = Math.max(xL, Math.min(xR, from.x));
    const entry: Pt = { x: ex, y: yB };
    const s0 = 2 * Lh + Lw + (xR - ex);
    const off = this.rimProject(exit);
    const walk = this.rimWalk(s0, off.s);
    const W = [{ ...from }, entry, ...walk.corners, off.q, { ...exit }];
    const r = [0, 16, ...walk.corners.map(() => 18), 10, 0];
    const len = Math.hypot(entry.x - from.x, entry.y - from.y) + walk.len + Math.hypot(exit.x - off.q.x, exit.y - off.q.y);
    return { W, r, len };
  }

  // ---------------------------------------------------------------- chọn mẩu + gửi

  /**
   * Gửi một con từ `from` (khối ở ô chờ) đi nhặt màu `color` cho `owner`.
   *
   * ĐƯỜNG ĐI học game Ant "Colony Flow" (user 2026-11-22): rời khối đi thẳng lên mép dưới của viền
   * khay → men theo viền, theo chiều ngắn hơn (lên tường trái/qua cạnh trên, hoặc dọc cạnh dưới/lên
   * tường phải) → tới điểm trên viền GẦN MIẾNG NHẤT thì rẽ vào, đi thẳng qua sàn đã trống tới chỗ
   * đứng. Mẩu được chọn: GẦN NHẤT nhưng ưu tiên mẩu BÓC ĐƯỢC LỚP KHÁC — điểm = quãng đường −
   * PEEL_PX × peelGain, bằng điểm thì mẩu gần hơn (user 2026-11-22). Các con cùng khối ra cách đều nhau và
   * cùng tốc độ nên trên viền thành một hàng chấm đều.
   *
   * (Trước 2026-11-22 lượt đi tránh viền, ưu tiên đi thẳng lên từ dưới — tham số thứ tư khi đó cho
   * phép vòng ra mép; giờ viền là đường chính nên tham số đó không còn tác dụng, giữ để scene khỏi đổi.)
   */
  trySend(color: number, owner: O, from: Pt, _allowOutside = false): "sent" | "noTarget" {
    if (this.paused) return "noTarget";
    const cand = this.plannedTakeable(color);
    if (!cand.length) return "noTarget";
    const ps = this.g.ps;
    // Điểm = quãng đường − PEEL_PX × số mẩu sẽ lộ ra (peelGain); bằng điểm thì chọn mẩu GẦN hơn.
    const better = (score: number, cost: number, b: { score: number; cost: number } | null) =>
      !b || score < b.score - 1e-6 || (score <= b.score + 1e-6 && cost < b.cost);
    let best: { k: number; cell: number; cost: number; score: number; W: Pt[]; r: number[] } | null = null;
    // (a) Có chỗ đứng sát mẩu mà không đè tranh: ô gốc của chỗ đứng (trường "r") là chỗ rời viền.
    const nav = this.nav, { D, root } = nav.field("r");
    for (const k of cand) {
      const cell = nav.stand(k, "r", this.crumbBox);
      if (cell < 0) continue;
      const route = this.rimRoute(from, this.cell(root[cell]));
      const cost = route.len + D[cell] * ps;
      const score = cost - HamsterFleet.PEEL_PX * this.peelGain(k);
      if (better(score, cost, best)) best = { k, cell, cost, score, W: route.W, r: route.r };
    }
    let pick: { k: number; pts: Pt[]; inner: Pt[] } | null = null;
    if (best) {
      // Trong sàn trống: chuỗi ô BFS nắn thành vài đoạn thẳng (khung thân luôn trống dọc đường).
      const cells = this.smoothCells(nav.path(best.cell, "r")).map((c) => this.cell(c));
      const W = [...best.W, ...cells.slice(1)];
      const r = [...best.r.slice(0, -1), 8, ...cells.slice(1).map(() => 6)];
      const pts = this.roundPath(W, r);
      pick = { k: best.k, pts, inner: cells.length > 1 ? cells : [cells[0], cells[0]] };
    }
    // (b) "Khe nhỏ": không mẩu nào có chỗ đứng (khe hẹp hơn thân) → vẫn men viền tới mép tranh gần
    // nhất rồi lách theo điểm trống, đè tranh một chút (L5 từng gần như đứng im: 4 khối vàng chờ mấy
    // mẩu vàng kẹt giữa vòng bể và mép tranh).
    if (!pick) {
      const W = this.board.w, H = this.board.h;
      let bk: { score: number; cost: number } | null = null;
      for (const k of cand) {
        const rt = this.board.route(k);
        if (!rt) continue;
        const first = rt.pts.length ? rt.pts[0] : rt.contact;
        const fx = first % W, fy = (first / W) | 0;
        const ep = this.px(first);
        const eo: Pt = fy === H - 1 ? { x: ep.x, y: this.g.by + this.bh + this.mB } : fx === 0 ? { x: this.g.bx - this.mL, y: ep.y }
          : fx === W - 1 ? { x: this.g.bx + this.bw + this.mL, y: ep.y } : { x: ep.x, y: this.g.by - this.mT };
        const route = this.rimRoute(from, eo);
        const cost = route.len + rt.cost * ps;
        const score = cost - HamsterFleet.PEEL_PX * this.peelGain(k);
        if (!better(score, cost, bk)) continue;
        bk = { score, cost };
        const inner: Pt[] = [eo, ...this.smooth(rt.pts, k).map((p) => this.px(p)), this.px(rt.contact)];
        const pts = this.roundPath([...route.W, ...inner.slice(1)], [...route.r.slice(0, -1), 6, ...inner.slice(1).map(() => 4)]);
        pick = { k, pts, inner };
      }
    }
    if (!pick) return "noTarget";
    this.board.reserve(pick.k);
    this.planVer++;
    if (this.resSeq.length !== this.board.patches.length) this.resSeq = new Int32Array(this.board.patches.length);
    this.resSeq[pick.k] = ++this.seq;
    this.spawn(owner, pick.k, color, pick.pts, pick.inner);
    return "sent";
  }

  /** Các mẩu màu `color` nhặt được trên bàn KẾ HOẠCH (mẩu đã có con nhận coi như đã trống). */
  private plannedTakeable(color: number): number[] {
    const B = this.board, { w, h, px, pid, reserved, alive, patches } = B;
    const key = B.version * 100003 + this.planVer;
    if (key !== this.planKey || !this.planOpen) {
      this.planKey = key;
      const open = (this.planOpen ??= new Uint8Array(w * h));
      open.fill(0);
      const st: number[] = [];
      for (let x = 0; x < w; x++) st.push(x, (h - 1) * w + x);
      for (let y = 0; y < h; y++) st.push(y * w, y * w + w - 1);
      while (st.length) {
        const p = st.pop()!;
        if (open[p] || (px[p] >= 0 && !reserved[pid[p]])) continue;
        open[p] = 1;
        const x = p % w, y = (p / w) | 0;
        if (x > 0) st.push(p - 1);
        if (x < w - 1) st.push(p + 1);
        if (y > 0) st.push(p - w);
        if (y < h - 1) st.push(p + w);
      }
    }
    const open = this.planOpen, out: number[] = [];
    if (this.planExpKey !== key || !this.planExp || this.planExp.length !== patches.length) {
      // Mẩu nào ĐÃ LỘ (chạm mép hoặc chạm chỗ trống thông ra ngoài) trên bàn kế hoạch — mọi màu,
      // dùng cho peelGain.
      this.planExpKey = key;
      const exp = (this.planExp = this.planExp && this.planExp.length === patches.length ? this.planExp : new Uint8Array(patches.length));
      exp.fill(0);
      for (let k = 0; k < patches.length; k++) {
        if (!alive[k]) continue;
        for (const p of patches[k].pix) {
          const x = p % w, y = (p / w) | 0;
          if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || open[p - 1] || open[p + 1] || open[p - w] || open[p + w]) { exp[k] = 1; break; }
        }
      }
    }
    const exp = this.planExp;
    for (let k = 0; k < patches.length; k++) if (patches[k].color === color && alive[k] && !reserved[k] && exp[k]) out.push(k);
    return out;
  }

  /**
   * BÓC LỚP (user 2026-11-22: "Xu hướng ăn của hamster là cố gắng ăn gần nhất và cố gắng để bóc được
   * lớp khác ra"): số mẩu CÒN SỐNG, CHƯA AI NHẬN, CHƯA LỘ (mọi màu) sẽ lộ ra nếu ăn mẩu k — tính trên
   * bàn kế hoạch, kể cả mẩu quanh một túi trống kín mà k là thứ duy nhất ngăn nó với bên ngoài.
   * Gọi sau plannedTakeable (dùng planOpen/planExp của nó).
   */
  private peelGain(k: number): number {
    const B = this.board, { w, h, px, pid, reserved, alive, patches } = B, open = this.planOpen!, exp = this.planExp!;
    const seen = new Set<number>(patches[k].pix), st = [...patches[k].pix], hit = new Set<number>();
    while (st.length) {
      const p = st.pop()!, x = p % w, y = (p / w) | 0;
      for (const n of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) {
        if (n < 0 || seen.has(n) || open[n]) continue;
        seen.add(n);
        if (px[n] < 0 || reserved[pid[n]]) st.push(n); // túi trống kín → thông ra cùng
        else hit.add(pid[n]);
      }
    }
    let g = 0;
    for (const j of hit) if (j !== k && alive[j] && !reserved[j] && !exp[j]) g++;
    return g;
  }

  /** Khung thân đặt chân ở (x, y) có đè lên một mẩu ĐÃ CÓ CON NHẬN mà CHƯA bị ăn không (trừ mẩu `self`). */
  private hitsPending(x: number, y: number, self: number, seq: number): boolean {
    const B = this.board, { bx, by, ps } = this.g, { hw, hh } = this.nav;
    const cx = Math.floor((x - bx) / ps), cy = Math.floor((y - by) / ps);
    const x0 = Math.max(0, cx - hw), x1 = Math.min(B.w - 1, cx + hw), y0 = Math.max(0, cy - hh), y1 = Math.min(B.h - 1, cy);
    for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) {
      const i = yy * B.w + xx;
      if (B.px[i] < 0) continue;
      const id = B.pid[i];
      if (id !== self && B.reserved[id] && B.alive[id] && this.resSeq[id] < seq) return true;
    }
    return false;
  }

  /** Nắn chuỗi ô NavGrid thành vài đoạn thẳng mà dọc đường khung thân luôn trống. */
  private smoothCells(path: number[], grid: NavGrid = this.nav): number[] {
    if (path.length <= 2) return path;
    const EW = grid.EW;
    const los = (a: number, b: number) => {
      const ax = a % EW, ay = (a / EW) | 0, bx = b % EW, by = (b / EW) | 0;
      const n = Math.ceil(Math.hypot(bx - ax, by - ay) * 2);
      for (let s = 1; s < n; s++) {
        if (!grid.freeAt(Math.round(ax + ((bx - ax) * s) / n), Math.round(ay + ((by - ay) * s) / n))) return false;
      }
      return true;
    };
    const out = [path[0]];
    let i = 0;
    while (i < path.length - 1) {
      let j = path.length - 1;
      while (j > i + 1 && !los(path[i], path[j])) j--;
      out.push(path[j]);
      i = j;
    }
    return out;
  }

  /** Nắn đường BFS điểm trống (đường "khe nhỏ"). */
  private smooth(path: number[], k: number): number[] {
    if (path.length <= 2) return path;
    const W = this.board.w;
    const los = (a: number, b: number) => {
      const ax = (a % W) + 0.5, ay = ((a / W) | 0) + 0.5, bx = (b % W) + 0.5, by = ((b / W) | 0) + 0.5;
      const n = Math.ceil(Math.hypot(bx - ax, by - ay) * 3);
      for (let s = 1; s < n; s++) {
        const x = Math.floor(ax + ((bx - ax) * s) / n), y = Math.floor(ay + ((by - ay) * s) / n);
        if (!this.board.passable(y * W + x, k)) return false;
      }
      return true;
    };
    const out = [path[0]];
    let i = 0;
    while (i < path.length - 1) {
      let j = path.length - 1;
      while (j > i + 1 && !los(path[i], path[j])) j--;
      out.push(path[j]);
      i = j;
    }
    return out;
  }

  /**
   * CHỐT CUỐI: ép mọi điểm của đường đi vào trong mặt khay (tính theo khung thân). Lưới tìm đường
   * đã tự giữ trong khay, nhưng đoạn VÒNG QUANH tranh được nắn cong (spline) nên phình ra ngoài khúc
   * quanh — đo trên L5: thân thò qua vành phải/trái/trên. Hành lang giữa tranh và vành rộng hơn thân
   * nên ép vào không làm đè lên tranh.
   */
  private clampToTray(pts: Pt[]): Pt[] {
    const T = this.g.tray;
    if (!T) return pts;
    const x0 = T.x + this.halfW + 1, x1 = T.x + T.w - this.halfW - 1, y0 = T.y + this.bodyH + 1;
    for (const p of pts) {
      if (p.x < x0) p.x = x0; else if (p.x > x1) p.x = x1;
      if (p.y < y0) p.y = y0;
    }
    return pts;
  }

  private spawn(owner: O, k: number, color: number, pts: Pt[], inner: Pt[]) {
    const sc = this.scene;
    this.clampToTray(pts);
    this.clampToTray(inner);
    const c = sc.add.container(pts[0].x, pts[0].y).setDepth(this.depth);
    const body = sc.add.sprite(0, 0, this.sheetFor(color), 4).setOrigin(0.5, 0.92);
    body.setScale(this.H / body.height);
    const crumb = sc.add.image(0, this.crumbY(), "ham-crumb").setOrigin(0.5, 0.86).setTint(this.crumbTint(color)).setVisible(false);
    crumb.setScale((this.H * 0.92) / crumb.width); // to gấp đôi (trước 0.46H)
    c.add([body, crumb]);
    c.setScale(0.5);
    sc.tweens.add({ targets: c, scale: 1, duration: 160, ease: "Back.easeOut" }); // nhảy ra khỏi khối
    this.hams.push({ c, body, crumb, owner, k, color, pts, i: 0, phase: "out", inner, seq: this.seq, mergeIdx: 0, joinIdx: 0, picked: false, bites: 0, bs: body.scale, wait: 0, animT: 0, dir: "up" });
  }

  private crumbY() { return -this.H * 0.829; } // đáy bánh (origin 0.86 của cạnh 0.92H) vẫn ở 0.70H

  // ---------------------------------------------------------------- vòng lặp

  update(dtMs: number) {
    if (this.paused) return;
    const dt = Math.min(dtMs, 200) / 1000; // scene đã chặn delta thô ở 50ms rồi mới nhân x2 / tăng tốc cuối ván
    for (const h of this.hams) this.step(h, dt);
    this.hams = this.hams.filter((h) => h.c.active);
  }

  private step(h: Ham<O>, dt: number) {
    if (h.phase === "in") return;
    if (h.phase === "pick") { this.gnaw(h, dt); return; }
    // LƯỢT VỀ KHÔNG CHỜ NHAU (user 2026-11-22: "đoạn nhảy vào nhà vẫn bị chờ nhau… k phải chờ nhau
    // nhé", rồi "bỏ qua phần nhảy vào nhà"): không pha chờ nhập làn, không giữ khoảng cách, không
    // nhảy — chạy một mạch vào cửa.
    // Tới sớm hơn kế hoạch: phía trước còn mẩu của con khác chưa ăn xong → đứng chờ nó biến mất.
    // Kiểm TỪNG mốc sắp bước tới, kể cả các mốc vượt qua trong cùng một khung hình.
    let move = (h.phase === "lane" ? this.laneSpeed : this.speed) * dt;
    let moved = false;
    while (move > 0 && h.i < h.pts.length - 1) {
      const a = { x: h.c.x, y: h.c.y }, b = h.pts[h.i + 1];
      if (h.phase === "out" && this.hitsPending(b.x, b.y, h.k, h.seq)) { if (!moved) this.idle(h); break; }
      moved = true;
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      if (d > 0.01) this.walkAnim(h, b.x - a.x, b.y - a.y, dt);
      if (d <= move) {
        h.c.setPosition(b.x, b.y);
        move -= d;
        h.i++;
        if (h.phase === "back" && h.i === h.mergeIdx) h.phase = "lane";
      } else {
        const f = move / d;
        h.c.setPosition(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f);
        move = 0;
      }
    }
    h.c.setDepth(this.depth + h.c.y / 10000);
    if (h.i >= h.pts.length - 1) this.arrive(h);
  }

  private frameBase(dir: "down" | "up" | "side") { return dir === "down" ? 0 : dir === "up" ? 4 : 8; }

  private walkAnim(h: Ham<O>, dx: number, dy: number, dt: number) {
    h.dir = Math.abs(dx) > Math.abs(dy) ? "side" : dy < 0 ? "up" : "down";
    h.animT += dt * (h.phase === "lane" ? this.laneSpeed / this.speed : 1);
    const fr = this.frameBase(h.dir) + (Math.floor(h.animT * 8) % 4);
    h.body.setFrame(fr).setFlipX(h.dir === "side" && dx < 0);
  }

  private idle(h: Ham<O>) { h.body.setFrame(this.frameBase(h.dir)); }

  private arrive(h: Ham<O>) {
    if (h.phase === "out") {
      h.phase = "pick";
      h.picked = false;
      h.bites = 0;
      h.wait = this.gnawMs;
      return;
    }
    if (h.phase === "lane" || h.phase === "back") this.enterHouse(h);
  }

  /**
   * GẶM: tới mẩu thì chúi đầu cắn vài nhát (thân nhún + vụn bánh văng), xong mới nhấc mẩu lên đầu
   * (user 2026-11-22: "thêm animation con Hamster gặm gặm 1 chút để lấy bánh về"). Mẩu chỉ biến
   * khỏi tranh khi gặm xong.
   */
  private gnaw(h: Ham<O>, dt: number) {
    h.wait -= dt * 1000;
    if (h.picked) {
      this.idle(h);
      if (h.wait <= 0) this.startBack(h);
      return;
    }
    // NHẸ NHÀNG (user 2026-11-22: "animation ăn cho nhẹ nhàng hơn, hiện tại thấy hơi rung lắc"):
    // hai cái gật đầu chậm, đường cong mềm (cos) thay vì nảy gắt (|sin|), biên độ nhỏ, và ĐỨNG YÊN
    // một khung hình — bản trước đổi khung chân liên tục nên cả con giật giật. Lưu ý thời gian ở đây
    // là giờ game: scene nhân tốc độ ×2 thì mọi thứ nhanh gấp đôi.
    const BITE = 180; // ms mỗi nhát
    const el = this.gnawMs - h.wait;
    const a = (1 - Math.cos((el / BITE) * 2 * Math.PI)) / 2; // 0 → 1 → 0 mỗi nhát, vào ra đều êm
    const dx = h.dir === "side" ? (h.body.flipX ? -1 : 1) : 0, dy = h.dir === "up" ? -1 : h.dir === "down" ? 1 : 0;
    h.body.setFrame(this.frameBase(h.dir));
    h.body.setPosition(dx * a * 1.6, dy * a * 1.6);
    h.body.setScale(h.bs * (1 + 0.025 * a), h.bs * (1 - 0.04 * a));
    const bite = Math.floor(el / BITE + 0.5);
    if (bite > h.bites) { h.bites = bite; this.crumbBits(h, dx, dy); this.onBite?.(); }
    if (h.wait > 0) return;
    h.picked = true;
    h.wait = this.pickMs;
    h.body.setPosition(0, 0).setScale(h.bs);
    // Đo (dev): chân hamster ↔ tâm miếng lúc nhặt, và màu con nhặt — xem GameScene.onCrumbPicked.
    const P = this.board.patches[h.k];
    this.lastPickDist = Math.hypot(h.c.x - (this.g.bx + P.cx * this.g.ps), h.c.y - (this.g.by + P.cy * this.g.ps));
    this.lastPickColor = h.color;
    this.board.take(h.k);
    h.crumb.setVisible(true);
    const s = h.crumb.scale;
    h.crumb.setScale(s * 0.3);
    this.scene.tweens.add({ targets: h.crumb, scale: s, duration: 170, ease: "Back.easeOut" });
    this.scene.tweens.add({ targets: h.body, scaleY: h.bs * 1.06, duration: 110, yoyo: true, ease: "Sine.easeInOut" }); // rướn người nhấc mẩu
    this.onPick?.(h.k, h.owner);
  }

  /** Hai hạt vụn bánh văng ra từ chỗ miệng. */
  private crumbBits(h: Ham<O>, dx: number, dy: number) {
    const sc = this.scene, H = this.H;
    const mx = h.c.x + dx * H * 0.32, my = h.c.y - H * 0.42 + dy * H * 0.34;
    for (let n = 0; n < 2; n++) {
      const r = sc.add.rectangle(mx, my, 2.6, 2.6, this.crumbTint(h.color)).setDepth(this.depth + 1);
      sc.tweens.add({
        targets: r, x: mx + (Math.random() - 0.5) * 20, y: my + 5 + Math.random() * 8, alpha: 0, angle: 180,
        duration: 240, ease: "Quad.easeOut", onComplete: () => r.destroy(),
      });
    }
  }

  /** Tới cửa: mờ nhanh rồi biến (nhà vẽ đè lên nên trông như chui vào), nhà nảy nhẹ một cái. */
  private enterHouse(h: Ham<O>) {
    h.phase = "in";
    this.scene.tweens.add({
      targets: h.c, alpha: 0, scale: 0.6, x: h.c.x + 6, duration: 110,
      onComplete: () => { h.c.destroy(); this.houseBump(); this.onHome?.(h.owner); },
    });
  }

  private houseBump() {
    const hs = this.house;
    if (!hs || !hs.active || this.houseTw?.isPlaying()) return;
    hs.setScale(this.houseS);
    this.houseTw = this.scene.tweens.add({ targets: hs, scaleX: this.houseS * 1.05, scaleY: this.houseS * 0.93, duration: 65, yoyo: true });
  }

  /** Khung thân (mặc định: ĐỘI BÁNH) đặt chân ở p có đè lên tranh không. */
  private carryFree(p: Pt, G: NavGrid = this.navCarry): boolean {
    const { bx, by, ps } = this.g;
    return G.freeAt(Math.round((p.x - bx) / ps - 0.5) + G.M, Math.round((p.y - by) / ps - 0.5) + G.M);
  }

  /**
   * CUNG LƯỢN nhập làn: từ S (đang đi xuống) bẻ dần sang ngang về phía nhà — Bézier bậc hai, tiếp
   * tuyến đầu = hướng đang đi, tiếp tuyến cuối = nằm ngang trên làn. Trả các điểm SAU S.
   */
  private laneCurve(S: Pt, prev: Pt | null): Pt[] {
    const laneY = this.g.laneY, R = Math.max(1, laneY - S.y);
    const slope = prev && S.y - prev.y > 0.5 ? Math.max(-0.7, Math.min(0.7, (S.x - prev.x) / (S.y - prev.y))) : 0;
    const cx = S.x + slope * R;
    const jx = Math.min(this.hopX, cx + Math.max(14, R * 1.3));
    const n = Math.max(3, Math.ceil((R + Math.abs(jx - S.x)) / 6));
    const out: Pt[] = [];
    for (let s = 1; s <= n; s++) {
      const t = s / n, u = 1 - t;
      out.push({ x: u * u * S.x + 2 * u * t * cx + t * t * jx, y: u * u * S.y + 2 * u * t * laneY + t * t * laneY });
    }
    return out;
  }

  /** Về: ngược đoạn trong tranh ra ngoài → (vòng góc nếu cần) → điểm chờ → làn về → cửa. */
  private startBack(h: Ham<O>) {
    // Ưu tiên đường MỚI trên lưới "đội bánh" (khung cao hơn); bàn đã thay đổi từ lúc đi nên đường
    // cũ chưa chắc còn tối ưu, và nó chỉ được kiểm cho con KHÔNG đội bánh. Ô hiện tại không có
    // đường trên lưới đó (đứng trong khe nhỏ) thì mới quay lại đường cũ.
    const G = this.navCarry;
    G.ensure();
    const { bx, by, ps } = this.g;
    const cellAt = (p: Pt) => {
      const ex = Math.round((p.x - bx) / ps - 0.5) + G.M, ey = Math.round((p.y - by) / ps - 0.5) + G.M;
      return ex >= 0 && ey >= 0 && ex < G.EW && ey < G.EH ? ey * G.EW + ex : -1;
    };
    const ok = (c: number) => c >= 0 && (G.Db[c] >= 0 || G.Ds[c] >= 0);
    // Vừa nhấc mẩu thì bánh trên đầu thường còn chạm tranh → chỗ đứng chưa phải ô "đội bánh" hợp lệ.
    // LÙI theo đúng đường lúc tới (chỗ đứng → … → ngoài tranh) tới chỗ ĐẦU TIÊN có đường về hợp lệ
    // (thường chỉ vài px), rồi mới đi đường về trên lưới đội bánh. Ưu tiên thẳng xuống trong lòng
    // tranh (b), không có thì vòng qua dải trống bên/trên (s). KHÔNG BAO GIỜ kẻ thẳng xuyên tranh.
    const backTrack = this.dense([{ x: h.c.x, y: h.c.y }, ...h.inner.slice().reverse()], 3);
    let lead: Pt[] = backTrack, start = -1;
    for (let i = 0; i < backTrack.length; i++) {
      if (ok(cellAt(backTrack[i]))) { start = cellAt(backTrack[i]); lead = backTrack.slice(0, i + 1); break; }
    }
    if (start < 0) {
      // Hết đường cũ vẫn chưa có (đường "khe nhỏ"): ô có đường về gần điểm cuối nhất.
      const e = backTrack[backTrack.length - 1], c0 = cellAt(e);
      if (c0 >= 0) {
        const cx = c0 % G.EW, cy = (c0 / G.EW) | 0;
        let bd = Infinity;
        for (let dy = -14; dy <= 14; dy++) for (let dx = -14; dx <= 14; dx++) {
          const x = cx + dx, y = cy + dy, d = dx * dx + dy * dy;
          if (x < 0 || y < 0 || x >= G.EW || y >= G.EH || d >= bd || !ok(y * G.EW + x)) continue;
          bd = d; start = y * G.EW + x;
        }
        if (start >= 0) lead = [...backTrack, this.cell(start, G)];
      }
    }
    let inner = lead;
    if (start >= 0) {
      const fb: Field = G.Db[start] >= 0 ? "b" : "s";
      const cells = this.smoothCells(G.path(start, fb), G).reverse().map((c) => this.cell(c, G)); // → đáy
      // Cong mềm như đàn ong; chỗ nào cung cong lẹm vào tranh thì bo góc nhỏ, vẫn lẹm thì đi gấp khúc
      // (các đoạn thẳng của smoothCells luôn trống).
      let tail = this.spline(cells);
      if (!tail.every((p) => this.carryFree(p))) tail = this.roundPath(cells, cells.map(() => 6));
      if (!tail.every((p) => this.carryFree(p))) tail = cells;
      inner = [...lead, ...tail.slice(1)];
    }
    // "Đi thẳng 1 tý sau đó đi cong cong" (user 2026-11-22, như đàn ong trong video): giữ đoạn đi
    // thẳng xuống, rồi CẮT phần đuôi sát làn và thay bằng một cung lượn về phía nhà. Cung càng rộng
    // càng đẹp, nên thử bán kính từ lớn xuống nhỏ — nhận cung đầu tiên mà khung thân đội bánh không
    // đè lên phần tranh còn lại.
    const exit = inner[inner.length - 1];
    const laneY = this.g.laneY;
    let head: Pt[] | null = null, curve: Pt[] = [];
    if (exit.y >= this.g.by + this.bh) {
      for (const r of [52, 40, 28, 16]) {
        let j = inner.length - 1;
        while (j > 0 && inner[j].y > laneY - r) j--;
        if (inner[j].y > laneY - 6) continue;
        const cv = this.laneCurve(inner[j], j > 0 ? inner[j - 1] : null);
        if (!cv.every((p) => this.carryFree(p))) continue;
        head = inner.slice(0, j + 1);
        curve = cv;
        break;
      }
    }
    if (!head) {
      // Ra ở cạnh bên, hoặc không cung nào lọt: vòng ra dưới đáy tranh rồi lượn một cung nhỏ.
      const pre: Pt = { x: Math.max(this.g.laneX0, exit.x), y: laneY - 8 };
      head = [...inner, ...this.spline([exit, ...this.around(exit, pre, true)]).slice(1)];
      curve = this.laneCurve(pre, null);
    }
    h.pts = this.clampToTray([{ x: h.c.x, y: h.c.y }, ...head.slice(1), ...curve]);
    h.mergeIdx = head.length - 1;
    h.joinIdx = h.pts.length - 1;
    if (h.pts[h.joinIdx].x < this.hopX - 0.5) h.pts.push({ x: this.hopX, y: laneY });
    h.i = 0;
    h.phase = h.mergeIdx === 0 ? "lane" : "back";
  }

  get busy(): number { return this.hams.length; }

  /** Số con đang đi tới mẩu hoặc đang nhặt (chưa quay về). */
  get outbound(): number { let n = 0; for (const h of this.hams) if (h.phase === "out" || h.phase === "pick") n++; return n; }

  /**
   * Đếm con có KHUNG THÂN thò ra ngoài hình chữ nhật (đo lỗi "chạy ra viền ngoài" trong bản dev).
   * Xét cả thân chứ không chỉ điểm đặt chân — bản chỉ-xét-chân từng báo 0 trong khi thân vẫn thò
   * qua vành trên. `eps`: dung sai px.
   */
  countOutside(x0: number, y0: number, x1: number, y1: number, eps = 1): number {
    let n = 0;
    for (const h of this.hams) {
      if (h.phase === "in") continue;
      if (h.c.x - this.halfW < x0 - eps || h.c.x + this.halfW > x1 + eps || h.c.y - this.bodyH < y0 - eps || h.c.y > y1) n++;
    }
    return n;
  }

  destroy() {
    for (const h of this.hams) h.c.destroy();
    this.hams = [];
  }
}
