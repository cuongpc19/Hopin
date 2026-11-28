import Phaser from "phaser";
import { COLORS, TEXT_LIGHT, shade } from "../game/palette";
import {
  levelDifficulty,
  makeLevel,
  HARD_ROCK,
  isObstacle,
  isBigObstacle,
  obstacleKind,
  softHp,
  isRemovable,
  levelFingerprint,
  LEVEL_COUNT,
  RAINBOW,
  type Chest,
  type ChocoBox,
  type Level,
  type TrackKind,
} from "../game/level";
import { planCSource, planCLevel } from "../game/planC";
import { DESIGNED_LEVELS } from "../levels/designed";
import { drawVoxelCube, voxelFrontOverlap, setVoxelFrontRatio } from "../render/voxelCube";
import { tileButton } from "../game/ui";
import { crumbLevel, CrumbBoard, CRUMB_LEVEL_COUNT } from "../game/crumb";
import { preloadHamsterUI, themedCard, themedButton, themedToggle, dimmer, fit, FONT as UI_FONT, PAL } from "../game/hamsterUI";
import { loginState, claimLogin, LOGIN_DAYS, LOGIN_FROM_LEVEL } from "../game/dailyLogin";
import { CrumbView } from "../game/crumbView";
import { HamsterFleet } from "../game/hamsterFleet";
import { hamsterSheet, HAM_SRC } from "../game/hamsterTint";
import { Audio } from "../game/audio";
import { t as tr, tf as trf, getLang, setLang } from "../game/i18n";
import { getLives, spendLife, showHeartsModal, canEnterLevel, graceMsLeft } from "../game/lives";
import { platform } from "../platform";
import { dailyRunning, dailyNoteWin, dailyClearRun, dailyLevel, dailyIndex, dailyDone, dailyEnter, dailyResetFromUrl, DAILY_UNLOCK_LEVEL } from "../game/daily";
import { saveRun, groupRuns, exportJsonl, clearRuns, deviceId, copyToClipboard } from "../game/playlog";
import { sendRun, openPrivacyPolicy, noteSessionLevel } from "../game/telemetry";
import { startAnalytics, track, gaLoaded } from "../game/analytics";
import {
  awardClovers,
  isEventUnlocked,
  isEventComplete,
  cloversForWin,
  rewardLabel,
  CLOVER_ICON,
  EVENT_NAME,
  EVENT_UNLOCK_LEVEL,
  type EventReward,
} from "../game/cloverEvent";

// Logical design resolution (portrait phone). Width is fixed; height flexes to
// the device's real aspect ratio so the game fills the screen top-to-bottom
// instead of showing letterbox bars. Clamped to a sane portrait range so a
// landscape/desktop window still renders as a phone-shaped board (with side bars).
export const GAME_W = 480;

// Base tone of the play screen's checkerboard "tablecloth". Also painted onto the canvas
// and the HTML page so the letterbox / safe-area bands match the cloth (see create()).
export const BG_CHECKER_DARK = 0xe5d2bc;

// Paint the HTML page behind the canvas. Whatever the FIT scaler and the device's safe
// areas leave uncovered shows THIS, so each scene sets it to its own edge colour.
export function setPageBackground(color: number) {
  const css = `#${color.toString(16).padStart(6, "0")}`;
  try {
    document.body.style.background = css;
    document.documentElement.style.background = css;
  } catch {
    /* no DOM (tests) — nothing to paint */
  }
}

/**
 * Nền TRANG là một ẢNH, kéo dài sang hai bên canvas (user 2026-11-22: "ở màn desktop thì
 * background rộng dài ra cả 2 bên"). `auto 100%` + căn giữa = ảnh cao đúng chiều cao cửa sổ,
 * cùng tỉ lệ với ảnh nền vẽ TRONG canvas (FIT theo chiều cao, cover giữa) → chỗ giáp canvas
 * liền mạch. Cửa sổ rộng hơn ảnh thì lặp ngang (vân gỗ nằm ngang nên mối nối khó thấy).
 */
export function setPageBackgroundImage(url: string, color: number) {
  // MỘT ảnh lớn phủ kín cửa sổ (user 2026-11-22: "background cho desktop là 1 ảnh to chứ k phải ảnh ghép").
  const css = `#${color.toString(16).padStart(6, "0")} url("${url}") center center / cover no-repeat`;
  try {
    document.body.style.background = css;
    document.documentElement.style.background = css;
  } catch {
    /* no DOM */
  }
}
/**
 * Xoá tiến trình để chơi lại từ Level 1 — dùng CHUNG cho menu trong màn chơi và menu Home
 * (user 2026-11-22: "menu có thêm nút reset progress để chơi lại từ đầu level 1").
 */
export function wipeProgress() {
  try {
    platform.storage.setItem("pf_progress", "1");
    platform.storage.setItem("pf_current", "1");
    [
      "pf_twin_intro", "pf_rock_intro", // one-time intros explain themselves again
      // Starting over means a FRESH WALLET AND EMPTY BOOSTERS (user 2026-08-02). Carrying
      // a full run's gold and boosters back to level 1 would trivialise the early levels,
      // and boosters would sit unlocked long before the levels that are meant to grant them.
      "pf_gold", "pf_boost_gifted", "pf_boost_counts",
      "pf_rewarded", // per-level first-clear payouts, so the gold can be earned again
      "pf_speed", "pf_tut_speed", // hamster: về lại x1 và xem lại tutorial x2 ở L1
      // XOÁ TOÀN BỘ (user 2026-11-24: "restart from level 1… chưa xóa toàn bộ process của user,
      // user vẫn còn coin và booster"): cả sự kiện Cỏ 4 lá, thử thách hằng ngày, quà đăng nhập,
      // cờ intro socola, và TIM về đầy như người mới. Chỉ giữ cài đặt (ngôn ngữ, nhạc, âm thanh)
      // và mã thiết bị / nhóm thử nghiệm.
      "pf_event_rocks", "pf_event_claimed",
      "pf_daily_idx", "pf_daily_day", "pf_daily_run", "pf_daily_done",
      "pf_login",
      "pf_choco_intro", "pf_freeselect",
      "pf_lives", "pf_lives_next", "pf_grace_until",
    ].forEach((k) => platform.storage.removeItem(k));
  } catch { /* storage unavailable — nothing to reset */ }
}
const _aspect =
  typeof window !== "undefined" && window.innerWidth > 0
    ? window.innerHeight / window.innerWidth
    : 854 / 480;
export const GAME_H = Math.round(GAME_W * Math.min(Math.max(_aspect, 1.6), 2.3));

// A node on the "Line" (the track around the grid).
interface TrackNode {
  x: number;
  y: number;
}

// Precomputed board dimensions (depend only on the grid size).
interface BoardMetrics {
  frameW: number;
  frameH: number;
  ringW: number;
  ringH: number;
}

interface ChestView {
  chest: Chest; // chest.count = seats still shown (decremented when a critter boards)
  container: Phaser.GameObjects.Container;
  countText: Phaser.GameObjects.Text;
  carImg: Phaser.GameObjects.Image; // the pre-coloured car sprite (rotated to follow the road)
  inFlight: number; // critters dispatched to this car but not yet aboard (gates over-collecting)
  left?: boolean; // car has driven off (guard against double-finish)
  waiting?: boolean; // parked at route's end, waiting for its last runners → they rush in
  group?: ChestView[]; // linked car group (2=twin, 3=triple, …): always launches / drives / parks / leaves together, in this order. Undefined = solo.
  launchAt?: number; // don't spawn onto the track before this time (lets the launch hop play)
  armAt?: number; // auto-relaunch telegraph started at (this.time.now); car bobs to signal it's about to hop out
  armTweens?: Phaser.Tweens.Tween[]; // the telegraph bob/pulse tweens (stopped on launch/disarm)
  armFx?: Phaser.GameObjects.GameObject[]; // extra telegraph objects (up-arrow, ring) destroyed on disarm
  qMark?: Phaser.GameObjects.Text; // the "?" cover of a BURIED car (destroyed on reveal)
  traySlot?: number; // TRAY mode: the bay this car is RESERVED in while it darts out to collect (returns here; freed only when it leaves empty)
  seqOut?: number; // boardSeq when this trip left its bay — the futility proof needs an unchanged board
  futileAtSeq?: number; // slam: last full trip ate NOTHING while the board sat at this seq → until the board changes this car provably has no move, whatever the ray model says
}

// A chest currently travelling on the Line.
interface ActiveChest {
  view: ChestView;
  pos: number; // fractional index along the track ring
  lastNode: number;
  steps: number; // nodes entered since it started this trip
  lastShot: number; // timestamp (ms) of the last shot
  heading?: number; // smoothed travel angle (rad) — lerped so corners look fluid
  approaching?: boolean; // fresh from the queue: drive faster until the first pickup
  parkPending?: boolean; // route finished; holding still until its runners board, then park
  finishing?: boolean; // route finished but still driving a bit while last runners board
  entering?: boolean; // gliding from its bay/lineup onto the track entrance (don't drive yet)
}

// A collected critter running (with shuffling legs) to board its car.
interface Runner {
  node: Phaser.GameObjects.Container; // the critter tile, now running
  body: Phaser.GameObjects.Image; // the critter body sprite (bobbed independently of legs)
  car: ChestView; // the car it is boarding (view persists across park/relaunch)
  spd: number;
  // Legs are Images off ONE shared texture (not per-runner Graphics): same texture =
  // one batch, where a Graphics each would break the batch twice per runner.
  legL: Phaser.GameObjects.Image;
  legR: Phaser.GameObjects.Image;
  phase: number;
  born: number; // this.time.now at spawn — drives the little launch crouch
  side: number; // -1..1: which way this one bows out of the straight line to the car
  lastSwing?: number; // sign of the last leg swing (for footfall dust)
  tx: number; // last known car position (car keeps moving / may leave)
  ty: number;
  nice?: boolean; // rare "Nice!" slime: fills a car's last seat, grows bigger, pops a banner
}

// HỘP SOCOLA đang nằm trên bàn. `def` là dữ liệu level (đã sao chép sâu trong makeLevel), nên
// đếm ngược thẳng vào `def.count` là an toàn — chơi lại level sẽ dựng lại từ designed.json.
interface LiveBox {
  def: ChocoBox;
  cells: number[]; // mọi board index nó phủ (n² ô)
  cont: Phaser.GameObjects.Container;
  num: Phaser.GameObjects.Text; // con số trên mặt đồng hồ
  broken: boolean;
}

// HỘP SOCOLA — bán kính mặt đồng hồ, tính bằng TỈ LỆ của cạnh hộp. Có sàn theo cỡ Ô BÀN CỜ
// (cạnh hộp = n ô, nên 0.62/n) vì nếu để thuần theo cạnh thì hộp 3×3 sẽ mang con số bé hơn hộp
// 5×5 — mà con số là thứ dễ đọc nhất trên hộp, không được co theo cỡ hộp.
// Mặt kem NƯỚNG vào texture còn con SỐ là Text thật, hai bên phải dùng chung công thức này.
const CHOCO_DIAL = (n: number) => Math.max(0.16, 0.62 / n);
// Chiều cao MẶT TRƯỚC của hộp socola, tính theo MỘT Ô khuôn (không phải theo cạnh hộp).
// Cả tấm là MỘT khối nổi: nắp phủ đúng n² ô, mặt trước thò xuống dưới → hộp đứng hẳn lên khỏi
// bàn thay vì nằm bẹt (user 2026-08-14, kèm ảnh mẫu). Neo vào ô chứ không vào cạnh hộp, nếu
// không hộp 8×8 sẽ có mặt trước dày hơn một ô rưỡi và đè mất cả hàng slime bên dưới.
// 0.55 sâu hơn mặt trước của ô bàn cờ (VOXEL_BODY 0.34) một chút, để khối to đọc ra là cái thùng.
const CHOCO_FRONT = 0.55;

const SLOT_COUNT = 5;
// DESIGN sizes for the bottom cluster (bays → queue → boosters). The BOARD is fixed on
// every device, so when a screen is too short for the cluster at full size the cluster
// SCALES DOWN as one unit (user 2026-08-02) rather than losing rows or pushing the
// booster row off-screen. Live values are this.slotSize / this.chestSize / this.invGap*.
const SLOT_SIZE = 49; // waiting bay size — giảm 10% (54→49) để queue nhích lên (user 2026-08-02)
const INV_GAP_X = 30; // queue column gap at scale 1
const INV_GAP_Y = 16; // queue row gap at scale 1
const CLUSTER_MIN_SCALE = 0.6; // never shrink the cluster past this — cars stay tappable

// Red pulsing rings around every bay once all of them are full. OFF since 2026-08-08
// (user: "bỏ nhấp nháy alert khi 5 xe đầy nhé") — the bays being full is already visible,
// and a permanent flashing alarm reads as an error state rather than as information.
// Flip to true to bring them back; see startSlotWarning().
const SLOT_WARNING_RINGS = false;
// How much to blow up a keycap tile texture so the CAP fills its cell. The PNG is 128px
// but the cap only spans x=15..113 of it (~77%) — the rest is transparent margin plus a
// drop shadow on the RIGHT side only. 1/0.766 = 1.306, which is where the old 1.3 came from.
//
// 1.3 lands 0.4% SHORT (cap = 0.996 cell), so neighbouring caps don't quite touch. The board
// panel shows through that hairline, antialiasing widens it, and each cap's own dark bevel
// edge sits right beside it — together a faint seam, obvious only between LIGHT tiles
// (white / pink / beige) where the contrast is large.
//
// ⚠ NOT the drop shadow. 749f198 already stripped that from all 19 PNGs, and measuring the
// seam with vs without it moves the number by ~4 (134 vs 129) — the shadow was never the
// cause. Don't go hunting it again.
//
// ⚠ WIDENING TO CLOSE THE SEAM HAS BEEN TRIED TWICE AND REJECTED TWICE: 4407671 went to 1.41
// and 749f198 put it back (user 2026-08-03); 1.38 was tried and reverted again 2026-08-04.
// Measured on the real board tone (0xdccfb4 ≈ 207) against a white tile, darkest pixel:
//     ×1.30 → 134    ×1.34 → 165    ×1.38 → 184    ×1.42 → 198
// Widening does erase the seam — but that seam is what SEPARATES one keycap from the next. At
// 1.38 a run of same-colour tiles merges into one slab, and this is a puzzle where reading how
// many tiles of a colour remain matters. The seam is the bevel doing its job, not a defect.
const TILE_CAP_FIT = 1.3;
// Ô bàn cờ vẽ bằng khối kẹo nổi (voxelCube) thay vì nạp PNG. Đặt false để quay lại bộ
// tile-<id>.png trong public/art/slime/.
const VOXEL_TILES = true;
// Ô bàn cờ dùng khối của HỘP SOCOLA thay cho drawVoxelCube. Tắt = về bản voxel cũ.
const CHOCO_STYLE_TILES = true;
// Kiểu ô bàn cờ: "bead" = hạt nhựa bóng (ảnh mẫu user 2026-08-14) · "block" = khối 2.5D của
// hộp socola · "" = voxel cũ. Đổi một chữ là đổi cả bàn.
const TILE_STYLE: "bead" | "block" | "" = "bead";
// Do day THAN o (mat truoc). 0.2 = look "puffy" goc cua playbook, cao hon = khoi day hon.
const VOXEL_BODY = 0.34;
// Fixed car size — the SAME on every level (independent of the grid's cell size,
// which changes with the level's rows/cols). ~30% bigger than the old sizing.
const CAR_SIZE = 55;
// Slime (board-tile) shrink factor — áp cho MỌI loại board & mọi kích thước, để grid nhỏ lại
// một chút → khoảng hở giữa grid và đường ray rộng hơn (user 2026-08-02: giảm slime 3%).
const SLIME_SCALE = 0.94; // giảm slime thêm 3% (0.97→0.94) → board nhỏ hơn, mọi kích thước (user 2026-08-02)
// Xe TRÊN RAY nhỏ 10% (user 2026-08-02). Dùng chung cho lúc lên ray VÀ lúc pop khi ăn slime,
// để cú pop luôn quay về đúng kích thước ray (tránh "lúc lớn lúc bé").
const RAY_CAR_SCALE = 0.9;
const TRACK_STEP = 16; // px between adjacent track nodes (uniform spacing)
const MAX_ON_TRACK = 5; // hard cap on cars travelling the ray at the same time
// AUTO-DRIVE (user 2026-07-24): cars self-manage so the player taps far less.
//  1) a car that finishes its lap KEEPS circling while it can still collect more of
//     its colour; it only retires to a waiting bay once nothing is left to grab.
//  2) a parked car auto-hops back onto the ray when there's collectable work for its
//     colour and no other car of that colour is already handling it (track cap still 5).
// Set to false to ROLL BACK to the old "park at end of every lap, tap to relaunch".
// DISABLED 2026-07-25 (user): auto-drive made the win-rate landscape binary/untunable and
// broke level-difficulty design — reverted to manual. Flip back to true to re-enable
// (all the auto-drive code below stays behind this flag). See [[auto-drive-mechanic]].
const AUTO_CIRCLE = false;
// TRAY BATCH mode (user 2026-07-26): the redesign of TRAY levels. Instead of each bay car
// auto-firing the instant its colour is reachable, staged cars sit STILL in the bays; the
// player presses a GO button to launch the WHOLE batch (every bay car) at once. The batch
// circles the ray as ONE squad — it keeps looping as long as ANY member can still collect
// (so one car peeling an outer ring surfaces a teammate's colour → the batch chains). When
// no member can collect anymore (fixed point), emptied cars leave and still-blocked cars
// return to their reserved bays for the next batch. Bays are LOCKED while a batch runs.
// This is MORE deterministic than the old auto-fire tray → an accurate win-rate gauge.
// Set false to roll back to the old auto-fire tray (autoRelaunchBays handles that path).
const TRAY_BATCH = true;
// TRAY_BATCH: how long the whole batch must go with ZERO collection (no member firing)
// before it's judged "done" and all still-blocked cars park back to their bays together.
// Long enough to bridge a productive car's travel gap between slime clusters (so it doesn't
// end mid-run), short enough that the end-of-batch idle circling stays brief.
const BATCH_END_GRACE = 1600;
// A parked car that becomes free to hop back onto the ray first BOBS in place for
// this long (a visible "get ready, I'm about to jump out" tell) before it launches,
// so the auto-relaunch never surprises the player. Set small to make it snappier.
const AUTO_RELAUNCH_TELEGRAPH_MS = 520;
const SPEED = 15.6; // track nodes per second (car travel speed — slam: reverted to pre-bump slower speed, user 2026-07-28)
const MIN_GAP = 5; // min spacing between cars, in nodes (bigger cars need more room)
const TWIN_SPAWN_GAP = 5; // nodes between a twin pair on the ray (snug but the rope still shows)
// XE "?" chỉ xuất hiện từ level này trở đi (user 2026-08-15) — xem chỗ gỡ cờ trong startLevel.
const BURIED_FROM_LEVEL = 10;
const BELT_SPEED = 6; // Line belt cleats: nodes per second
const SHOT_COOLDOWN = 10; // ms between pickups — slam: near frame-rate cap (~1 slime/frame @60fps)

// CƠ CHẾ THU Ô — kiểu "NHẢY RỒI BIẾN MẤT" (user 2026-08-18, kèm video mẫu
// Manythings/IMG_6604.MP4): bắn trúng ô thì KHÔNG sinh slime chạy về xe, mà chính ô đó nhấc lên
// một chút rồi tan đi tại chỗ.
//
// ⚠ ĐÂY LÀ CƠ CHẾ MẶC ĐỊNH TỪ 2026-08-18 (user: "để chế độ này là default, còn chế độ cũ
// inactive"). Kiểu cũ — slime mọc chân chạy về xe — vẫn còn nguyên trong mã và gọi lại được
// bằng `?hop=0`, giữ để đối chiếu chứ không còn ai gặp khi chơi bình thường.
let HOP_COLLECT = true;
// Số đo lại bằng cách bám MỘT ĐIỂM ẢNH qua cả 27 khung của video (user 2026-08-18: "hơi nhanh,
// chậm hơn 1 chút như video"). Ô xanh đặc tới khung 13, LOÉ TRẮNG đúng khung 14, rồi nhạt dần
// tới khung 21 — tức 7 khung ở 30fps = ~233ms cho cả cú biến mất.
// ⚠ Lần đầu tôi đọc là 35-70ms và sai: đọc từ ảnh phóng to thô nên nhìn hụt mất đoạn nhạt dần.
const HOP_UP_MS = 160;   // chặng nhấc lên
const HOP_OUT_MS = 200;  // chặng thu nhỏ và tan
const HOP_RISE = 0.34;   // nhấc lên bao nhiêu, tính theo CẠNH Ô
const BULLET_LEN_RATIO = 0.30; // đạn dài bằng bấy nhiêu lần khoảng cách xe->ô (có chặn hai đầu)
const BULLET_LEN_MIN = 0.7;    // ngắn nhất, theo CẠNH Ô — bắn sát vẫn phải thấy được viên đạn
const BULLET_LEN_MAX = 1.9;    // dài nhất, theo CẠNH Ô — quá cái này là thành vệt vắt ngang bàn
const BULLET_SPEED = 1.6;      // px mỗi ms — tốc độ cố định, không phải thời lượng cố định
const BULLET_STAGGER_MS = 55;  // hai viên cùng một nhịp lệch nhau bấy nhiêu, cho đọc ra hai cú
const BULLET_STOP_CELLS = 2.4; // MŨI đạn dừng cách tâm ô bấy nhiêu cạnh ô, khỏi che cú nhảy
// CẤU HÌNH coin thưởng MỖI ván thắng (user 2026-08-01, theo video mẫu "+40" — mọi ván
// thắng đều +40, không chỉ first-clear).
const WIN_GOLD = 40;
// Critter "run to the car" animation: sets off, accelerates to catch the moving car, then
// EASES OFF over the last stretch. Slowing the whole run down flat (tried 2026-08-02) broke
// the read: by the time a slime arrived the car had driven on, so the player could no longer
// tell which car had grabbed what. Sprinting far and braking near keeps the grab instant AND
// gives the landing a beat (user's call: "xe ở xa cho bay nhanh, gần thì chậm lại").
// Any speed must comfortably exceed the car's own ~250 px/s or slimes trail behind forever
// and the car sits waiting — keep even the NEAR figure above ~450.
// ⚠ A typical trip is only ~200px, and at the old 1100 px/s² a slime never got anywhere
// near its 950 cap — it spent the whole run accelerating and topped out around 740. The cap
// was decorative, and raising it changed nothing. What actually governs the feel is how fast
// it LEAVES: hence a high launch speed and a steep ramp, which is also what makes the brake
// below have something to bite on.
const RUN_START = 620;
const RUN_ACCEL = 2600;
const RUN_MAX_FAR = 950; // cruise, reached on longer trips across a big board
const RUN_MAX_NEAR = 620; // eased-off approach speed right at the car
// How close (px, screen space) the braking starts. ~5 slime-lengths as drawn: a running
// slime renders ~25px, and runners are size-compensated to look the same on every board,
// so this stays a plain pixel distance rather than a multiple of the cell.
const RUN_BRAKE_RADIUS = 130;
const RUN_BRAKE = 1800; // px/s² shed on approach
// The gait was tuned against this speed, so leg churn, stride, bob and lean are measured
// against it rather than against the current cap. Measuring against the cap would keep the
// legs pumping at full tilt however slow the body actually moves — a moonwalk. Because the
// gait reads r.spd, it eases off by itself as the slime brakes.
const GAIT_REF = 950;
// When this many running critters are already in flight (eating fast), further pickups collect
// INSTANTLY (no runner, no beam) with a light pop — caps object churn so rapid eating stays cool.
const RUNNER_CAP = 9;
// Direction the car sprite art faces, in radians (0 = right/East). Tune if the
// car points the wrong way as it drives: right=0, up=-PI/2, left=PI, down=PI/2.
const CAR_ART_FACING = Math.PI / 2; // car art faces UP (face at top); +90° so the face leads travel

// Buried "?" car cover: a SOLID light-blue silhouette (setTintFill) that HIDES the real
// colour entirely — every buried car looks the same until it's revealed (user 2026-07-25:
// "cho k nhìn thấy màu gì luôn, default xanh nhạt cho tất cả").
const BURIED_TINT = 0xa9d0f0;
// Skin for permanent hard-rock walls. Mechanic is unchanged — the wall is still an
// unbreakable, sight-blocking HARD_ROCK; this only picks its texture. The smooth tan
// "rock-soft" reads cleaner than the grey rock against the grey slime field.
//   "rock-soft" (tan, smooth) · "rock-hard" (grey) · "rock-soft-cracked" (grey, cracked)
const WALL_TEXTURE = "rock-hard";

// Draw-order layers: background < road < grid tiles < twin-rope < cars < runners.
const DEPTH_BG = -100;
const DEPTH_ROAD = -50;
// Board tiles sit at the default depth 0. The twin rope must sit ABOVE them (so it
// shows when it stretches across the grid) but BELOW the cars' seat numbers (so it
// never covers them). Cars in turn stay below the runners (5) so a slime still hops
// visibly ON TOP of the car as it boards.
const DEPTH_CAR = 2; // every car container (lineup); track cars raise to DEPTH_RUNNER+5
// twin/group rope: ABOVE the cars so it's visible even between ADJACENT cars in the
// lineup (where a below-car rope hid behind them). It anchors on each car's facing EDGE
// and runs STRAIGHT through the gap, so it stays clear of the centred seat numbers.
const DEPTH_TWINLINK = 11;
const DEPTH_RUNNER = 5;

// Boosters unlock one-by-one as the player climbs. The first time you reach a
// booster's unlock level you're GIFTED one free (with a tutorial). After that,
// buy more with gold at `cost`. Before its unlock level, the button is disabled.
interface BoosterDef {
  key: string; // inventory / save key
  img: string; // texture key
  label: string; // button label (English)
  cost: number; // gold to buy another once you own none
  unlock: number; // level it first appears at
  title: string; // tutorial title
  desc: string; // tutorial body (English)
}
const BOOSTERS: BoosterDef[] = [
  {
    key: "add", img: "booster-add", label: "Add", cost: 150, unlock: 6,
    title: "New Booster: Add!",
    desc: "Adds an extra waiting bay, so one more car can park at a time.",
  },
  {
    key: "hand", img: "booster-hand", label: "Grab", cost: 250, unlock: 11,
    title: "New Booster: Grab!",
    desc: "Instantly send out ANY car from the queue — skip the front-only rule.",
  },
  {
    key: "refresh", img: "booster-refresh", label: "Shuffle", cost: 300, unlock: 17, // L17 (user 2026-11-24: "booster shuffle chuyển sang level 17"; trước L16)
    title: "New Booster: Shuffle!",
    desc: "Re-rolls the colors of the queued cars, bringing up a color you need.",
  },
  {
    key: "magnet", img: "booster-magnet", label: "Magnet", cost: 300, unlock: 21,
    title: "New Booster: Magnet!",
    desc: "Tap a slime and a VIP car reels in the whole connected cluster of that color.",
  },
];
const FREE_GIFT = 2; // free copies granted the first time you reach a booster's unlock level

// ---- MỐC MỞ KHOÁ TÍNH NĂNG (thanh tiến độ ở màn thắng, theo game mẫu Marble Sort) ----
// User 2026-08-19 chốt ĐÚNG NĂM mốc: Add booster · level super hard đầu tiên · Thử Thách Ngày ·
// slime đá · socola. Grab/Shuffle/Magnet và Cỏ May Mắn CỐ TÌNH không có rung — chúng vẫn mở
// khoá và vẫn có popup hướng dẫn như cũ, chỉ là không được thanh này đếm ngược tới.
//
// ⚠ KHÔNG viết cứng mốc nào cả — mọi con số đều lấy từ nơi ĐỊNH NGHĨA nó (BOOSTERS.unlock,
// DAILY_UNLOCK_LEVEL, levelDifficulty, và với đá/socola là chính dữ liệu bàn). Bảng thứ hai
// chép tay là thứ sẽ âm thầm cũ đi: đợt phương án C vừa gỡ hết đá & socola khỏi L2-34, một hằng
// số "đá mở ở L23" sẽ nói dối ngay từ hôm đó.
interface UnlockDef {
  level: number; // level đầu tiên có nó
  name: string; // CHỈ để đọc code — màn thắng hiện ICON chứ không hiện tên
  img?: string; // texture key; thiếu thì rơi về emoji
  emoji?: string;
  caption?: string; // chữ nhỏ DƯỚI icon, khi một mình cái hình chưa nói hết
  labelKey?: string; // nhãn góc trái; mặc định "tính năng mới sắp mở"
}

// Level đầu tiên có SLIME ĐÁ / SOCOLA / nhãn SUPER HARD, dò thẳng từ bàn thật (đã qua ánh xạ
// phương án C). Quét một lần rồi nhớ; chỉ đọc board của vài chục level đã nằm sẵn trong bộ nhớ.
type FirstOf = { rock: number | null; choco: number | null; superHard: number | null };
let _contentFirst: FirstOf | null = null;
function firstContentLevels(): FirstOf {
  if (_contentFirst) return _contentFirst;
  const out: FirstOf = { rock: null, choco: null, superHard: null };
  const done = () => out.rock !== null && out.choco !== null && out.superHard !== null;
  for (let n = 2; n <= 150 && !done(); n++) {
    if (out.superHard === null && levelDifficulty(n) === "superhard") out.superHard = n;
    const L = DESIGNED_LEVELS[planCLevel(n) ?? n] ?? DESIGNED_LEVELS[n];
    if (!L) continue;
    if (out.rock === null && (L.board ?? []).some((v) => v >= HARD_ROCK)) out.rock = n;
    if (out.choco === null && (L.boxes?.length ?? 0) > 0) out.choco = n;
  }
  _contentFirst = out;
  return out;
}

function unlockLadder(): UnlockDef[] {
  const c = firstContentLevels();
  const add = BOOSTERS.find((b) => b.key === "add");
  // Thử thách hằng ngày đang ẨN ở Home (user 2026-11-24) → không quảng cáo nó trên thanh mở khoá.
  const list: UnlockDef[] = crumbLevel(1) ? [] : [{ level: DAILY_UNLOCK_LEVEL, name: "Daily Challenge", img: "daily-icon" }];
  if (add) list.push({ level: add.unlock, name: add.label, img: add.img });
  // 🔥 chứ không phải 💀 (user 2026-08-19): cùng ký hiệu với nhãn HARD trong game nên người chơi đọc
  // ra ngay là "level khó", và thanh chỉ bao giờ hiện mốc super hard nên không lẫn với tier hard.
  // Riêng mốc này có chữ dưới icon (user 2026-08-19): 🔥 một mình chỉ nói "khó", không nói khó
  // tới mức nào. "HARD" giữ tiếng Anh ở cả hai ngôn ngữ, y như nhãn tier trong game.
  if (c.superHard !== null)
    list.push({
      level: c.superHard, name: "level super hard", emoji: "🔥", caption: "HARD",
      labelKey: "unlockNextHard", // mốc này không phải "tính năng mới" — nó là một bàn khó
    });
  // Ô đá dùng chính texture ô đá trong bàn (makeRockTile dựng sẵn ở create, mọi level đều có).
  // HAMSTER (user 2026-11-24: "bỏ các obstacle k còn phù hợp nữa như board có 2 lớp màu trên và
  // dưới, hard rock"): game hamster không có đá/socola → không quảng cáo chúng trên thanh mở khoá.
  const hamster = !!crumbLevel(1);
  if (!hamster && c.rock !== null) list.push({ level: c.rock, name: "slime đá", img: WALL_TEXTURE, emoji: "🪨" });
  if (!hamster && c.choco !== null) list.push({ level: c.choco, name: "socola", emoji: "🍫" });
  return list.sort((a, b) => a.level - b.level);
}

// Mốc kế tiếp tính theo TIẾN ĐỘ (level sắp chơi), không theo level vừa thắng — chơi lại
// level cũ thì thanh phải đứng yên ở chỗ thật, chứ không tụt về.
//   >= chứ không phải >: thắng L5 xong tiến độ là 6, và Add mở NGAY ở L6, nên màn thắng L5
//   phải khoe Add đã đầy thanh ("mở ở level sau"), không nhảy sang mốc L11.
function nextUnlockAt(progress: number): { us: UnlockDef[]; from: number; span: number } | null {
  const ladder = unlockLadder();
  const idx = ladder.findIndex((u) => u.level >= progress);
  if (idx < 0) return null; // đã mở hết — không hiện thanh nữa
  const level = ladder[idx].level;
  const us = ladder.filter((u) => u.level === level); // nhiều thứ cùng mở một level → gộp
  const prev = ladder.filter((u) => u.level < level).pop();
  const from = prev ? prev.level : 1;
  return { us, from, span: Math.max(1, level - from) };
}

// Hoạt cảnh chuyển màn sau ván thắng. Trước là 1500ms, và chú thích ngay cạnh đã tự nhận
// "level build đồng bộ nên có sẵn ngay" — tức chữ "Loading..." đó là GIẢ, màn kế đã sẵn sàng
// từ đầu. Rút còn 600ms (user 2026-08-13): đủ để hoạt cảnh đọc được mà không bắt chờ không.
const TRANSITION_MS = 600;

// Textures for obstacle tiles + special cars; placeholder-drawn until real PNGs exist.
const OBSTACLE_ART_KEYS = ["rock-hard", "rock-soft", "rock-soft-cracked", "wood", "car-hammer", "car-wood"];

export class GameScene extends Phaser.Scene {
  private level!: Level;
  private levelNum = 1;
  private cell = 0;
  // The cell size a STANDARD 25×25 board would get in this layout. On big "picture"
  // boards this.cell shrinks to fit, but runners (critters sprinting to the car) are
  // scaled to stdCell so they stay the SAME size as on a 25×25 level.
  private stdCell = 0;
  private chestSize = 48;
  private gridX = 0; // top-left of the grid area
  private gridY = 0;

  // keys[r*cols+c] = the key display object, or null once collected
  private keys: (Phaser.GameObjects.Container | null)[] = [];
  private keysRemaining = 0;
  // ---- HAMSTER mode (user 2026-11-22) -------------------------------------------------------
  // Level có ảnh mịn trong src/levels/crumb.json chơi bằng HAMSTER thay cho xe: bấm khối ở ô chờ
  // → hamster cùng màu lần lượt ra khỏi nhà, theo làn quanh tranh tới mẩu bánh gần nhất, khuân
  // về. Hàng chờ, ô chờ (khoá ô), khối đôi/ba, booster, HUD, modal… giữ NGUYÊN như bản xe.
  // Level không có ảnh mịn vẫn chạy bản xe.
  private crumb?: CrumbBoard;
  private crumbView?: CrumbView;
  private fleet?: HamsterFleet<ChestView>;
  /** Khối đang "ra đường" (đang gửi hamster) — tương đương xe đang chạy trên ray. */
  private fetching = new Set<ChestView>();
  /** Mặt khay (màn hình) — để đo hamster có đi ra ngoài khay không. */
  private trayRect?: { x: number; y: number; w: number; h: number };
  private fetchState = new Map<ChestView, { timer: number; noTargetSince: number }>();
  // Cells whose slime is still a hidden "?" (real colour unknown to the player, in
  // level.hidden). Untargetable until a 4-neighbour opens, then revealed.
  private hiddenSet = new Set<number>();
  // HỘP SOCOLA còn đóng. `boxAt` là tra cứu ô → hộp: mọi chỗ hỏi "ô này có ăn/ngắm được không"
  // đều phải hỏi nó, y như hiddenSet. Ô dưới hộp vẫn CHẶN TIA (keys[] trỏ vào container hộp)
  // nhưng KHÔNG BAO GIỜ là mục tiêu, kể cả khi màu trùng xe.
  private boxes: LiveBox[] = [];
  private boxAt = new Map<number, LiveBox>();

  private track: TrackNode[] = [];
  private startIndex = 0;

  private active: ActiveChest[] = [];
  private pending: ChestView[] = []; // chests waiting to enter the Line
  // zone 3: one vertical queue per column; only the front (top) chest is clickable
  private invColumns: ChestView[][] = [];
  private invTop = 0;
  private invStartX = 0;
  private invGapX = INV_GAP_X;
  private invGapY = INV_GAP_Y;
  private slotSize = SLOT_SIZE; // live bay size (SLOT_SIZE, scaled down on short screens)
  private invVisRows = 2; // inventory rows shown before the mask clips (flexes to fit ≤40%)
  private invPeek = 0; // px of the next (partly-hidden) row the mask reveals
  private invMask?: Phaser.Display.Masks.GeometryMask;
  private invMaskG?: Phaser.GameObjects.Graphics;
  private invMaskBottom = 0; // y below which a queue car is clipped/hidden by the inventory viewport
  private slots: (ChestView | null)[] = [];
  // TRAY mode (level.tray): one-way bays — clicking a queue car stages it into the next
  // empty bay (never straight to the ray), and bay cars AUTO-launch when their colour is
  // reachable (no manual relaunch / juggle). Set per level in create().
  private trayMode = false;
  // SLAM (lock) mode (level.slam): built ON TOP of the tray bay system. Bays AUTO-FILL from
  // the queue; the player TAPS a bay car to send it onto the ray, which LOCKS (reserves) its
  // bay (traySlot) — the car keeps its progress and returns to that bay if it can't fill, or
  // frees the bay when it fills and leaves. Multiple cars run at once. No auto-launch, no GO
  // batch. Lose = deadlock (no bay car can collect + no fresh car can enter).
  private slamMode = false;
  // Playtest telemetry (slam): record the player's launch decisions + bay pressure + result so real
  // play can be compared to the model / difficulty tools. Dumped as [HOPLOG] JSON to the console and
  // accumulated in localStorage("hopin_playlog"). In the browser console: hopLog() to dump, hopLogClear().
  private playLog: { ev: string; [k: string]: unknown }[] = [];
  private playStart = 0;
  private levelSig = "";
  private peakUsed = 0;
  // Booster nào đã tiêu trong LƯỢT này, đếm theo key ("add"/"hand"/"refresh"/"magnet").
  private boosterUse: Record<string, number> = {};
  // Số lần Revive trong lượt này. Cũng là thứ vá một lỗi ĐO: `lose()` gửi dòng "lose" TRƯỚC
  // khi hiện nút Revive, nên ai revive rồi thắng sẽ đẻ ra hai dòng (một thua, một thắng) cho
  // cùng một lượt — bảng winrate đếm dư số thua. Không dời chỗ gửi được: người bỏ ngang sau
  // màn thua thì phải còn dòng đó, nếu không thì mất luôn ván khó nhất.
  private reviveCount = 0;
  // Mã ngẫu nhiên cho mỗi LƯỢT chơi: mọi dòng của cùng một lượt (kể cả các dòng thua trước
  // khi revive) mang cùng mã, nên lúc phân tích gộp lại được — dòng cuối cùng mới là kết quả.
  private runId = "";
  // TRAY_BATCH: a batch (the whole set of bay cars) is currently out circling the ray.
  // While true the bays are locked (no staging) and the GO button is disabled; flips back
  // to false once every batch car has left the ray (leaving or returning to its bay).
  private batchRunning = false;
  private goBtn?: Phaser.GameObjects.Container; // the "GO" button that launches the batch
  private goBtnBg?: Phaser.GameObjects.Image | Phaser.GameObjects.Rectangle;
  private goBtnEnabled = false; // cached enabled state so we only restyle on change
  private batchLastProgress = 0; // this.time.now of the last collection by any batch car (stale-timer)
  private audioCtx?: AudioContext; // lazily created for synthesized SFX (pop)
  private slotXs: number[] = [];
  private slotY = 0;
  private slotCount = SLOT_COUNT; // grows when the "Add" booster is used
  private slotTiles: Phaser.GameObjects.Image[] = []; // the bay sprites (re-laid on Add)
  private slotLocks: Phaser.GameObjects.Image[] = []; // SLAM: dimmed "reserved car" shown on a bay whose car is out
  // SLAM idle nudge (user 2026-07-31): if the player hasn't launched/relaunched for a while
  // and a waiting car COULD still collect, gently pulse a "tap me" marker on it.
  private idleSince = 0; // this.time.now of the last player launch/relaunch (0 = not yet armed)
  private idleNudges = new Map<ChestView, Phaser.GameObjects.GameObject[]>();
  private readonly IDLE_NUDGE_MS = 5000;
  private slotWarnActive = false; // waiting bays all full → flashing a warning
  private slotWarnG: Phaser.GameObjects.GameObject[] = []; // the pulsing warning rings
  private handMode = false; // "Hand" booster armed: next tap picks a queued car
  private magnetMode = false; // "Magnet" booster armed: next tap picks a slime colour
  private boosterCounts: Record<string, number> = {}; // owned count per booster key
  private boostBar?: Phaser.GameObjects.Container; // holds the booster buttons (rebuilt on change)
  private boostBarTop = 0; // y where the booster row is laid out
  private boostBarH = 0;
  private beltMarks?: Phaser.GameObjects.Graphics;
  private beltOffset = 0;
  private beltThickness = 0;
  private beltLeft = 0;
  private beltRight = 0;
  private beltTop = 0;
  private beltBottom = 0;
  private roadRadius = 0; // corner radius of the rounded road (track follows it)
  private trackKind: TrackKind = "square"; // road shape for the current level

  private runners: Runner[] = []; // critters running to board a car
  // ONE pooled GPU particle emitter for all collect sparkles (replaces N tweened circles/stars
  // per pickup — far lighter when eating fast). Colour set per burst via the tint callback.
  private sparkEmitter?: Phaser.GameObjects.Particles.ParticleEmitter;
  private dustEmitter?: Phaser.GameObjects.Particles.ParticleEmitter; // pooled footfall puffs
  private sparkColor = 0xffffff;

  // Level-1 tutorial: step 1 = tap a queued car; step 2 = tap the car that parked.
  private tutStep = 0;
  private tutObjs: Phaser.GameObjects.GameObject[] = [];
  private _tutPaused = false; // backing field — always write through `tutPaused` below
  /**
   * A tutorial or modal is up → freeze the game until the player acts.
   *
   * The setter doubles as the host's pause signal. CrazyGames decides when it may
   * interrupt with an ad purely from gameplayStart/Stop, so every modal that freezes
   * the board has to bracket it — miss one and an ad lands mid-turn. Nine places set
   * this flag; routing the signal through the flag itself means a tenth cannot forget.
   */
  private get tutPaused(): boolean {
    return this._tutPaused;
  }
  private set tutPaused(v: boolean) {
    if (v === this._tutPaused) return;
    this._tutPaused = v;
    if (v) platform.gameplayStop();
    else if (!this.won && !this.lost) platform.gameplayStart(); // don't "resume" a finished level
  }
  private tutHand?: Phaser.GameObjects.Text; // the bobbing 👆 (re-animated on a mis-tap)
  private tutHandY = 0; // the hand's resting Y (bob baseline)
  // Tutorial slam (sentinel 11-14): bước "bấm đâu cũng được để tiếp tục" — mats gọi hàm này
  // thay vì nudge (xem showTutHint). Reset trong clearTutHint.
  private tutDismissTap?: () => void;
  // STEP GUIDE (user 2026-07-30): optional setting (default OFF, localStorage "hopin_guide").
  // When ON, the game points at the recommended next move — tap this bay car / launch this queue
  // car — recomputed after every action until the level is won. Uses the greedy solver priority.
  private guideMode = false;
  private guideHand?: Phaser.GameObjects.Text;
  private guideRing?: Phaser.GameObjects.Arc;
  private guideKey = ""; // identity of the current suggestion (avoid re-tweening every frame)
  private guideAt = 0;   // last recompute time (throttle)
  private guidePlan: string[] | null = null; // the winning move sequence being replayed step by step
  private guidePlanWinning = false;          // plan came from a WINNING rollout (vs best-effort)
  private guidePlanNonce = 0;                // bumps every re-plan so a re-plan explores NEW seeds
  private tutBooster?: { list: BoosterDef[]; idx: number; key: string }; // active booster tutorial

  private signalCount?: Phaser.GameObjects.Text; // "N/5" on the start-signal's green light
  private signalPost?: Phaser.GameObjects.Container; // the whole start-signal (bounced when full)
  private carGroups: ChestView[][] = []; // linked car groups (2=twin, 3=triple, …)
  private twinLinkG?: Phaser.GameObjects.Graphics; // the holding-hands link, redrawn each frame

  private won = false;
  private lost = false; // waiting queue overflowed → game over
  // Lucky Clover: true once the player has lost/replayed the CURRENT level attempt,
  // so a later win counts as 1 rock (not a clean 2-rock First-Try win). Reset only
  // on a fresh entry from the map (create), NOT on the in-place Replay.
  private failedThisAttempt = false;

  private gold = 0; // player's currency (persists across levels + reloads)
  private goldText?: Phaser.GameObjects.Text;

  private startAt?: number; // level chosen on the picker (via scene.start("game", {level}))
  private missingSlime = new Set<number>(); // color ids whose slime-*.png is absent → drawn procedurally
  private missingArt = new Set<string>(); // obstacle / special-car texture keys with no PNG → placeholder

  constructor() {
    super("game");
  }

  // Level to boot into, passed from the level-select screen.
  init(data: { level?: number }) {
    this.startAt = data?.level;
  }

  // An "open" track (line / U / arch) is traversed once and the car parks at the
  // end; a loop (square / rect) is circled. Both non-looping shapes share logic.
  private get openTrack() {
    return this.trackKind === "line" || this.trackKind === "u" || this.trackKind === "arch";
  }

  preload() {
    // ẢNH GAME XE (xe, slime, ô gạch, đường đua, ô chờ cỏ, cột đèn, hero thắng/thua kiểu xe, chướng ngại):
    // bản BUILD bỏ hẳn khi mọi level là hamster (user 2026-11-24: "dọn đi rồi build lại"). Chế độ hamster
    // không vẽ chúng (bàn = CrumbView, khối = blockTexture, ô chờ = slot-simple, thắng/thua = pop-up
    // hamster); thiếu ô gạch / chướng ngại thì create() tự vẽ thay; trimTexture bỏ qua texture thiếu.
    // Bản DEV vẫn nạp đủ (trang /editor-xe, ?level=>100 còn chơi level xe).
    const CAR_ART = import.meta.env.DEV || CRUMB_LEVEL_COUNT < LEVEL_COUNT;
    if (CAR_ART) {
    this.load.image("background", "art/background.png");
    this.load.image("road-straight", "art/road-straight.png");
    this.load.image("road-corner", "art/road-corner.png");
    this.load.image("slot", "art/ocho.png"); // grass-framed dirt parking bay (waiting slot)
    this.load.image("start-signal", "art/start-signal.png"); // start marker at the car spawn
    this.load.image("victory", "art/victory.png"); // win-screen hero art
    // Queue-full (lose) hero art. The CROPPED copy: the original has "Clear conveyor and
    // open up slots to keep playing!" printed across the bottom, which is simply wrong —
    // Revive adds ONE bay and leaves the board alone. Cropping that band off keeps the
    // title and the five-full-bays picture (both accurate) and hands the wording to
    // tr("reviveDesc") below, where it can be corrected and translated. The uncropped
    // original is still in public/art/outofspace.png.
    this.load.image("out-of-space", "art/outofspace-cropped.png");
    }
    this.load.image("heart-icon", "art/heart.png?v=1"); // hearts panel art (shared with Home)
    // HAMSTER (level có ảnh mịn, src/levels/crumb.json): sheet đi bộ gốc (đổi màu lúc chạy,
    // hamsterTint.ts), mẩu bánh vụn để tint, nhà bánh mì.
    this.load.image(HAM_SRC, "art/hamster/ham-walk-src.png");
    this.load.image("ham-crumb", "art/hamster/crumb.png");
    this.load.image("ham-house", "art/hamster/house.png");
    preloadHamsterUI(this); // HAMSTER: ảnh menu / pop-up theo theme (src/game/hamsterUI.ts)
    if (CAR_ART) this.load.image("car-vip", "art/car-vip.png"); // golden/purple VIP car for the Magnet booster
    this.load.image("daily-icon", "art/hamster/ui/daily.png"); // icon mốc Thử Thách ở thanh sắp mở khoá
    for (const b of ["add", "hand", "refresh", "magnet"]) {
      this.load.image(`booster-${b}`, `art/hamster/ui/booster-${b}.png`); // chủ đề hamster (ChatGPT vẽ, 2026-11-22) — không còn hình xe
    }
    // Obstacle tiles + the special cars. Any of these with no PNG yet falls back to
    // a procedurally-drawn placeholder (detected in create(), see makePlaceholderTexture),
    // so obstacle levels are fully playable before the real art is dropped in.
    if (CAR_ART) for (const k of OBSTACLE_ART_KEYS) this.load.image(k, `art/${k}.png?v=2`); // ?v= cache-buster: bump when obstacle art (rock-hard, …) changes
    // A colour whose slime-*.png doesn't exist yet (e.g. the expanded palette 11-18)
    // is drawn procedurally in create() so its tiles still render.
    this.load.on("loaderror", (file: Phaser.Loader.File) => {
      if (file.key.startsWith("slime-")) this.missingSlime.add(parseInt(file.key.slice(6), 10));
      else this.missingArt.add(file.key);
    });
    if (CAR_ART) for (let i = 0; i < COLORS.length; i++) {
      this.load.image(`slime-${i}`, `art/slime-${i}.png`);
      this.load.image(`car-${i}`, `art/car-${i}.png`); // one pre-coloured car per color id
      // Glossy keycap board-tile art (public/art/slime/tile-<id>.png). If present it
      // REPLACES the procedural flat tile in create(); missing ones fall back to it.
      // ?v= cache-buster: bump when the tile PNGs change so browsers refetch (they cache by URL).
      this.load.image(`tile-${i}`, `art/slime/tile-${i}.png?v=11`); // v11: ovuong2.jpg + keo day mat truoc 21% (scripts/tint-ovuong.mjs BODY=0.21)
    }
    // XU VÀNG màn thắng (video mẫu IMG_6489). Art thật user sẽ gửi vào public/art/coin.png;
    // thiếu/hỏng → create() vẽ placeholder (makeCoinTexture).
    this.load.image("coin-art", "art/hamster/ui/coin.png"); // HAMSTER: xu vàng in mặt hamster (ChatGPT) thay xu mặt slime
    // XE 3D vàng cho hero màn thắng (car-complete, user 2026-08-01) — thiếu thì hero
    // rơi về xe car-2 thường trong showWinModal.
    this.load.image("car-complete", "art/hamster/ui/win-hero.png"); // HAMSTER: chú hamster nâng bánh thay xe vàng (giữ khoá cũ)
    this.load.image("lose-hero", "art/hamster/ui/lose-hero.png"); // HAMSTER: chú hamster mệt bên hàng ô chờ đầy
    this.load.image("bg-game", "art/hamster/ui/bg-game.jpg"); // nền mặt bàn gỗ
    // XU SAO cho pill ví góc trên-trái màn thắng (star.png, user 2026-08-01).
    this.load.image("star-icon", "art/star.png");
  }

  create() {
    // Leaving this scene by ANY route — Home, quit, out of hearts, a win that walks
    // away — ends gameplay for the host. Hooking shutdown once beats chasing the six
    // separate scene.start("select") calls and missing one.
    this.events.once("shutdown", () => platform.gameplayStop());

    // The canvas is DPR times bigger than the world; zoom the camera back so
    // code keeps working in 480x854 units while rendering at full resolution.
    const dpr = this.scale.gameSize.width / GAME_W;
    this.cameras.main.setZoom(dpr);
    this.cameras.main.centerOn(GAME_W / 2, GAME_H / 2);
    // The canvas only ever covers GAME_W x GAME_H. Anything outside it — the FIT
    // letterbox on screens outside the 1.6-2.3 aspect range, and the iOS status-bar /
    // home-indicator safe areas — shows the PAGE background, which was the Home screen's
    // green and read as a bare band above and below the play area (user 2026-08-02).
    // Paint both the camera and the page in the checkerboard's own base tone so those
    // bands blend into the tablecloth instead of framing it.
    // HAMSTER: camera KHÔNG tô nền — canvas trong suốt, nền là ảnh lớn của trang (xem main.ts).
    setPageBackgroundImage("art/hamster/ui/bg-desktop.jpg", 0xe0a764);
    this.gold = this.loadGold();
    // One-time wallet reset: everyone starts from a clean 0 (wipes leftover dev/test
    // gold once). After this, wins accumulate normally and the balance persists.
    try {
      if (platform.storage.getItem("pf_gold_reset") !== "1") {
        this.gold = 0;
        this.saveGold();
        platform.storage.setItem("pf_gold_reset", "1");
      }
    } catch {
      /* storage unavailable — just run with the in-memory balance */
    }
    this.boosterCounts = this.loadBoosterCounts();
    // Draw a placeholder slime for any colour that has no slime art yet (palette 11-18).
    for (const i of this.missingSlime) this.makeSlimeTexture(i);
    // FACELESS board tiles (user 2026-07-26): the PNG slimes have a baked-in face that
    // makes the "picture" noisy. Board cells now render as flat bevelled colour tiles
    // (no face) → clean mosaic; faces stay only on the cars/chests in the tray.
    // Keep the loaded keycap PNG if it arrived; otherwise draw the flat procedural tile.
    // A Vite dev-server 200-for-missing yields a tiny broken texture, so also regen when
    // the texture is absent or degenerate (width < 8).
    for (let i = 0; i < COLORS.length; i++) {
      // VOXEL: dựng ô ngay trong game từ MỘT màu phẳng (public/pixel-voxel-rendering).
      // Không cần file PNG, và ô luôn khớp palette.ts — đổi màu trong palette là ô đổi theo.
      // CHOCO_STYLE_TILES: ô bàn cờ vẽ bằng ĐÚNG khối của hộp socola (user 2026-08-14 chốt
      // "lấy cách vẽ khối socola làm chuẩn"). Tắt cờ này là quay lại drawVoxelCube như cũ.
      if (TILE_STYLE === "bead") { this.makeBeadTile(`tile-${i}`, COLORS[i]); continue; }
      if (TILE_STYLE === "block" && CHOCO_STYLE_TILES) { this.makeChocoStyleTile(`tile-${i}`, COLORS[i]); continue; }
      if (VOXEL_TILES) { this.makeVoxelTileTexture(`tile-${i}`, COLORS[i]); continue; }
      const t = this.textures.exists(`tile-${i}`) ? this.textures.get(`tile-${i}`) : null;
      const ok = t && t.getSourceImage() && (t.getSourceImage() as HTMLImageElement).width >= 8;
      if (!ok) this.makeTileTexture(`tile-${i}`, COLORS[i]);
    }
    this.makeTileTexture("tile-hidden", 0xeef3f8); // white blank for the "?" cover
    // Ô ĐÁ dựng tại chỗ, ĐÈ LÊN ảnh `art/rock-hard.png` vừa nạp — xem chú thích ở makeRockTile.
    // Đặt sau vòng sinh ô slime để hai loại chắc chắn cùng một khối.
    if (TILE_STYLE === "bead") this.makeRockTile(WALL_TEXTURE);
    // Placeholder art for obstacle / special-car textures. NOTE: Vite's dev server
    // returns 200 (index.html) for a missing PNG, so `loaderror` is unreliable —
    // instead detect a missing/broken texture directly and draw a placeholder.
    for (const k of OBSTACLE_ART_KEYS) {
      const tex = this.textures.get(k);
      const src =
        tex && tex.key !== "__MISSING"
          ? (tex.getSourceImage() as HTMLImageElement | HTMLCanvasElement | null)
          : null;
      const valid = !!src && src.width > 4 && src.height > 4;
      if (!valid) {
        this.missingArt.add(k);
        this.makePlaceholderTexture(k);
      }
    }
    // Xu vàng: file thật chưa có/hỏng (Vite trả index.html cho PNG thiếu) → vẽ placeholder.
    {
      const tex = this.textures.get("coin-art");
      const src = tex && tex.key !== "__MISSING" ? (tex.getSourceImage() as HTMLImageElement | HTMLCanvasElement | null) : null;
      if (!src || src.width <= 4 || src.height <= 4) {
        if (this.textures.exists("coin-art")) this.textures.remove("coin-art");
        this.makeCoinTexture();
      }
    }
    // Auto-trim each car sprite's transparent padding → consistent on-screen size
    // regardless of how the art is exported (and rotation stays centred).
    for (let i = 0; i < COLORS.length; i++) this.trimTexture(`car-${i}`);
    this.trimTexture("car-vip");
    this.trimTexture("car-hammer");
    this.trimTexture("car-wood");
    this.trimTexture("start-signal");
    // Keep the audio context unlocked (SFX only — no background music) in case the
    // game was opened directly without a prior gesture.
    Audio.unlock();
    this.input.on("pointerdown", () => Audio.unlock());

    // Level to start: picker choice > ?daily=1 > ?level=N (dev) > level 1.
    const qs = new URLSearchParams(location.search);
    HOP_COLLECT = qs.get("hop") !== "0"; // mặc định BẬT; `?hop=0` gọi lại kiểu slime chạy cũ
    const q = parseInt(qs.get("level") ?? "", 10);
    const fromUrl = Number.isFinite(q) && q > 0 ? q : undefined;
    // ?daily=1 — vào thẳng ván THỬ THÁCH y như bấm huy hiệu (đóng dấu pf_daily_run, nên tiêu
    // đề, thưởng x3, miễn tim và trường `daily` trong log đều chạy). Cần có, vì mở ?level=511
    // KHÔNG phải là thử thách: đó đúng là chỗ dễ hiểu nhầm nhất khi test.
    // ?daily=reset xoá sạch trạng thái thử thách để test lại từ bậc 0.
    const dq = qs.get("daily");
    dailyResetFromUrl();
    this.failedThisAttempt = false; // fresh entry from the map → a clean First-Try win is possible
    this.startLevel(this.startAt ?? (dq === "1" ? dailyEnter() : undefined) ?? fromUrl ?? 1);
    // Cửa cho bot thử tự động (chỉ dev server, không vào bản build nào).
    if (import.meta.env.DEV || (import.meta.env as unknown as Record<string, unknown>).VITE_HOOK) (window as unknown as { __gs: GameScene }).__gs = this; // VITE_HOOK=1: bản build THỬ cho bot (không dùng cho bản nộp)

    // ?win=1 — thắng ngay, CHỈ Ở DEV SERVER. Cố tình khoá sau import.meta.env.DEV chứ không
    // phải sau target: nó không được lọt vào BẤT KỲ bản build nào, kể cả bản web tự host, vì
    // một tham số URL phá xong level là thứ người chơi truyền tay nhau trong một buổi chiều.
    if (import.meta.env.DEV && qs.get("win") === "1") {
      this.time.delayedCall(400, () => this.win());
    }
  }

  private startLevel(levelNum: number) {
    this.levelNum = levelNum;
    // Cờ "ván này là thử thách" phải TẮT ngay khi vào một bàn khác. Thắng xong game đi thẳng
    // sang level kế; không xoá thì bàn kế cũng đội mũ DAILY CHALLENGE và thắng nó lại đóng dấu
    // ✓ cho thử thách hôm nay.
    if (levelNum !== dailyLevel()) dailyClearRun();
    // Remember WHERE the player currently is (not just the highest ever reached) so the
    // Home picker features THIS level, not the max unlocked one (user 2026-07-31).
    // Ván THỬ THÁCH thì KHÔNG ghi: nếu ghi, vào thử thách L511 xong về Home là Ô LEVEL hiện
    // "LEVEL 511" và người chơi mất dấu mình đang ở đâu trong game chính.
    if (!dailyRunning()) {
      try { platform.storage.setItem("pf_current", String(levelNum)); } catch { /* storage unavailable */ }
    }
    this.playLog = []; this.playStart = (typeof performance !== "undefined" ? performance.now() : 0); this.peakUsed = 0;
    this.boosterUse = {}; this.reviveCount = 0;
    this.runId = Math.random().toString(36).slice(2, 10);
    this.boardSeq = 0; this.lastStuckProbe = 0; // fresh board → fresh futility bookkeeping
    // CHỈ DẪN TỪNG BƯỚC — CHỈ BẬT BẰNG ?guide=1, KHÔNG ĐỌC CỜ ĐÃ LƯU.
    //
    // Nút bật/tắt nằm trong khối đã comment ở openSettings ("hidden for submission"). Suốt
    // thời gian đó startLevel vẫn đọc cờ `hopin_guide` từ localStorage, nên ai lỡ bật lúc còn
    // nút thì mắc kẹt với bàn tay nhấp nháy và KHÔNG CÒN CÁCH NÀO TẮT từ trong game. User bật
    // thử 2026-08-08 rồi dính đúng cái đó; nhật ký cho thấy nó vẫn vẽ tay trên 19 level, tới
    // tận build 3279533 ngày 2026-08-14.
    //
    // Lần sửa đầu tôi chỉ thêm ?guide=0 làm lối thoát — KHÔNG ĐỦ: mở URL bình thường thì cờ cũ
    // vẫn còn và tay vẫn hiện, người dùng phải tự biết mà gõ tham số. Một tính năng đã bị gỡ UI
    // thì mặc định phải là TẮT, không phải "tắt được nếu bạn biết cách".
    //
    // ⚠ LUẬT CHUNG: ẩn UI của một cài đặt thì phải NGỪNG ĐỌC cờ của nó cùng lúc. Để lại đường
    // đọc là tạo ra một trạng thái không lối thoát mà chẳng ai kiểm thử bao giờ.
    // Khôi phục hàng trong Settings thì đổi lại thành đọc storage như cũ.
    try {
      const q = typeof location !== "undefined" ? new URLSearchParams(location.search).get("guide") : null;
      this.guideMode = q === "1";
      if (!this.guideMode) platform.storage.removeItem("hopin_guide"); // dọn cờ cũ còn sót
    } catch { this.guideMode = false; }
    // ?intro=reset — xoá cờ "đã xem" của MỌI tutorial để xem lại (user 2026-08-14 hỏi đúng câu
    // này). Mỗi intro chỉ chạy một lần rồi ghi cờ vào storage, mà không có nút nào bật lại —
    // cùng cái bẫy đã làm bàn tay chỉ dẫn kẹt suốt sáu ngày. Đặt lối thoát NGAY LÚC dựng cờ,
    // đừng đợi tới lúc có người mắc kẹt.
    try {
      if (typeof location !== "undefined" && new URLSearchParams(location.search).get("intro") === "reset")
        for (const k of ["pf_choco_intro", "pf_rock_intro", "pf_twin_intro"]) platform.storage.removeItem(k);
    } catch { /* storage unavailable */ }
    this.guideKey = ""; this.guideHand = undefined; this.guideRing = undefined; this.guidePlan = null; this.guidePlanWinning = false; this.guidePlanNonce = 0;
    if (typeof window !== "undefined") { (window as any).hopLog = () => console.log(platform.storage.getItem("hopin_playlog") || "[]"); (window as any).hopLogClear = () => platform.storage.removeItem("hopin_playlog"); }
    // "start" streams AFTER makeLevel below (needs this.level); see the postLog("start") call there.
    this.children.removeAll();
    this.tweens.killAll();
    this.active = [];
    this.pending = [];
    this.invColumns = [];
    if (this.invMaskG) {
      this.invMaskG.destroy();
      this.invMaskG = undefined;
      this.invMask = undefined;
    }
    this.slotCount = SLOT_COUNT;
    this.slots = new Array(this.slotCount).fill(null);
    this.slotTiles = [];
    this.slotLocks = []; // children.removeAll() already destroyed old lock icons
    this.idleNudges.clear(); // children.removeAll() destroyed the marker objects too
    this.idleSince = 0;
    this.slotWarnActive = false; // children.removeAll() already destroyed old rings
    this.slotWarnG = [];
    this.handMode = false;
    this.magnetMode = false;
    this.keys = [];
    this.track = [];
    this.runners = [];
    this.won = false;
    this.lost = false;
    this.tutObjs = [];
    this.tutStep = 0;
    this.tutPaused = false;
    this.tutHand = undefined;
    this.tutBooster = undefined;
    this.carGroups = [];
    // HAMSTER: startLevel chạy lại trong CÙNG scene (level kế / chơi lại) và children.removeAll()
    // không huỷ object → huỷ đoàn cũ tường minh, dọn mọi trạng thái của nó.
    this.fleet?.destroy();
    this.fleet = undefined;
    this.crumb = undefined;
    this.crumbView = undefined;
    this.fetching.clear();
    this.fetchState.clear();
    this.crumbInFlight = 0;
    this.endRush = 1; // tăng tốc cuối ván không được mang sang level kế

    this.buildBackground();
    // Twin "hands" link. Sits ABOVE the board tiles (so it stays visible when it
    // stretches across the grid — top edge, or twins in different queue rows) but
    // BELOW the cars (DEPTH_CAR) so it never covers a car's seat number. At the old
    // depth of -1 it hid behind the board; at DEPTH_RUNNER+4 it covered the numbers.
    this.twinLinkG = this.add.graphics().setDepth(DEPTH_TWINLINK);

    this.level = makeLevel(levelNum);
    // HAMSTER: level có ảnh mịn → hàng khối lấy từ crumb.json (hàng khối CŨ của level, số trên
    // từng khối co giãn theo số mẩu — scripts/build-crumb.mjs). Giữ nguyên thứ tự, màu, khối
    // đôi/ba. Lớp 2 / "?" / hộp socola chưa có ở ảnh mịn nên tắt cho level này.
    {
      const cl = crumbLevel(levelNum);
      if (cl) {
        this.crumb = new CrumbBoard(cl);
        this.level.chests = cl.chests;
        this.level.lanes = cl.lanes;
        delete this.level.layer2;
        delete this.level.hidden;
        delete this.level.boxes;
      }
    }
    // XE "?" CHỈ TỪ L10 (user 2026-08-15). Trước đó nó ngửa mặt như xe thường: mấy màn đầu là
    // lúc người chơi đang học "bấm xe nào", mà xe "?" giấu cả màu lẫn số ghế nên nó biến bài học
    // ấy thành đoán mò. Hiện L2/L4/L6/L7/L8 đều đang có xe "?".
    //
    // Gỡ Ở ĐÂY chứ không xoá trong designed.json, vì bộ dựng rắc lại cờ này theo target mỗi lần
    // tune (`buriedCount`) — sửa dữ liệu thì lượt tune sau lại mọc ra, sửa ở đây thì luật đứng yên.
    // Winrate KHÔNG đổi: cả hai mô hình mô phỏng đều bỏ qua cờ `buried` (LEVEL-DESIGN §1.4 gọi
    // đúng nó là "lever giả"), nên không phải tune lại gì.
    // HAMSTER (user 2026-11-24: "khối ? ở level bao nhiêu có thì cứ hiện ra, k nhất thiết ở level 10"):
    // level ảnh mịn giữ nguyên cờ `buried` ở MỌI level — người thiết kế đặt "?" ở đâu thì hiện ở đó.
    if (!this.crumb && levelNum < BURIED_FROM_LEVEL) for (const c of this.level.chests) delete c.buried;
    // Vân tay NỘI DUNG level, chốt NGAY LÚC NẠP (board bị ăn dần trong lúc chơi nên tính sau
    // sẽ ra hash khác). Không có nó thì playlog chỉ ghi số level, mà một số level đã đổi nội
    // dung 5 lần trong một ngày — hiệu chuẩn `winrate-cal.mjs --fit` ghép ván cũ với board mới
    // và cho ra hệ số sai. Xem LEVEL-DESIGN.md §2.5.
    this.levelSig = levelFingerprint(this.level);
    // NHÃN KIỂM TRA, CHỈ Ở DEV. Không có nó thì không cách nào biết bàn đang hiện là của phương
    // án C, của nhánh A, hay bàn gốc — ba nguồn cùng tranh nhau một số level, và đoán bằng mắt
    // thì sai (user 2026-08-18: "dùng link này sao bộ level vẫn như cũ nhỉ?" — hoá ra máy đang
    // bị khoá ở nhánh A). Vân tay in kèm để đối chiếu với scripts/genlib.mjs levelFingerprint.
    // ẨN MẶC ĐỊNH (user 2026-11-24: "ẩn luôn") — cần soi thì thêm ?sig=1 vào link dev.
    if (import.meta.env.DEV && new URLSearchParams(window.location.search).has("sig")) {
      const src = planCSource(levelNum);
      this.add.text(4, GAME_H - 14, `L${levelNum} ${src} ${this.levelSig}`, {
        fontFamily: "monospace", fontSize: "10px", color: "#ffffff",
        backgroundColor: "#000000aa", padding: { x: 3, y: 1 },
      }).setDepth(9999).setScrollFactor(0);
    }
    // SLAM = chế độ MẶC ĐỊNH cho MỌI level (user 2026-08-01): luôn bật trừ khi level ghi rõ
    // `slam: false` (opt-out cho level đặc biệt). Không cần gắn `slam:true` từng level nữa.
    this.slamMode = this.level.slam !== false; // lock mode (tap bay cars; slot locks while out)
    this.trayMode = this.level.tray === true || this.slamMode; // slam reuses the tray bay system
    this.postLog({ ev: "start", v: (typeof __APP_BUILD__ !== "undefined" ? __APP_BUILD__ : "?"), cars: this.level.chests.length, twins: new Set(this.level.chests.filter((c) => c.pairId != null).map((c) => c.pairId)).size, buried: this.level.chests.filter((c) => (c as unknown as { buried?: boolean }).buried).length });
    // SLAM: ALWAYS 5 waiting slots (the "Add" booster grows it to 6). No per-level bays.
    // Win when all REMOVABLE cells are gone (slimes + wood + soft rock). Hard rocks
    // stay forever and are not counted. A 2-layer cell counts TWICE (top + hidden bottom).
    this.keysRemaining = this.crumb
      ? this.crumb.aliveCount // HAMSTER: thắng khi nhặt hết MẨU của ảnh mịn
      : this.level.board.filter((v) => isRemovable(v)).length +
        (this.level.layer2 ? this.level.layer2.filter((v) => v >= 0).length : 0);
    // "?" slimes start hidden (scene restart safe — rebuilt from the level data).
    this.hiddenSet.clear();
    if (this.level.hidden) this.level.hidden.forEach((v, i) => { if (v >= 0) this.hiddenSet.add(i); });
    // HỘP SOCOLA: chốt ô nào bị phủ TRƯỚC buildBoard, vì buildBoard đọc boxAt để biết ô nào
    // vẽ tile, ô nào để hộp chiếm. Ô dưới hộp vẫn nằm trong keysRemaining ở trên — hộp chỉ
    // GIẤU slime chứ không xoá, nên vẫn phải ăn hết mới thắng.
    this.registerBoxes();

    // Top HUD (like the real Pixel Flow): settings (left) · level pill (center) ·
    // gold (right).
    this.buildTopBar(levelNum);

    // Queue lines per level ("3 line / 5 line", user 2026-07-25): fewer columns =
    // fewer front cars to pick from = harder. Designed levels set `lanes`; default 4.
    const perRow = Phaser.Math.Clamp(this.level.lanes ?? 4, 2, 6);
    const chest = CAR_SIZE;

    const hudH = 36; // top HUD strip — HUD dời lên y=20 nên đáy ~y34; board áp ngay dưới ô LEVEL (user 2026-08-02)
    const gTop = 2; // gap below the HUD — nhỏ để board áp SÁT ô LEVEL, đẩy mọi thứ lên trên (user 2026-08-02)
    const gBoard = 14; // khe board→hàng chờ, nhỏ để hàng chờ GẦN SÁT board (user 2026-08-02)
    const gSlots = 18;
    const gInv = 10; // small gap — the freed space goes into the row-3 peek, not empty air
    const boostH = 108; // HAMSTER: nút booster 1.5× (78px) + nhãn "Lv N" bên dưới
    const margin = 6;

    // ---- Bottom cluster: laid out BOTTOM-UP so the boosters can never be lost -------
    // (user 2026-08-02, iPad: booster row "bị lùi xuống sâu quá" = pushed off the canvas.)
    // The old code stacked downwards from the board and let the booster row land wherever
    // it fell, which on a SHORT viewport was past GAME_H — invisible and untappable. Now:
    //   boosters  → pinned to the bottom margin, always on screen, non-negotiable
    //   queue     → fills whatever is left between the bays and the boosters
    //   bays      → hug the board (gBoard), so there is no empty band under the ray
    //   board     → capped so the cluster's minimum always fits; only shrinks when it must
    // The BOARD IS FIXED on every device (user 2026-08-02) — same ring, same slime size,
    // so a level plays identically everywhere. Everything from the waiting bays down is
    // one cluster that SCALES to whatever height is left, instead of the board yielding
    // space or the booster row falling off the bottom (iPad) .
    const boardTop = hudH + gTop;
    const m = this.computeMetrics(GAME_H - boardTop - gBoard); // ring frame ignores this
    this.buildBoard(boardTop, m); // zone 1
    const clusterTop = boardTop + m.frameH + gBoard; // bays hug the board — no empty band

    // Cluster at design size = bays + two full queue rows + a peek of the third + boosters.
    // (Two rows plus the peek is the intended queue; on the APK the third row never showed.)
    // HAMSTER: thấy NỬA Ô của hàng thứ 3 (user 2026-11-22: "người chơi vẫn thấy được 1 nửa ô của
    // hàng thứ 3 nhé (tức là người chơi đã biết hàng thứ 3 màu gì)"). peek đo từ ĐÁY hàng 2, nên phải
    // cộng cả khe giữa hai hàng. Ô chờ hamster to 1.3× (xem slotSize dưới) cũng phải tính vào đây —
    // trước đây không tính nên phần dư bị ăn mất và hàng 3 chỉ còn một vệt ~20% ô.
    const designPeek = this.crumb ? INV_GAP_Y + Math.round(chest * 0.5) + 8 : Math.round(chest * 0.8);
    const designRegion = (rows: number, pk: number) => (rows - 1) * (chest + INV_GAP_Y) + chest + pk + 8;
    const designCluster = SLOT_SIZE * (this.crumb ? 1.3 : 1) + gSlots + designRegion(2, designPeek) + gInv + boostH;
    const avail = GAME_H - clusterTop - margin;
    // A tall phone leaves slack the queue is no longer allowed to eat (MAX_VIS_ROWS
    // below), so let the cluster GROW into it rather than leaving a dead band above
    // the boosters: same number of bays and cars, just bigger. Bounded by the row
    // width so `perRow` columns still fit across a 480-wide world, and by 1.25 so a
    // very tall screen doesn't end up with comically large cars.
    const rowSpan = (perRow - 1) * (CAR_SIZE + INV_GAP_X) + CAR_SIZE;
    const sMax = Phaser.Math.Clamp((GAME_W - 24) / rowSpan, 1, 1.25);
    const s = Phaser.Math.Clamp(avail / designCluster, CLUSTER_MIN_SCALE, sMax);
    // HAMSTER: ô chờ TO hơn ~1.3× (user 2026-11-22: "các ô này vẫn hơi bé") — hàng chờ bên dưới tự dịch xuống.
    this.slotSize = Math.round(SLOT_SIZE * s * (this.crumb ? 1.3 : 1));
    this.chestSize = Math.round(chest * s);
    this.invGapX = Math.round(INV_GAP_X * s);
    this.invGapY = Math.round(INV_GAP_Y * s);
    const gSlotsS = Math.round(gSlots * s);
    const gInvS = Math.round(gInv * s);
    const boostHS = Math.round(boostH * s);

    const boosterTop = GAME_H - margin - boostHS; // ALWAYS on screen — the fixed anchor
    this.buildSlots(clusterTop); // zone 2
    const invTop = clusterTop + this.slotSize + gSlotsS;
    const invAvail = boosterTop - gInvS - invTop;
    // TWO full rows plus a dimmed peek of the third — on EVERY device (user 2026-08-08).
    //
    // This used to fill the gap with as many whole rows as fit, up to five. Measured
    // 2026-08-08: a 16:9 frame (every CrazyGames iframe size, GAME_H=768) shows 2 rows,
    // but a portrait phone (GAME_H≈1039) showed 5 — phone players saw 2.5x the queue,
    // and knowing what is coming is a direct advantage. The same level was easier on a
    // phone than on a desktop, which no winrate measurement ever modelled. Difficulty
    // must not depend on the shape of the screen.
    //
    // Raise this only with a matching plan for the difficulty it hands the player.
    const MAX_VIS_ROWS = 2;
    const rowStep = this.chestSize + this.invGapY;
    const regionOf = (rows: number, pk: number) => (rows - 1) * rowStep + this.chestSize + pk + 8;
    let vis = 1;
    while (vis < MAX_VIS_ROWS && regionOf(vis + 1, 0) <= invAvail) vis++;
    let peek = invAvail - regionOf(vis, 0);
    // A row that lands flush with the booster row leaves no sliver, so the player gets no
    // hint that more cars are queued below. Give the last row back in that case — two rows
    // plus a clear peek reads better than three rows that look like the whole queue.
    if (peek < 14 && vis > 2) { vis--; peek = invAvail - regionOf(vis, 0); }
    // HAMSTER: hàng 3 lộ ~nửa ô trên MỌI máy (điện thoại dư chỗ thì cũng không lộ hơn ~55%).
    this.invPeek = Phaser.Math.Clamp(peek, 0, this.crumb ? this.invGapY + Math.round(this.chestSize * 0.55) : Math.round(designPeek * s));
    this.buildInventory(invTop, perRow, vis); // zone 3
    this.buildBoosters(boosterTop, boostHS); // zone 4
    // (Nút x1/x2 của hamster nằm ở thanh trên cùng, chỗ ô xu cũ — xem buildTopBar.)

    // Gift + tutorialise any booster whose unlock level this level reaches.
    this.checkBoosterUnlocks(levelNum);

    // BÁO "ĐANG CHƠI" TRƯỚC MỌI MODAL MỞ MÀN. Chỉ số "gameplay conversion" của CrazyGames đếm
    // phiên nào từng gọi gameplayStart, mà tutorial L1 bật ngay lúc vào màn và đặt tutPaused —
    // nên người chơi mới bỏ giữa tutorial trước đây KHÔNG BAO GIỜ được tính, dù họ đã vào tới
    // bàn chơi. Đo 2026-08-13: conversion mobile 34.78% (điểm 1/5) so với desktop 60.29%.
    // Gọi ở đây rồi để setter tutPaused lập tức gameplayStop lại — ad vẫn được phép rơi vào
    // lúc modal đang mở đúng như cũ, chỉ khác là lượt vào màn được tính.
    platform.gameplayStart();
    // GA nạp Ở ĐÂY chứ không lúc khởi động: gtag.js là 145 KB từ máy chủ khác, đặt nó vào lúc
    // mở game là trả đúng cái giá mà SplashScene đã bỏ công cắt đi. Tới được màn chơi rồi thì
    // mạng đã rảnh. Lần gọi thứ hai trở đi không làm gì.
    startAnalytics();
    track("level_start", { level: levelNum, tier: levelDifficulty(levelNum) });
    noteSessionLevel(levelNum); // để dòng `end` của phiên biết đã đi tới đâu — xem telemetry.ts
    // HAMSTER: L1 GIỮ tutorial bàn tay chỉ vào khối đầu hàng nhưng KHÔNG chữ (user 2026-11-24: "ở level 1, giữ
    // tutorial click vào ô để hamster ra, chỉ bỏ chữ thôi" — showTutHint tự bỏ chữ ở L1-5); L2 không intro.
    if (this.crumb && levelNum === 2) { /* không intro */ }
    else if (levelNum === 1) this.startTutorial(); // gentle intro guidance
    else if (this.maybeShowChocoIntro()) { /* first chocolate level → 3-step walkthrough */ }
    else if (this.maybeShowHardRockIntro()) { /* first hard-rock level → explain the rock */ }
    else this.maybeShowTwinIntro(); // first level with a twin pair → explain twin cars
    // Cảnh báo tier khi VÀO level khó (user 2026-08-01): banner 🔥HARD/💀SUPER ~1.5s.
    if (levelDifficulty(levelNum) !== "normal") this.showTierBanner(levelDifficulty(levelNum) === "superhard");

    // Không modal mở màn nào bật → ván sống thật từ đây. (Có modal thì setter tutPaused đã
    // gameplayStop ngay sau lời gọi ở trên, và sẽ tự gameplayStart lại lúc người chơi đóng nó.)
    if (!this.tutPaused) platform.gameplayStart();
    // QUÀ ĐĂNG NHẬP (user 2026-11-24) — mở sau một nhịp để bàn kịp hiện ra trước.
    if (this.crumb) this.time.delayedCall(700, () => this.maybeShowDailyLogin());
  }

  // ---- Chocolate-box intro (first level with a box, whichever one that is) ----
  //
  // BA BƯỚC, MỖI BƯỚC MỘT CÚ BẤM (user 2026-08-14). Hộp socola có ba luật rời nhau — nó che
  // slime, con số đếm ngược, ruy băng quyết định màu nào được tính — và nhồi cả ba vào một
  // modal như bản intro đá/xe đôi thì người chơi đọc lướt rồi bỏ qua. Tách ra thì mỗi cú bấm
  // đóng lại đúng một ý.
  //
  // Bước 3 KHÔNG vẽ minh hoạ mà soi thẳng cái hộp THẬT trên bàn: luật ruy băng là luật về MÀU,
  // mà màu ruy băng thì mỗi level một khác. Chỉ vào hộp thật thì không phải gọi tên màu, khỏi
  // phải dịch mười chín tên màu sang hai thứ tiếng và khỏi sai khi level đổi ruy băng.
  //
  // Không gắn vào một SỐ level nào cả (khác xe đôi, vốn khoá ở L8): hộp hiện nằm ở L501-530,
  // nhưng dải đó có thể được dời đi bất cứ lúc nào, và người chơi nhảy thẳng bằng ?level= thì
  // vẫn phải được dạy. Cờ trong storage lo phần chỉ hiện một lần.
  private maybeShowChocoIntro(): boolean {
    // Gom MỘT hộp mỗi LOẠI ruy băng (user 2026-08-14: "tutorial cho cả 2 loại là socola cầu
    // vồng và socola 1 màu"). Bàn có cả hai → dạy cả hai, mỗi cái một bước soi riêng; bàn chỉ
    // có một loại → chỉ dạy loại ấy, KHÔNG bịa ra cái hộp thứ hai để chỉ vào.
    const live = this.boxes.filter((b) => !b.broken && b.cont);
    const solid = live.find((b) => b.def.ribbon !== RAINBOW);
    const rain = live.find((b) => b.def.ribbon === RAINBOW);
    const spots = [solid, rain].filter(Boolean) as LiveBox[];
    if (!spots.length) return false;
    let shown = false;
    try { shown = platform.storage.getItem("pf_choco_intro") === "1"; } catch { /* storage unavailable */ }
    if (shown) return false;
    try { platform.storage.setItem("pf_choco_intro", "1"); } catch { /* storage unavailable */ }
    this.tutPaused = true; // đóng băng sau modal, mở lại ở bước cuối
    this.showChocoIntroStep(1, spots);
    return true;
  }

  /**
   * Một bước của intro socola. Bước 1-2 là modal giữa màn; từ bước 3 trở đi khoét sáng đúng
   * MỘT cái hộp thật, mỗi loại ruy băng một bước.
   *
   * `spots` là các hộp sẽ soi, tối đa hai (một-màu rồi cầu vồng). Tổng số bước = 2 + spots.
   * Dạy một-màu TRƯỚC vì nó là luật chặt hơn — hiểu "chỉ đúng màu mới tính" rồi thì cầu vồng
   * chỉ còn là một câu nới lỏng, ngược lại thì phải học hai luật rời nhau.
   */
  private showChocoIntroStep(step: number, spots: LiveBox[]) {
    const D = 400;
    const total = 2 + spots.length;
    const spot = step >= 3;            // bước soi hộp (bảng chữ gọn, né sang nửa màn đối diện)
    const last = step === total;
    const box = spots[Math.min(spots.length - 1, Math.max(0, step - 3))];
    const objs: Phaser.GameObjects.GameObject[] = [];

    if (spot && box.cont) {
      // Màn tối có LỖ: bốn dải quanh hộp thay vì một tấm phủ kín. Rẻ hơn mask, và cái hộp giữ
      // nguyên màu thật của nó — nếu phủ mờ lên thì chính màu ruy băng đang muốn chỉ bị xỉn đi.
      const b = box.cont;
      const S = b.width || this.cell * box.def.n;
      const l = b.x - S / 2, r = b.x + S / 2, t = b.y - S / 2, bo = b.y + S / 2;
      // Bỏ dải rỗng: hộp sát mép bàn thì một trong bốn dải có bề rộng 0, và một hình 0×0 có
      // vùng chạm là thứ không cần tồn tại.
      const dimAt = (x: number, y: number, w: number, h: number) => {
        if (w <= 0 || h <= 0) return;
        objs.push(this.add.rectangle(x, y, w, h, 0x000000, 0.68).setOrigin(0, 0).setDepth(D).setInteractive());
      };
      dimAt(0, 0, GAME_W, Math.max(0, t));
      dimAt(0, bo, GAME_W, Math.max(0, GAME_H - bo));
      dimAt(0, Math.max(0, t), Math.max(0, l), Math.max(0, bo - t));
      dimAt(r, Math.max(0, t), Math.max(0, GAME_W - r), Math.max(0, bo - t));
      // viền nhấp nháy quanh hộp
      const ring = this.add.graphics().setDepth(D + 1);
      ring.lineStyle(4, 0xffd95e, 1);
      ring.strokeRoundedRect(l - 6, t - 6, S + 12, S + 12, 14);
      objs.push(ring);
      this.tweens.add({ targets: ring, alpha: 0.25, duration: 620, yoyo: true, repeat: -1, ease: "Sine.inOut" });
    } else {
      objs.push(this.add.rectangle(GAME_W / 2, GAME_H / 2, GAME_W, GAME_H, 0x000000, 0.6).setDepth(D).setInteractive());
    }

    const pw = 330;
    const ph = spot ? 210 : 300;
    const x0 = GAME_W / 2 - pw / 2;
    // Bước 3: bảng chữ né sang nửa màn ĐỐI DIỆN với hộp, không thì nó che mất thứ đang chỉ.
    const y0 = spot
      ? (box.cont && box.cont.y < GAME_H / 2 ? GAME_H - ph - 28 : 28)
      : GAME_H / 2 - ph / 2;
    const panel = this.add.graphics().setDepth(D + 2);
    panel.fillStyle(0xf7edd0, 1);
    panel.fillRoundedRect(x0, y0, pw, ph, 20);
    panel.lineStyle(4, 0x8a5a12, 1);
    panel.strokeRoundedRect(x0, y0, pw, ph, 20);
    objs.push(panel);

    if (!spot) {
      objs.push(this.add.text(GAME_W / 2, y0 + 62, step === 1 ? "🍫" : "🔢", { fontSize: "40px" })
        .setOrigin(0.5).setDepth(D + 3));
      objs.push(this.add.text(GAME_W / 2, y0 + 118, tr("chocoTitle"), {
        fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "22px", color: "#6a4a12",
      }).setOrigin(0.5).setDepth(D + 3));
    }
    const rainbow = box.def.ribbon === RAINBOW;
    const msg = step === 1 ? tr("chocoStep1") : step === 2 ? tr("chocoStep2") : rainbow ? tr("chocoStep3Rainbow") : tr("chocoStep3");
    objs.push(this.add.text(GAME_W / 2, y0 + (spot ? 74 : 182), msg, {
      fontFamily: "Arial, sans-serif", fontSize: "14px", color: "#6a4a12", align: "center",
      wordWrap: { width: pw - 44 },
    }).setOrigin(0.5).setDepth(D + 3));

    // Chấm bước 1·2·3 để người chơi biết còn mấy cú bấm nữa — cùng lý do phải tách bước.
    for (let i = 1; i <= total; i++) {
      objs.push(this.add.circle(GAME_W / 2 + (i - (total + 1) / 2) * 16, y0 + ph - 62, 4, i === step ? 0x8a5a12 : 0xcbb98a)
        .setDepth(D + 3));
    }

    const btn = this.add.text(GAME_W / 2, y0 + ph - 34, last ? tr("gotIt") : tr("chocoNext"), {
      fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "16px", color: "#ffffff",
      backgroundColor: "#3a8a3a", padding: { x: 26, y: 8 },
    }).setOrigin(0.5).setDepth(D + 3).setInteractive({ useHandCursor: true });
    objs.push(btn);
    this.tweens.add({ targets: btn, scale: 1.06, duration: 640, yoyo: true, repeat: -1, ease: "Sine.inOut" });

    // BẮT BUỘC BẤM NÚT. Intro đá/xe đôi cho chạm-nền-để-đóng, nhưng ở đây chạm nhầm là mất
    // luôn một bước mà người chơi chưa kịp đọc, và không có đường quay lại.
    let done = false;
    btn.on("pointerdown", () => {
      if (done) return;
      done = true;
      for (const o of objs) { this.tweens.killTweensOf(o); o.destroy(); }
      if (last) this.tutPaused = false;   // xong: trả ván về cho người chơi
      else this.showChocoIntroStep(step + 1, spots);
    });
  }

  // ---- Hard-rock intro (first level that has hard rock) ---------------
  // Fires once, on the first hard-rock level the player reaches (L23 by design, but any
  // rock level if they jumped ahead). Deduped by a localStorage flag, like the twin intro.
  private maybeShowHardRockIntro(): boolean {
    // HAMSTER: ảnh mịn không có đá — bàn XE cũ cùng số level vẫn nằm trong this.level.board nên
    // trước đây L31 hiện "Đá Cứng!" (user 2026-11-24: "bỏ các obstacle k còn phù hợp nữa").
    if (this.crumb) return false;
    const hasRock = this.level.board.some((v) => isObstacle(v) && obstacleKind(v) === "hard");
    if (!hasRock) return false;
    let shown = false;
    try { shown = platform.storage.getItem("pf_rock_intro") === "1"; } catch { /* storage unavailable */ }
    if (shown) return false;
    try { platform.storage.setItem("pf_rock_intro", "1"); } catch { /* storage unavailable */ }
    this.showHardRockIntroModal();
    return true;
  }

  private showHardRockIntroModal() {
    this.tutPaused = true; // freeze behind the modal
    const D = 400;
    const pw = 330;
    const ph = 300;
    const x0 = GAME_W / 2 - pw / 2;
    const y0 = GAME_H / 2 - ph / 2;
    const dim = this.add
      .rectangle(GAME_W / 2, GAME_H / 2, GAME_W, GAME_H, 0x000000, 0.6)
      .setDepth(D)
      .setInteractive();
    const panel = this.add.graphics().setDepth(D + 1);
    panel.fillStyle(0xf7edd0, 1);
    panel.fillRoundedRect(x0, y0, pw, ph, 20);
    panel.lineStyle(4, 0x8a5a12, 1);
    panel.strokeRoundedRect(x0, y0, pw, ph, 20);
    const icon = this.add
      .text(GAME_W / 2, y0 + 60, "🪨", { fontSize: "40px" })
      .setOrigin(0.5)
      .setDepth(D + 2);
    const title = this.add
      .text(GAME_W / 2, y0 + 116, tr("rockTitle"), {
        fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "22px", color: "#6a4a12",
      })
      .setOrigin(0.5)
      .setDepth(D + 2);
    const desc = this.add
      .text(GAME_W / 2, y0 + 176, tr("rockDesc"), {
        fontFamily: "Arial, sans-serif", fontSize: "14px", color: "#6a4a12", align: "center",
        wordWrap: { width: pw - 44 },
      })
      .setOrigin(0.5)
      .setDepth(D + 2);
    const ok = this.add
      .text(GAME_W / 2, y0 + ph - 34, tr("gotIt"), {
        fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "16px", color: "#ffffff",
        backgroundColor: "#3a8a3a", padding: { x: 26, y: 8 },
      })
      .setOrigin(0.5)
      .setDepth(D + 2)
      .setInteractive({ useHandCursor: true });
    const kill = () => {
      [dim, panel, icon, title, desc, ok].forEach((o) => o.destroy());
      this.tutPaused = false;
    };
    ok.on("pointerdown", kill);
    dim.on("pointerdown", kill);
  }

  // ---- Banner cảnh báo tier (user 2026-08-01): vào level HARD/SUPER → dải màu ngang
  // giữa màn "🔥 HARD LEVEL"/"💀 SUPER HARD" ~1.5s (tap để bỏ qua sớm), game đứng yên
  // trong lúc hiện (tutPaused) rồi tự chạy tiếp.
  private showTierBanner(superhard: boolean) {
    const D = 420;
    const cy = GAME_H * 0.38;
    const color = superhard ? 0xd11e5e : 0xe06a12;
    const label = superhard ? tr("superHardLevel") : tr("hardLevel");
    this.tutPaused = true;
    const dim = this.add.rectangle(GAME_W / 2, GAME_H / 2, GAME_W, GAME_H, 0x000000, 0.45).setDepth(D).setInteractive();
    const band = this.add.rectangle(GAME_W / 2, cy, GAME_W + 40, 88, color, 0.96).setDepth(D + 1).setScale(1, 0.1);
    const edge = this.add.rectangle(GAME_W / 2, cy, GAME_W + 40, 96, 0xffffff, 0.18).setDepth(D).setScale(1, 0.1);
    const tx = this.add
      .text(GAME_W / 2, cy, label, {
        fontFamily: '"Lilita One", "Arial Black", Arial, sans-serif',
        fontSize: "34px",
        color: "#ffffff",
        stroke: superhard ? "#7a0f36" : "#8a3c06",
        strokeThickness: 6,
      })
      .setOrigin(0.5)
      .setDepth(D + 2)
      .setScale(0.25);
    this.tweens.add({ targets: [band, edge], scaleY: 1, duration: 240, ease: "Back.out" });
    this.tweens.add({ targets: tx, scale: 1, duration: 360, ease: "Back.out", delay: 80 });
    let goneT = false;
    const kill = () => {
      if (goneT) return;
      goneT = true;
      for (const o of [dim, band, edge, tx]) { this.tweens.killTweensOf(o); o.destroy(); }
      this.tutPaused = false;
    };
    dim.on("pointerdown", kill);
    this.time.delayedCall(1500, kill);
  }

  // ---- Level-1 tutorial ----------------------------------------------
  // Step 1: a bouncing hand points at the first queued car — "tap to send it".
  // Step 2: once a car has driven a lap and parked in a waiting bay, the hand
  // points there — "tap the parked car to send it out again". Ends on that tap.
  private startTutorial() {
    this.tutStep = 1;
    const front = this.invColumns.find((col) => col.length > 0)?.[0];
    if (!front) return;
    // SLAM (L1 mới): dạy 2-hop — bấm xe → chiếm Ô CHỜ → lao ra ray. Các bước sau (khoá ô,
    // xe quay về) nối tiếp bằng sentinel 11-14 (xem launchFromInventory/updateSlotLocks/parkChest).
    const msg = this.slamMode ? tr(this.crumbText("tutTapCarSlam")) : tr("tutTapCar");
    this.showTutHint(front.container.x, front.container.y, msg, this.chestSize * 0.95);
  }

  // ---- Twin-car intro (level ĐẦU TIÊN thật sự có xe đôi) -------------
  private maybeShowTwinIntro() {
    // TỰ TÌM, KHÔNG KHOÁ SỐ LEVEL (user 2026-08-15). Bản cũ khoá cứng ở L8 cộng một ngoại lệ
    // L200 cho "kid pack" — bộ kid pack ấy đã bị đợt art thay sạch, còn cặp xe đôi thì bộ dựng
    // rắc theo luật riêng của nó mỗi lần tune và không hề biết tới hằng số này. Hậu quả đo được
    // 2026-08-15: L5 đã có một cặp, tức người chơi gặp xe đôi TRƯỚC bài dạy ba màn — bấm một xe
    // thấy hai xe chạy ra mà không ai giải thích.
    //
    // Điều kiện giờ chỉ còn "level này có nhóm xe nối dây", đúng cách intro socola làm. Cờ
    // pf_twin_intro lo phần chỉ hiện một lần, nên dời cặp đi đâu bài dạy cũng bám theo.
    if (this.carGroups.length === 0) return;
    // HAMSTER L1-5 không có chữ tutorial: hoãn bài dạy khối nối dây tới level nối dây đầu tiên từ L6
    // (return TRƯỚC khi ghi cờ pf_twin_intro, nên bài dạy vẫn hiện ở level đó).
    if (this.crumb && this.levelNum <= 5) return;
    let shown = false;
    try {
      shown = platform.storage.getItem("pf_twin_intro") === "1";
    } catch {
      /* storage unavailable */
    }
    if (shown) return;
    try {
      platform.storage.setItem("pf_twin_intro", "1");
    } catch {
      /* storage unavailable */
    }
    this.showTwinIntroModal();
  }

  private showTwinIntroModal() {
    this.tutPaused = true; // freeze behind the modal
    const D = 400;
    const pw = 330;
    const ph = 296;
    const x0 = GAME_W / 2 - pw / 2;
    const y0 = GAME_H / 2 - ph / 2;
    const dim = this.add
      .rectangle(GAME_W / 2, GAME_H / 2, GAME_W, GAME_H, 0x000000, 0.6)
      .setDepth(D)
      .setInteractive();
    const panel = this.add.graphics().setDepth(D + 1);
    panel.fillStyle(0xf7edd0, 1);
    panel.fillRoundedRect(x0, y0, pw, ph, 20);
    panel.lineStyle(4, 0x8a5a12, 1);
    panel.strokeRoundedRect(x0, y0, pw, ph, 20);
    const icon = this.add
      .text(GAME_W / 2, y0 + 62, this.crumb ? "🟥🔗🟦" : "🚗🤝🚙", { fontSize: "38px" })
      .setOrigin(0.5)
      .setDepth(D + 2);
    const title = this.add
      .text(GAME_W / 2, y0 + 118, tr(this.crumbText("twinTitle")), {
        fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "22px", color: "#6a4a12",
      })
      .setOrigin(0.5)
      .setDepth(D + 2);
    const desc = this.add
      .text(GAME_W / 2, y0 + 172, tr(this.crumbText("twinDesc")), {
        fontFamily: "Arial, sans-serif", fontSize: "14px", color: "#6a4a12", align: "center",
        wordWrap: { width: pw - 44 },
      })
      .setOrigin(0.5)
      .setDepth(D + 2);
    const ok = this.add
      .text(GAME_W / 2, y0 + ph - 34, tr("gotIt"), {
        fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "16px", color: "#ffffff",
        backgroundColor: "#3a8a3a", padding: { x: 26, y: 8 },
      })
      .setOrigin(0.5)
      .setDepth(D + 2)
      .setInteractive({ useHandCursor: true });
    const kill = () => {
      [dim, panel, icon, title, desc, ok].forEach((o) => o.destroy());
      this.tutPaused = false;
      this.spotlightTwinPair(); // then guide the player to launch them
    };
    ok.on("pointerdown", kill);
    dim.on("pointerdown", kill);
  }

  // After the intro modal, spotlight the linked group in the lineup so the player
  // sends them out — the game stays frozen until they do (handled in launchFromInventory).
  private spotlightTwinPair() {
    const group = this.carGroups[0];
    if (!group) return;
    const pos = group.map((m) => this.findInInventory(m));
    if (pos.some((p) => !p || p.r !== 0)) return; // only guide when the whole group is at the front
    const xs = group.map((m) => m.container.x);
    const ys = group.map((m) => m.container.y);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const radius = (Math.max(...xs) - Math.min(...xs)) / 2 + this.chestSize * 0.78;
    this.tutStep = 8; // group-launch step
    this.showTutHint(cx, cy, tr(this.crumbText("tutTwinLaunch")), radius);
  }

  // Spotlight a spot on screen: freeze the game, dim everything AROUND a clear
  // circular "hole" (so only the target stays lit & tappable), and bob a hand +
  // label over it. The game resumes when clearTutHint() runs (the player acted).
  // msg "" = không chữ (chỉ vòng sáng + bàn tay); handDx = tay lệch ngang (âm = sang trái, cho nút sát mép phải).
  private showTutHint(x: number, y: number, msg: string, radius = 40, labelAbove = true, handDx = 20) {
    // HAMSTER L1-5 (user 2026-11-24: "ngoài các tutorial của booster thì các chữ liên quan tutorial khác
    // từ level 1-5 bỏ"): giữ tay chỉ + vòng sáng, bỏ chữ — trừ bài dạy booster (tutBooster đặt ngay trước).
    if (this.crumb && this.levelNum <= 5 && !this.tutBooster) msg = "";
    this.clearTutHint();
    this.tutPaused = true;
    const D = 250;
    // Four dark "mat" rectangles frame the clear spotlight box — leaving the target
    // uncovered so its own tap still works, while every click outside is swallowed.
    const r = radius;
    const bx = Phaser.Math.Clamp(x - r, 0, GAME_W);
    const byT = Phaser.Math.Clamp(y - r, 0, GAME_H);
    const bw = Math.min(x + r, GAME_W) - bx;
    const bh = Math.min(y + r, GAME_H) - byT;
    const mat = (mx: number, my: number, mw: number, mh: number) =>
      this.add
        .rectangle(mx, my, mw, mh, 0x000000, 0.62)
        .setOrigin(0, 0)
        .setDepth(D)
        .setInteractive(); // swallow taps outside the spotlight
    const mats = [
      mat(0, 0, GAME_W, byT), // above
      mat(0, byT + bh, GAME_W, GAME_H - (byT + bh)), // below
      mat(0, byT, bx, bh), // left
      mat(bx + bw, byT, GAME_W - (bx + bw), bh), // right
    ];
    // tapping the dark area nudges the hand so the player looks at the target — TRỪ khi
    // bước tutorial hiện tại là "bấm đâu cũng được để tiếp tục" (tutDismissTap, slam bước 2).
    for (const m of mats) m.on("pointerdown", () => {
      if (this.tutDismissTap) {
        const f = this.tutDismissTap;
        this.tutDismissTap = undefined;
        this.clearTutHint();
        f();
      } else this.nudgeTutHand();
    });

    const ring = this.add.circle(x, y, r - 6).setStrokeStyle(4, 0xffe14a, 1).setDepth(D + 2);
    const hand = this.add
      .text(x + handDx, y + 18, "👆", { fontSize: "36px" })
      .setOrigin(0.5)
      .setDepth(D + 3);
    const ly = labelAbove ? y - (r + 24) : y + (r + 24);
    const label = msg === "" ? undefined : this.add
      .text(x, ly, msg, {
        fontFamily: "Arial, sans-serif",
        fontStyle: "bold",
        fontSize: "15px",
        color: "#ffffff",
        backgroundColor: "#e23b3b",
        padding: { x: 12, y: 6 },
        align: "center",
      })
      .setOrigin(0.5)
      .setDepth(D + 3);
    this.tweens.add({ targets: ring, scale: 1.25, alpha: 0.4, duration: 700, yoyo: true, repeat: -1 });
    this.tutHand = hand;
    this.tutHandY = hand.y;
    this.tweens.add({
      targets: hand,
      y: hand.y + 12,
      duration: 560,
      yoyo: true,
      repeat: -1,
      ease: "Sine.inOut",
    });
    this.tutObjs = label ? [...mats, ring, hand, label] : [...mats, ring, hand];
  }

  // A quick pop of the guiding hand when the player taps the dimmed area by mistake.
  private nudgeTutHand() {
    if (!this.tutHand) return;
    this.tweens.killTweensOf(this.tutHand);
    this.tweens.add({
      targets: this.tutHand,
      scale: { from: 1.5, to: 1 },
      duration: 260,
      ease: "Back.out",
      onComplete: () => {
        if (!this.tutHand) return;
        this.tweens.add({
          targets: this.tutHand,
          y: this.tutHandY + 12,
          duration: 560,
          yoyo: true,
          repeat: -1,
          ease: "Sine.inOut",
        });
      },
    });
  }

  private clearTutHint() {
    for (const o of this.tutObjs) {
      this.tweens.killTweensOf(o);
      o.destroy();
    }
    this.tutObjs = [];
    this.tutHand = undefined;
    this.tutDismissTap = undefined;
    this.tutPaused = false; // unfreeze — the guided action is done
  }

  // A NON-blocking tutorial callout: a little label pops above a spot, drifts up and fades
  // on its own. Unlike showTutHint it never freezes the game or demands a tap — used for the
  // "bay is locked" lesson so play continues while the car circles (user 2026-07-31).
  private tutFloatTip(x: number, y: number, msg: string) {
    if (this.crumb && this.levelNum <= 5) return; // chú thích nổi = chỉ có chữ → L1-5 hamster bỏ hẳn
    const label = this.add
      .text(x, y - this.slotSize * 0.95, msg, {
        fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "14px",
        color: "#ffffff", backgroundColor: "#e08a1e", padding: { x: 12, y: 6 }, align: "center",
      })
      .setOrigin(0.5)
      .setDepth(260);
    this.tweens.add({ targets: label, y: label.y - 12, duration: 2400, ease: "Sine.out" });
    this.time.delayedCall(2600, () => {
      if (!label.active) return;
      this.tweens.add({ targets: label, alpha: 0, duration: 400, onComplete: () => label.destroy() });
    });
  }

  // Board size depends on the grid AND the height left over for it (passed in),
  // so the layout can flex the board to fill the screen.
  private computeMetrics(boardBudget: number): BoardMetrics {
    const frameW = GAME_W - 24;
    // Ring levels (square/rect) use a SQUARE frame so a square board (25×25) fills
    // it evenly instead of leaving big side/top gaps. Any leftover vertical budget
    // becomes slack between the board and the bottom cluster. Line/arch keep the
    // full vertical budget. this.cell is (re)computed in buildBoard per track.
    const isRing = (this.level.track ?? "square") !== "line" && this.level.track !== "u" && this.level.track !== "arch";
    // Ring (square) frame is FORCED to the FULL screen width so the square road hugs the
    // left/right edges (user 2026-08-02 "chưa sát 2 bên"). Was min(boardBudget, GAME_W) which
    // let a short viewport shrink the square → side gaps. Now the board always spans GAME_W;
    // the bottom cluster yields the vertical room (pushed down / compressed).
    // Ring frame is FIXED at ~95% of the width on every device, so the board, the ring
    // road and the slimes are identical everywhere (user 2026-08-02). The bottom cluster
    // absorbs the difference in screen height instead — see the layout block.
    const frameH = isRing ? Math.round(GAME_W * 0.95) : boardBudget;
    return { frameW, frameH, ringW: frameW, ringH: frameH };
  }

  // Full-screen background (bottom layer). Was the forest-floor photo; now a soft
  // BEIGE "caro" (checkerboard) tablecloth — light beige + a muted sage green — so the
  // dark navy board panel reads as a tray on a picnic cloth. Two tones only, kept low
  // in contrast so the bright board tiles stay the star.
  private buildBackground() {
    // HAMSTER (2026-11-22): nền mặt bàn gỗ mật ong do ChatGPT vẽ, phủ kín màn (cover). Thiếu
    // ảnh thì rơi về khăn caro cũ bên dưới.
    // Nay nền là ảnh lớn của TRANG hiện xuyên canvas trong suốt → không vẽ gì ở đây.
    if (this.textures.exists("bg-game")) return;
    const beige = BG_CHECKER_DARK; // ô caro TỐI — be trầm (user 2026-08-02, mã #E5D2BC)
    const sage = 0xf2e6d8; //  ô caro SÁNG — kem sáng (#F2E6D8)
    const g = this.add.graphics().setDepth(DEPTH_BG);
    const cs = Math.round(GAME_W / 20); // ô caro NHỎ hơn 1 chút (user 2026-08-02: 16→20 ô ngang)
    // Overdraw a whole screen past every edge so the cloth still fills the view if the
    // camera ever shows more than the design rect (a wider safe area, a future scale
    // change) — the pattern reaches the edges instead of stopping short.
    const bleed = Math.ceil(GAME_H / cs) * cs;
    g.fillStyle(beige, 1);
    g.fillRect(-bleed, -bleed, GAME_W + 2 * bleed, GAME_H + 2 * bleed);
    const cols = Math.ceil((GAME_W + 2 * bleed) / cs);
    const rows = Math.ceil((GAME_H + 2 * bleed) / cs);
    g.fillStyle(sage, 1);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (((r + c) & 1) === 0) continue; // only "odd" squares → checker
        g.fillRect(-bleed + c * cs, -bleed + r * cs, cs, cs);
      }
    }
  }

  // ---- Zone 1: board, Line track, keys -------------------------------

  private buildBoard(topY: number, m: BoardMetrics) {
    const { cols, rows, board } = this.level;
    const cx = GAME_W / 2;
    const cy = topY + m.frameH / 2;
    this.stdCell = 0; // recomputed per track below (fallback = actual cell)

    const pad = 16; // outer margin from the frame edge to the road-centre box
    const gap = 4; // grass gap between a road and the grid (small → board fills more)
    const roadW = Math.round(CAR_SIZE * 0.8); // slimmer road so the board is bigger
    this.beltMarks = undefined;
    this.trackKind = this.level.track ?? "square";
    const kind = this.trackKind;

    // Fit a square cell to an interior box; slimes auto-shrink for big grids
    // (10×10 default → ~large; 20×20, 40×40 → 2×/4× smaller). Small floor so a
    // dense grid still renders.
    const fitCell = (aw: number, ah: number) =>
      Math.max(6, Math.min(Math.floor(aw / cols), Math.floor(ah / rows)));

    let gridW = 0;
    let gridH = 0;

    if (kind === "line") {
      // Single bottom road, full width; grid sits HIGH above it (long visible run
      // so lots of slimes are seen sprinting down to the cars at once).
      const lineY = cy + m.frameH / 2 - pad - roadW / 2;
      this.beltLeft = 0;
      this.beltRight = GAME_W;
      this.beltTop = lineY;
      this.beltBottom = lineY;
      this.roadRadius = 0;
      this.buildRoadLine(roadW, lineY, this.beltLeft, this.beltRight);
      const gridTop = cy - m.frameH / 2 + 6;
      const minRunGap = 44; // min clearance grid→road
      const bandH = lineY - roadW / 2 - minRunGap - gridTop;
      this.cell = fitCell(GAME_W - 28, bandH) * SLIME_SCALE;
      gridW = cols * this.cell;
      gridH = rows * this.cell;
      this.gridX = cx - gridW / 2;
      // Sit the grid a bit down from the top (not jammed under the label) while
      // still leaving a clear run gap down to the road.
      this.gridY = gridTop + Math.max(0, bandH - gridH) * 0.5;
    } else if (kind === "square" || kind === "rect") {
      // Largest CENTRED SQUARE loop that fits. edge = 4: đủ lề để nét OUTLINE ngoài của ray
      // (dày roadW+6, lấn ~25px so với tâm) không bị XÉN ở mép (user 2026-08-02 "mép bị xoá 1 chút").
      const edge = 4;
      const side = Math.min(GAME_W - roadW - 2 * edge, m.frameH - roadW - 2 * edge);
      this.beltLeft = cx - side / 2;
      this.beltRight = cx + side / 2;
      this.beltTop = cy - side / 2;
      this.beltBottom = cy + side / 2;
      this.roadRadius = Math.round(roadW * 0.85); // bo góc TRÒN như ảnh mẫu khung gỗ (user 2026-08-02)
      // Cell size targets the STANDARD 25×25 board so slimes render the SAME size on every
      // board ≤25 (a smaller board just fills less of the ring). A board BIGGER than 25 (e.g.
      // detailed "picture" levels) shrinks its cell so the grid still fits inside the ring.
      // We FILL the interior EXACTLY with a FRACTIONAL cell (no integer floor, no ×1.15 hack) —
      // so every board ≥25 has the SAME outer size and more slimes NEVER yields a smaller board
      // (bug fixed 2026-07-31: integer-floored `cols*cell` made a 31×31 render smaller than a
      // 25×25). Only the per-slime size changes with the count.
      const STD = Math.max(25, cols, rows);
      // The road's INNER edge is a rounded rect (corner radius ≈ roadRadius − roadW/2). A plain
      // rectangular grid must clear those rounded corners or its corner tiles poke out past the
      // ring (user 2026-08-01 "board ăn ra ngoài cả viền"). Inset each side by ~0.2·roadRadius —
      // enough that a corner tile sits inside the arc — instead of just the tiny grass gap.
      const corner = Math.max(gap, Math.round(this.roadRadius * 0.2));
      const availW = this.beltRight - this.beltLeft - roadW - 2 * corner;
      const availH = this.beltBottom - this.beltTop - roadW - 2 * corner;
      const fillBox = Math.min(availW, availH);
      this.cell = Math.max(6, fillBox / STD) * SLIME_SCALE;
      // The cell a 25×25 would use here → keeps runner critters a constant size on big boards.
      this.stdCell = Math.max(6, fillBox / 25) * SLIME_SCALE;
      gridW = cols * this.cell;
      gridH = rows * this.cell;
      this.gridX = cx - gridW / 2;
      this.gridY = cy - gridH / 2;
      // HAMSTER: KHÔNG vẽ con đường (user 2026-11-22: "k cần vẽ cái đường đi bên ngoài") —
      // hình học của nó vẫn giữ làm làn đi cho hamster.
      if (this.crumb) { this.buildCrumbBoard(roadW); return; }
      this.buildRoadLoop(roadW);
    } else {
      // Three-sided arch: "arch" = ⊓ (open BOTTOM), "u" = ∪ (open TOP). Two straight
      // legs + a rounded bar across the closed side; the grid fills the interior and
      // is peeled from the left, the bar, and the right.
      const openBottom = kind === "arch";
      const padX = 16; // near the outer edge on the two legs, small visible margin
      const r = Math.round(roadW * 0.9); // corner radius of the two bends
      this.beltLeft = cx - m.frameW / 2 + padX;
      this.beltRight = cx + m.frameW / 2 - padX;
      this.beltTop = cy - m.frameH / 2 + pad;
      this.beltBottom = cy + m.frameH / 2 - pad;
      this.roadRadius = r;
      // Grid spans the leg gap horizontally; vertically it clears the rounded bar
      // corners (offset r) and runs toward the open side.
      const availW = this.beltRight - this.beltLeft - roadW - 2 * gap;
      const availH = this.beltBottom - this.beltTop - roadW / 2 - gap - r - 4;
      this.cell = fitCell(availW, availH) * SLIME_SCALE;
      gridW = cols * this.cell;
      gridH = rows * this.cell;
      this.gridX = cx - gridW / 2;
      if (openBottom) {
        this.gridY = this.beltTop + roadW / 2 + gap + r; // just below the top bar + corners
        this.buildRoadArch(roadW, this.beltLeft, this.beltRight, this.beltTop, this.beltBottom, r);
      } else {
        this.gridY = this.beltBottom - roadW / 2 - gap - r - gridH; // just above the bottom bar
        this.buildRoadU(roadW, this.beltLeft, this.beltRight, this.beltTop, this.beltBottom, r);
      }
    }

    // Tracks without the 25-baseline (line/u/arch) fit the cell directly → no separate
    // standard size, so runners just use the actual cell.
    if (!this.stdCell) this.stdCell = this.cell;

    // Sand mat re-enabled (user 2026-07-25): grass-green hid the green/teal slimes;
    // warm sand makes every palette colour pop (same call as the reference game).
    this.buildGroundMat(cols, rows, roadW);

    const keySize = this.cell;
    // Index-addressed (not push) so a 2×2 BIG obstacle can claim its 4 cells.
    this.keys = new Array(rows * cols).fill(null);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        if (this.keys[idx]) continue; // already claimed by a big obstacle to the up-left
        const id = board[idx];
        if (id < 0) continue;
        const { x, y } = this.cellCenter(r, c);
        const box = this.boxAt.get(idx);
        if (box) {
          // HỘP SOCOLA: dựng ở ô TRÊN-TRÁI (ô đầu tiên của hộp mà vòng lặp row-major gặp),
          // rồi trỏ CẢ n² ô vào cùng một container — tia dừng ở hộp từ mọi hướng.
          const nn = box.def.n;
          const bx = this.gridX + (c + nn / 2) * this.cell;
          const by = this.gridY + (r + nn / 2) * this.cell;
          this.buildChocoBox(box, bx, by, nn * this.cell);
          for (const ci of box.cells) this.keys[ci] = box.cont;
        } else if (isBigObstacle(id) && r + 1 < rows && c + 1 < cols) {
          // 2×2: the same code fills all four cells (for line-of-sight + matching);
          // one big sprite centred on the block; every cell points at the same object.
          const cells = [idx, idx + 1, idx + cols, idx + cols + 1];
          for (const ci of cells) board[ci] = id;
          const cxp = this.gridX + (c + 1) * this.cell; // centre between the two columns
          const cyp = this.gridY + (r + 1) * this.cell; // centre between the two rows
          const obj = this.makeObstacle(id, cxp, cyp, this.cell * 2, cells);
          for (const ci of cells) this.keys[ci] = obj;
        } else if (isObstacle(id)) {
          this.keys[idx] = this.makeObstacle(id, x, y, keySize, [idx]);
        } else if (this.hiddenSet.has(idx)) {
          // hidden "?" slime — value-greyscale of the real colour (A+E), revealed on neighbour clear
          this.keys[idx] = this.makeHiddenKey(x, y, keySize, this.level.board[idx], idx);
        } else {
          this.keys[idx] = this.makeKey(id, x, y, keySize);
          // 2-layer slime: mark it with a small corner fold so the player sees it hides
          // a second colour underneath (revealed when the top is collected).
          if (this.level.layer2 && this.level.layer2[idx] >= 0) this.markTwoLayer(this.keys[idx]!, keySize);
        }
      }
    }

    this.buildTrack();
    this.buildStartSignal();
  }

  /** Tỉ lệ khối khi ngồi trong ô chờ. Level hamster: khối gần khít ô (ô to, khối vuông). */
  private bayScale(): number {
    return this.crumb ? (this.slotSize * 1.04 * 0.92) / (this.chestSize * 1.3) : (this.slotSize - 6) / this.chestSize;
  }

  /** Ô chờ đơn giản của level hamster: ô vuông kem-trắng bo góc, có bóng đáy. */
  private ensureSimpleSlotTexture() {
    if (this.textures.exists("slot-simple")) return;
    // Kiểu ô trong video mẫu: mặt trắng, gờ dưới xám nhạt, góc bo tròn — cùng hình khối với khối màu.
    const g = this.make.graphics({ x: 0, y: 0 }, false);
    g.fillStyle(0x000000, 0.08).fillRoundedRect(6, 20, 118, 106, 26);
    g.fillStyle(0xd9dee6, 1).fillRoundedRect(4, 16, 120, 106, 26);
    g.fillStyle(0xffffff, 1).fillRoundedRect(4, 4, 120, 104, 26);
    g.lineStyle(2, 0xe6e9ef, 1).strokeRoundedRect(5, 5, 118, 102, 25);
    g.generateTexture("slot-simple", 128, 128);
    g.destroy();
  }

  /**
   * Khối của level hamster: Ô VUÔNG màu có số (user 2026-11-22: "thay bằng ô vuông như lúc nãy").
   * Vẽ một lần mỗi màu: bóng đáy, gờ đậm phía dưới, mặt màu, vệt sáng trên.
   */
  private blockTexture(colorId: number): string {
    const key = `ham-block-${colorId}`;
    if (this.textures.exists(key)) return key;
    // Kiểu khối trong video mẫu: mặt màu phẳng sáng dần lên trên, GỜ DƯỚI dày cùng tông đậm hơn,
    // góc bo tròn. Số (vẽ ở makeChestView) màu trắng viền cùng tông đậm.
    const c = COLORS[colorId] ?? 0xffffff;
    const white = colorId === 8;
    const g = this.make.graphics({ x: 0, y: 0 }, false);
    g.fillStyle(0x000000, 0.1).fillRoundedRect(6, 20, 118, 106, 26);
    g.fillStyle(white ? 0xd9dee6 : shade(c, 0.68), 1).fillRoundedRect(4, 16, 120, 106, 26);
    g.fillStyle(c, 1).fillRoundedRect(4, 4, 120, 104, 26);
    g.fillStyle(0xffffff, white ? 0 : 0.12).fillRoundedRect(10, 8, 108, 48, 20);
    g.lineStyle(2, white ? 0xe6e9ef : shade(c, 0.86), 1).strokeRoundedRect(5, 5, 118, 102, 25);
    g.generateTexture(key, 128, 128);
    g.destroy();
    return key;
  }

  // HAMSTER: khay + tranh mẩu bánh + nhà + đoàn hamster, đặt vào đúng khung của board xe.
  // Gọi từ nhánh vòng vuông của buildBoard SAU khi đã có beltLeft/Right/Top/Bottom & roadRadius.
  private buildCrumbBoard(roadW: number) {
    const board = this.crumb!;
    const cx = (this.beltLeft + this.beltRight) / 2, cy = (this.beltTop + this.beltBottom) / 2;
    // Khay: phủ cả dải làn để hamster đi trên mặt khay chứ không giẫm lên khăn caro.
    const half = roadW / 2 + 4;
    const tx = this.beltLeft - half, ty = this.beltTop - half;
    const tw = this.beltRight - this.beltLeft + 2 * half, th = this.beltBottom - this.beltTop + 2 * half;
    const trad = this.roadRadius + half;
    const g = this.add.graphics().setDepth(-60);
    g.fillStyle(0xb98a5a, 1).fillRoundedRect(tx, ty + 4, tw, th, trad); // bóng đáy khay
    g.fillStyle(0xd9b48a, 1).fillRoundedRect(tx, ty, tw, th, trad); // vành gỗ
    g.fillStyle(0xf3e4c8, 1).fillRoundedRect(tx + 7, ty + 7, tw - 14, th - 14, Math.max(8, trad - 7)); // mặt khay
    this.trayRect = { x: tx + 7, y: ty + 7, w: tw - 14, h: th - 14 };

    // Tranh: sát mép trên của khay, chừa một dải dưới đáy làm LÀN VỀ cho hamster.
    void cy;
    const innerTop = ty + 7, innerBottom = ty + th - 7;
    const laneY = innerBottom - 14;
    // Chừa dưới đáy tranh đủ cho hamster ĐỘI BÁNH (~40px) đi trên làn về mà không chạm tranh.
    // Chừa TRÊN đỉnh tranh đủ cho một con hamster đứng (thân ~27px + 1 hàng điểm ảnh): mẩu ở mép
    // trên phải nhặt từ phía trên, mà chừa ít hơn thì thân thò qua vành khay (user 2026-11-22).
    const topGap = 34;
    const size = Math.min(tw - 14 - 24, laneY - 52 - (innerTop + topGap));
    const ps = size / board.w;
    const bx = cx - size / 2, by = innerTop + topGap;
    this.crumbView = new CrumbView(this, board, bx, by, size, 0);

    // Nhà bánh mì ở GÓC PHẢI DƯỚI như video (tổ ong cạnh hàng ô chờ). Cuối làn về là cửa nhà;
    // nhà vẽ đè lên hamster nên con nào tới cửa là "chui vào".
    const hx = tx + tw - 44;
    const house = this.add.image(hx, innerBottom + 10, "ham-house").setOrigin(0.5, 1).setDepth(DEPTH_TWINLINK - 1);
    house.setScale(78 / house.width);

    const fleet = new HamsterFleet<ChestView>(
      this, board,
      { bx, by, ps, laneY, laneX0: bx - 8, door: { x: hx, y: laneY }, tray: this.trayRect },
      (color) => hamsterSheet(this, color),
      (color) => COLORS[color] ?? 0xffffff,
      { depth: DEPTH_RUNNER + 3, height: 34, house },
    );
    fleet.onPick = (k, v) => this.onCrumbPicked(k, v);
    // Âm thanh hamster (user 2026-11-22): tiếng GẶM mỗi nhát + tiếng THẢ BÁNH vào nhà — giãn cách
    // để cả đàn cùng gặm không thành một tràng ồn.
    let lastBite = 0, lastHome = 0;
    fleet.onBite = () => { const t = this.time.now; if (t - lastBite > 75) { lastBite = t; Audio.gnaw(); } };
    fleet.onHome = () => { const t = this.time.now; if (t - lastHome > 90) { lastHome = t; Audio.homeIn(); } };
    this.fleet = fleet;
  }

  // ---- TỐC ĐỘ x1 / x2 (user 2026-11-22: thêm nút x2; 2026-11-24: MẶC ĐỊNH x2). Nhân vào
  // thời gian của đoàn hamster + nhịp gửi; lưu lựa chọn ở pf_speed.
  private speedMul = 2;
  private static readonly SPEED_W = 66;
  private buildSpeedButton(x: number, y: number) {
    // MẶC ĐỊNH x2 (user 2026-11-24: "default là x2 tốc độ luôn, bỏ phần tutorial điều chỉnh tốc độ") — chỉ
    // về x1 khi người chơi tự bấm (pf_speed = "1"). Tutorial chỉ nút x2 ở L1 đã gỡ.
    try { this.speedMul = platform.storage.getItem("pf_speed") === "1" ? 1 : 2; } catch { this.speedMul = 2; }
    // NÚT TUA NHANH (user 2026-11-22: "ô x2 design lại, nhìn như vậy không giống tăng tốc lắm"):
    // viên thuôn có biểu tượng ▶▶ (hai tam giác) + chữ x1/x2. Bật x2: cam sáng, mũi tên trắng; x1:
    // kem, chỉ MỘT mũi tên — nhìn là biết đang chạy nhanh hay thường.
    // (2026-11-24) Nằm ở THANH TRÊN, chỗ ô xu cũ; viền socola + thân mật ong (x2) / kem (x1) cho
    // cùng bộ với ô LEVEL và các nút menu (hamsterUI).
    const w = GameScene.SPEED_W, h = 36;
    const g = this.add.graphics().setDepth(41);
    const tx = this.add.text(x + 11, y, "", { fontFamily: '"Lilita One", Arial, sans-serif', fontSize: "18px", color: "#ffffff", stroke: "#7a3e0c", strokeThickness: 4 }).setOrigin(0.5).setDepth(42);
    const draw = () => {
      const on = this.speedMul === 2;
      g.clear();
      g.fillStyle(PAL.outline, 1).fillRoundedRect(x - w / 2, y - h / 2, w, h + 3, h / 2);
      g.fillStyle(on ? 0xc06f14 : 0xd9b67e, 1).fillRoundedRect(x - w / 2 + 3, y - h / 2 + 3, w - 6, h - 3, h / 2 - 3);
      g.fillStyle(on ? 0xf6a93b : 0xfff0d2, 1).fillRoundedRect(x - w / 2 + 3, y - h / 2 + 3, w - 6, h - 7, h / 2 - 3);
      g.fillStyle(on ? 0xffe2a6 : 0xffffff, 0.6).fillRoundedRect(x - w / 2 + 10, y - h / 2 + 5, w - 20, 6, 3);
      const ic = on ? 0xffffff : 0xa8683a, ax = x - 11;
      g.fillStyle(ic, 1);
      if (on) { // ▶▶
        g.fillTriangle(ax - 10, y - 8, ax - 10, y + 8, ax - 1, y);
        g.fillTriangle(ax - 2, y - 8, ax - 2, y + 8, ax + 7, y);
      } else { // ▶
        g.fillTriangle(ax - 6, y - 8, ax - 6, y + 8, ax + 4, y);
      }
      tx.setText(on ? "x2" : "x1").setColor(on ? "#ffffff" : "#a8683a").setStroke(on ? "#b5560f" : "#f3e7d3", on ? 4 : 0);
    };
    draw();
    const hit = this.add.rectangle(x, y, w + 8, h + 8, 0xffffff, 0.001).setDepth(43).setInteractive({ useHandCursor: true });
    hit.on("pointerdown", () => {
      this.speedMul = this.speedMul === 2 ? 1 : 2;
      try { platform.storage.setItem("pf_speed", String(this.speedMul)); } catch { /* storage unavailable */ }
      draw();
      this.tweens.add({ targets: tx, scale: { from: 1.3, to: 1 }, duration: 160, ease: "Back.out" });
    });
  }

  // A "signal" at the car spawn point so it's clear where cars enter the track:
  // a pulsing ring on the tarmac + the little go-signal, whose green light shows how
  // many cars are on the ray ("N/5"). Kept clear of the top/left edges so the number
  // stays readable even when the start sits in a corner.
  private buildStartSignal() {
    this.signalCount = undefined;
    this.signalPost = undefined;
    const N = this.track.length;
    if (N < 2) return;
    const s = this.track[this.startIndex];

    // pulsing ring on the road where cars actually appear (under the cars)
    const ring = this.add
      .circle(s.x, s.y, 16, 0x37e06a, 0) // no fill — ring only
      .setStrokeStyle(4, 0x37e06a, 0.95)
      .setDepth(DEPTH_ROAD + 1);
    this.tweens.add({ targets: ring, scale: 1.7, alpha: 0, duration: 1100, repeat: -1, ease: "Quad.out" });

    // the start-signal art (centred on its anchor so it doesn't shoot far up/off-screen)
    const tex = this.textures.get("start-signal");
    const sign =
      tex && tex.has("trim") ? this.add.image(0, 0, "start-signal", "trim") : this.add.image(0, 0, "start-signal");
    const H = 58;
    sign.setScale(H / (sign.height || H)).setOrigin(0.5, 0.5);
    const dw = sign.displayWidth;
    const dh = sign.displayHeight;

    // Nudge the sign inward so it's never jammed against the top/left edges.
    const margin = 10;
    const px = Phaser.Math.Clamp(s.x, margin + dw / 2, GAME_W - margin - dw / 2);
    const py = Phaser.Math.Clamp(s.y, 84 + dh / 2, GAME_H - dh / 2);

    const post = this.add.container(px, py, [sign]).setDepth(60); // above cars
    this.signalPost = post;

    // "N/5" over the green light (it sits ~38% down the sign art)
    const count = this.add
      .text(0, -dh * 0.125, "0/" + MAX_ON_TRACK, {
        fontFamily: "Arial, sans-serif",
        fontStyle: "bold",
        fontSize: "12px",
        color: "#ffffff",
        stroke: "#0c3d16",
        strokeThickness: 4,
      })
      .setOrigin(0.5);
    post.add(count);
    this.signalCount = count;

    this.tweens.add({ targets: post, y: py - 5, duration: 700, yoyo: true, repeat: -1, ease: "Sine.inOut" });
  }

  // A smooth sandy clearing filling the ENTIRE interior of the ring road (user
  // 2026-07-25: no grass gap between road and mat). The fill tucks under the road
  // band — it sits BELOW the road (road at DEPTH_ROAD −50, mat at −60) so the road
  // always draws over it and the seam can never show.
  private buildGroundMat(_cols: number, _rows: number, roadW: number) {
    const tuck = Math.round(roadW * 0.5); // reach the road's centreline — fully under the band
    const x = this.beltLeft + roadW / 2 - tuck, y = this.beltTop + roadW / 2 - tuck;
    const w = (this.beltRight - this.beltLeft) - roadW + 2 * tuck;
    const h = (this.beltBottom - this.beltTop) - roadW + 2 * tuck;
    const rad = Math.max(10, this.roadRadius - roadW / 2 + tuck);
    const g = this.add.graphics().setDepth(-60); // above the forest bg, below the ROAD & tiles
    // TẠM THỜI (user 2026-08-01): nền trong đường ray = màu LÒNG ĐƯỜNG RAY (tan) cho liền mạch,
    // bỏ mat navy + caro. (buildRoadLoop center highlight = 0xe8cf9c.)
    // Lưới trong board = KIỂU KẺ Ô (user 2026-08-02, theo ảnh): nền ô đồng màu tan sáng +
    // đường kẻ mảnh soft-brown tạo caro (KHÔNG phải checker 2 tông). Ô trống lộ lưới, ô có slime tile phủ lên.
    const base = 0xdccfb4;      // nền ô lưới — tan, TỐI hơn 1 tý tẹo (user 2026-08-02)
    const gridLine = 0xb59a6a;  // đường kẻ lưới — nâu dịu, mảnh (tối theo nền)
    g.fillStyle(base, 1); g.fillRoundedRect(x, y, w, h, rad); // nền lưới đồng màu
    const cell = this.cell;
    const c0 = Math.floor((x - this.gridX) / cell), r0 = Math.floor((y - this.gridY) / cell);
    const c1 = Math.ceil((x + w - this.gridX) / cell), r1 = Math.ceil((y + h - this.gridY) / cell);
    g.lineStyle(1, gridLine, 0.12); // đường kẻ SIÊU NHẠT (user 2026-08-02) — trước 0.6
    for (let c = c0; c <= c1; c++) { const gx = this.gridX + c * cell; g.beginPath(); g.moveTo(gx, y); g.lineTo(gx, y + h); g.strokePath(); }
    for (let r = r0; r <= r1; r++) { const gy = this.gridY + r * cell; g.beginPath(); g.moveTo(x, gy); g.lineTo(x + w, gy); g.strokePath(); }
    // Clip everything (checker + lattice overflow) to the rounded-rect mat shape.
    const mk = this.make.graphics({ x: 0, y: 0 }, false);
    mk.fillStyle(0xffffff, 1); mk.fillRoundedRect(x, y, w, h, rad);
    g.setMask(mk.createGeometryMask());
  }

  // Assemble the rounded-rectangle road from sprite pieces: 4 tiled straight
  // edges + 4 rounded corners, matching the car track (belt rect + radius).
  private buildRoadLoop(roadW: number) {
    const L = this.beltLeft,
      R = this.beltRight,
      T = this.beltTop,
      B = this.beltBottom;
    const bw = R - L,
      bh = B - T,
      rad = this.roadRadius;

    // Draw the road as ONE seamless rounded-rectangle band (wooden-track look):
    // concentric rounded-rect strokes from wide/dark to narrow/light. Because
    // it is a single path, corners and edges are always perfectly flush.
    const g = this.add.graphics().setDepth(DEPTH_ROAD);
    const ring = (w: number, color: number, alpha = 1) => {
      g.lineStyle(w, color, alpha);
      g.strokeRoundedRect(L, T, bw, bh, rad);
    };
    // Khung GỖ BLONDE có gờ nổi bevel như ảnh mẫu (user 2026-08-02): viền ngoài dịu (không đen),
    // thân gỗ sáng, dải sáng bevel nổi ở giữa, dịu lại sát mép trong — trông như khung gỗ bo tròn.
    // Mã màu user 2026-08-02: mặt chính #CFA67D, bắt sáng #E8C7A5, bóng tối/viền trong #A1734A.
    ring(roadW + 4, 0xa1734a); // rim ngoài = BÓNG TỐI / viền trong tạo chiều sâu (#A1734A)
    ring(roadW, 0xcfa67d); // mặt phẳng gỗ chủ đạo (#CFA67D)
    ring(roadW - 8, 0xe8c7a5); // dải BẮT SÁNG nơi ánh sáng chiếu (#E8C7A5)
    ring(roadW - 20, 0xcfa67d); // tâm về lại mặt gỗ chủ đạo

    // Ánh sáng TỪ TRÊN (user 2026-08-02: "dưới tối đậm, trên hơi sáng như ảnh"): phủ 1 gradient
    // dọc (đỉnh trắng = giữ nguyên → đáy nâu tối) LÊN RIÊNG dải đường ray, blend MULTIPLY →
    // nửa dưới ray tối đậm, nửa trên sáng như khung gỗ bắt sáng. Mask = chính hình vành ray.
    const maskG = this.make.graphics({ x: 0, y: 0 }, false);
    maskG.lineStyle(roadW + 4, 0xffffff, 1);
    maskG.strokeRoundedRect(L, T, bw, bh, rad); // vệt trắng phủ đúng dải ray
    const shade = this.add.graphics().setDepth(DEPTH_ROAD + 1);
    shade.fillGradientStyle(0xffffff, 0xffffff, 0xa1734a, 0xa1734a, 1); // trên trắng → dưới bóng tối #A1734A
    shade.fillRect(L - roadW, T - roadW, bw + 2 * roadW, bh + 2 * roadW);
    shade.setBlendMode(Phaser.BlendModes.MULTIPLY);
    shade.setMask(maskG.createBitmapMask());
  }

  // A single horizontal road band (pill-shaped, rounded ends), same wooden look.
  private buildRoadLine(roadW: number, y: number, x0: number, x1: number) {
    // Straight band with NO end caps — extend past both edges so the flat ends
    // run off-screen and the road looks like it spans the whole width.
    const ext = roadW;
    const left = x0 - ext;
    const w = x1 - x0 + 2 * ext;
    const g = this.add.graphics().setDepth(DEPTH_ROAD);
    const band = (inset: number, color: number, alpha = 1) => {
      const hh = roadW - 2 * inset;
      g.fillStyle(color, alpha);
      g.fillRect(left, y - hh / 2, w, hh);
    };
    band(-2, 0xa1734a); // rim = bóng tối (#A1734A)
    band(0, 0xcfa67d); // mặt gỗ chủ đạo (#CFA67D)
    band(6, 0xe8c7a5); // dải bắt sáng (#E8C7A5)
    band(13, 0xcfa67d); // tâm về lại mặt gỗ chủ đạo
  }

  // An INVERTED-U (⊓) road, open at the bottom: left leg → rounded top-left bend →
  // top bar → rounded top-right bend → right leg. Drawn as one open path stroked 4×
  // with the same wooden bands so the straights and both bends stay perfectly flush.
  private buildRoadArch(
    roadW: number,
    leftX: number,
    rightX: number,
    topY: number,
    bottomY: number,
    r: number,
  ) {
    const g = this.add.graphics().setDepth(DEPTH_ROAD);
    const trace = () => {
      g.beginPath();
      g.moveTo(leftX, bottomY); // bottom of the left leg
      g.lineTo(leftX, topY + r); // up the left leg
      g.arc(leftX + r, topY + r, r, -Math.PI, -Math.PI / 2, false); // TL bend (left→top)
      g.lineTo(rightX - r, topY); // across the top bar
      g.arc(rightX - r, topY + r, r, -Math.PI / 2, 0, false); // TR bend (top→right)
      g.lineTo(rightX, bottomY); // down the right leg
    };
    const stroke = (w: number, color: number, alpha = 1) => {
      g.lineStyle(w, color, alpha);
      trace();
      g.strokePath();
    };
    stroke(roadW + 6, 0x4a3016); // dark outline
    stroke(roadW, 0xa9743d); // rail band (edges)
    stroke(roadW - 9, 0xd8b47e); // tan road surface
    stroke(roadW - 22, 0xe8cf9c, 0.9); // soft center highlight
  }

  // A U (∪) road, open at the TOP: left leg → rounded bottom-left bend → bottom bar
  // → rounded bottom-right bend → right leg. The vertical mirror of buildRoadArch.
  private buildRoadU(
    roadW: number,
    leftX: number,
    rightX: number,
    topY: number,
    bottomY: number,
    r: number,
  ) {
    const g = this.add.graphics().setDepth(DEPTH_ROAD);
    const trace = () => {
      g.beginPath();
      g.moveTo(leftX, topY); // top of the left leg (open top)
      g.lineTo(leftX, bottomY - r); // down the left leg
      g.arc(leftX + r, bottomY - r, r, Math.PI, Math.PI / 2, true); // BL bend (left→bottom)
      g.lineTo(rightX - r, bottomY); // across the bottom bar
      g.arc(rightX - r, bottomY - r, r, Math.PI / 2, 0, true); // BR bend (bottom→right)
      g.lineTo(rightX, topY); // up the right leg
    };
    const stroke = (w: number, color: number, alpha = 1) => {
      g.lineStyle(w, color, alpha);
      trace();
      g.strokePath();
    };
    stroke(roadW + 6, 0x4a3016); // dark outline
    stroke(roadW, 0xa9743d); // rail band (edges)
    stroke(roadW - 9, 0xd8b47e); // tan road surface
    stroke(roadW - 22, 0xe8cf9c, 0.9); // soft center highlight
  }

  private cellCenter(r: number, c: number) {
    return {
      x: this.gridX + c * this.cell + this.cell / 2,
      y: this.gridY + r * this.cell + this.cell / 2,
    };
  }

  // A grid tile is a cute square "Slime" critter: a glossy rounded square in the
  // tile's color with a little face. Fills the cell so the grid reads as a mosaic.
  // A grid tile = a cute critter sprite (slime) in the tile's color.
  private makeKey(colorId: number, x: number, y: number, s: number) {
    const img = this.add.image(0, 0, `tile-${colorId}`).setDisplaySize(s * TILE_CAP_FIT, s * TILE_CAP_FIT);
    const c = this.add.container(x, y, [img]); // tiles keep their OWN baked highlight — extra gloss overlay removed (it added a dark-cap artifact)
    c.setSize(s, s);
    c.setData("body", img); // kept so the collect animation can bob the body alone
    return c;
  }

  // A hidden "?" slime — MECHANIC A+E (user 2026-07-26 prototype): show the tile in the
  // real colour's VALUE (greyscale by luminance) so the subject's light/dark FORM still
  // reads (the picture looks "not-yet-coloured", not scarred), while the HUE stays hidden
  // (the gameplay lever). A subtle "?" is sprinkled only on ~1/3 of hidden tiles (anchors)
  // instead of a bold glyph on every one. Real colour pops in on reveal (revealHiddenAround).
  private makeHiddenKey(x: number, y: number, s: number, realColor = 0, idx = 0) {
    void realColor;
    // UNIFORM cover (user 2026-07-26: value-greyscale leaked the hue — "dễ đoán quá"). All
    // hidden tiles share ONE muted slate tone → neither hue NOR value leaks, so the colour
    // is genuinely unknown, while a muted (non-white) tone + a sprinkled soft "?" still reads
    // as an intentional "covered/unrevealed" patch rather than a stark white scar.
    const img = this.add.image(0, 0, "tile-hidden").setDisplaySize(s * 1.15, s * 1.15).setTint(0x8a94a3);
    const L = 138; // fixed value → marker legibility below picks the light-tile branch consistently
    const c = this.add.container(x, y, [img]);
    c.setSize(s, s);
    c.setData("body", img);
    // E: a soft "?" on ~1/3 of tiles (deterministic sprinkle), value-adaptive for legibility.
    if (((idx * 2654435761) >>> 0) % 3 === 0) {
      const q = this.add
        .text(0, 0, "?", {
          fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: `${Math.round(s * 0.5)}px`,
          color: L > 150 ? "#2a2a34" : "#eef2f7",
          stroke: L > 150 ? "#ffffff" : "#2a2a34", strokeThickness: Math.max(2, Math.round(s * 0.06)),
        })
        .setOrigin(0.5)
        .setAlpha(0.5);
      c.add(q);
      c.setData("qmark", q);
    }
    return c;
  }

  // A cell was cleared → any adjacent hidden "?" slime gets revealed (its true colour
  // pops in). Called from every collect/clear path.
  private revealHiddenAround(cells: number[]) {
    if (this.hiddenSet.size === 0) return;
    const cols = this.level.cols, rows = this.level.rows;
    for (const idx of cells) {
      const r = Math.floor(idx / cols), c = idx % cols;
      const nb = [
        r > 0 ? idx - cols : -1,
        r < rows - 1 ? idx + cols : -1,
        c > 0 ? idx - 1 : -1,
        c < cols - 1 ? idx + 1 : -1,
      ];
      for (const j of nb) {
        // boxAt: keys[j] của ô dưới hộp trỏ vào CONTAINER HỘP, nên bỏ qua kiểm tra này là
        // đi setTexture lên chính tấm socola. Hộp vỡ mới chạy lại vòng lộ "?" cho các ô đó.
        if (j < 0 || !this.hiddenSet.has(j) || !this.keys[j] || this.boxAt.has(j)) continue;
        this.hiddenSet.delete(j);
        const tile = this.keys[j]!;
        const color = this.level.board[j];
        const body = tile.getData("body") as Phaser.GameObjects.Image;
        body.clearTint();
        body.setTexture(`tile-${color}`);
        // tile-* textures are uniform 128px, but setTexture still resets display size, so
        // re-apply the cell size. MUST use the same TILE_CAP_FIT as makeKey — a revealed
        // "?" tile sitting at a different size next to its neighbours is instantly obvious.
        body.setDisplaySize(this.cell * TILE_CAP_FIT, this.cell * TILE_CAP_FIT);
        const q = tile.getData("qmark") as Phaser.GameObjects.Text | undefined;
        if (q) q.destroy();
        tile.setScale(0.6);
        this.tweens.add({ targets: tile, scale: 1, duration: 200, ease: "Back.out" });
        this.sparkle(tile.x, tile.y, COLORS[color]);
      }
    }
  }

  // A small white corner fold marking a 2-layer slime (a different colour hides under it).
  private markTwoLayer(tile: Phaser.GameObjects.Container, s: number) {
    const g = this.add.graphics();
    g.fillStyle(0xffffff, 0.9);
    g.beginPath();
    g.moveTo(s * 0.5 - s * 0.3, -s * 0.5);
    g.lineTo(s * 0.5, -s * 0.5);
    g.lineTo(s * 0.5, -s * 0.5 + s * 0.3);
    g.closePath();
    g.fillPath();
    g.lineStyle(Math.max(1, s * 0.035), 0x2a2a3a, 0.55);
    g.strokePath();
    tile.add(g);
  }

  // An obstacle tile (hard/soft rock, or wood), `code` = BASE code. `tileSize` is its
  // footprint (cell for 1×1, cell*2 for a BIG 2×2). `cells` = every board index it
  // occupies, so collecting/breaking clears them all together. Occupies the cell(s) →
  // blocks line of sight.
  private makeObstacle(code: number, x: number, y: number, tileSize: number, cells: number[]) {
    const kind = obstacleKind(code);
    const key = kind === "hard" ? WALL_TEXTURE : kind === "soft" ? "rock-soft" : "wood";
    const img = this.add.image(0, 0, key).setDisplaySize(tileSize * 1.08, tileSize * 1.08);
    const c = this.add.container(x, y, [img]);
    c.setSize(tileSize, tileSize);
    c.setData("body", img);
    c.setData("obstacle", code);
    c.setData("cells", cells);
    if (kind === "soft") {
      // Soft rock shows its remaining hits (updated on each hit, gone when broken).
      const hp = softHp(code);
      c.setData("hp", hp);
      const num = this.add
        .text(0, 0, String(hp), {
          fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: `${Math.round(tileSize * 0.5)}px`,
          color: "#ffffff", stroke: "#3a250a", strokeThickness: Math.round(tileSize * 0.05),
        })
        .setOrigin(0.5);
      c.add(num);
      c.setData("hpText", num);
    }
    // While using placeholder art, stamp a readable label so it's obvious what it is.
    if (this.missingArt.has(key) && kind !== "soft") {
      const label = kind === "hard" ? tr("hardRockTile") : tr("woodTile");
      const t = this.add
        .text(0, 0, label, {
          fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: `${Math.round(tileSize * 0.22)}px`,
          color: "#ffffff", stroke: "#000000", strokeThickness: 3, align: "center",
        })
        .setOrigin(0.5);
      c.add(t);
    }
    return c;
  }

  // ---- HỘP SOCOLA -----------------------------------------------------------------------
  // Tấm socola n×n đè lên n² slime. Con số trên mặt đồng hồ = số slime HỢP LỆ còn phải ăn;
  // ruy băng nói slime nào hợp lệ (một màu → đúng màu đó; cầu vồng → màu nào cũng được).
  // Về 0 là vỡ NGAY tại cú ăn đó và cả n² slime nhập vào bàn đúng ô nó đang chiếm.
  //
  // Lúc còn đóng, n² ô CỨNG NHƯ THÙNG GỖ: chặn tia (keys[] trỏ vào container hộp) và không
  // bao giờ ngắm được (boxAt chặn ở findLosTargets / computeReachableColors / các picker).

  /** Đọc level.boxes → dựng bảng tra ô→hộp. Hộp sai vị trí bị BỎ QUA, không làm hỏng ván. */
  private registerBoxes() {
    this.boxes = [];
    this.boxAt.clear();
    const defs = this.level.boxes;
    if (!defs || defs.length === 0) return;
    const { cols, rows, board } = this.level;
    for (const def of defs) {
      const n = def.n;
      const r0 = Math.floor(def.at / cols), c0 = def.at % cols;
      // Luật đặt hộp (scripts/check-choco.mjs kiểm cùng bộ này lúc build level). Ở đây chỉ là
      // lưới an toàn lúc chạy: thà mất cái hộp còn hơn vỡ cả level.
      if (n < 3 || n > 12) continue;                   // 3-12; chẵn thì ruy băng cắt ở KHE giữa hai ô
      if (r0 + n > rows || c0 + n > cols) continue;    // tràn mép bàn
      if (def.count < 1) continue;
      const cells: number[] = [];
      let ok = true;
      for (let r = r0; r < r0 + n && ok; r++)
        for (let c = c0; c < c0 + n; c++) {
          const i = r * cols + c;
          // Chỉ đè lên slime thường: không đè đá/gỗ, không đè ô trống, không chồng hộp khác.
          if (board[i] < 0 || isObstacle(board[i]) || this.boxAt.has(i)) { ok = false; break; }
          cells.push(i);
        }
      if (!ok) continue;
      const live: LiveBox = { def, cells, cont: undefined!, num: undefined!, broken: false };
      this.boxes.push(live);
      for (const i of cells) this.boxAt.set(i, live);
    }
  }

  /**
   * Vẽ tấm socola: gờ nổi, n×n ô vuông chìm (một ô cho mỗi slime bên dưới), hai dải ruy băng
   * satin bắt chéo mang màu của LUẬT, mặt đồng hồ tròn màu kem in số ở chính giữa.
   *
   * Thứ tự đọc mà bản vẽ phải giữ: SỐ trước, RUY BĂNG ngay sau, khuôn socola chỉ là nền.
   */
  private buildChocoBox(box: LiveBox, x: number, y: number, S: number) {
    const n = box.def.n;
    // BAKE, đừng vẽ trực tiếp: một Graphics là hình học nộp lại MỖI KHUNG HÌNH, mà tấm 5×5 là
    // ~75 rounded-rect + hai dải + mặt đồng hồ. Nướng thành texture một lần rồi dán Image thì
    // hộp chỉ còn đúng một sprite — cùng cách makeTileTexture làm với ô bàn cờ.
    //
    // Nướng ở ĐỘ PHÂN GIẢI CỐ ĐỊNH (96px cho mỗi ô khuôn) chứ không theo S, nên texture giống
    // hệt nhau ở mọi level và dùng lại được; mọi kích thước bên dưới đều là TỈ LỆ của cạnh.
    const key = `choco-${n}-${box.def.ribbon}`;
    // 96px cho mỗi ô khuôn, nhưng CHẶN TRẦN 768: hộp 11×11 sẽ là texture 1056² = 4.5MB VRAM cho
    // một thứ hiếm khi chiếm quá 1/3 bề ngang bàn. Ở 768 thì ô khuôn vẫn còn ~70px, thừa nét.
    const T = Math.min(768, 96 * n);
    if (!this.textures.exists(key)) this.bakeChocoTexture(key, n, box.def.ribbon, T);
    // Texture cao hơn rộng (nắp T×T + mặt trước). Vẽ ở đúng tỉ lệ đó, rồi kéo origin lên sao cho
    // TÂM NẮP — chứ không phải tâm ảnh — rơi vào tâm container, tức đúng giữa n² ô nó phủ.
    const fr = this.cell * CHOCO_FRONT; // khớp `front = (T/n)·CHOCO_FRONT` lúc nướng, vì S = n·cell
    const img = this.add.image(0, 0, key)
      .setDisplaySize(S, S + fr)
      .setOrigin(0.5, (S / 2) / (S + fr));

    // Bán kính mặt đồng hồ = TỈ LỆ của cạnh, giống hệt công thức trong bakeChocoTexture, để
    // con số (một Text thật, luôn nét) rơi đúng vào giữa mặt kem đã nướng sẵn.
    const R = S * CHOCO_DIAL(n);
    const digits = String(Math.max(1, box.def.count)).length;
    // Con số TRẮNG VIỀN SẪM, ngồi TRÊN viên đá (bố cục lấy từ ảnh mẫu user gửi 2026-08-14).
    // Trắng-viền-đen đọc được trên MỌI tông nắp — mà nắp giờ đổi màu theo ruy băng, nên một màu
    // chữ cố định như nâu #4a2a16 sẽ chìm ngay khi ruy băng là màu sẫm.
    // Chữ to hơn hẳn bản cũ: nó là thứ dễ đọc nhất trên hộp, không phải viên đá.
    const num = this.add
      .text(0, -R * 0.72, String(box.def.count), {
        fontFamily: "Arial, sans-serif", fontStyle: "bold",
        fontSize: `${Math.round(R * (digits >= 3 ? 1.0 : digits === 2 ? 1.25 : 1.45))}px`,
        color: "#ffffff",
        stroke: "#2a1810",
        strokeThickness: Math.max(3, Math.round(R * 0.16)),
      })
      .setOrigin(0.5);

    const cont = this.add.container(x, y, [img, num]);
    cont.setSize(S, S);
    // Nâng trên ô bàn cờ (depth 0) để MẶT TRƯỚC không bị hàng slime ngay dưới che mất — buildBoard
    // dựng theo hàng nên hàng dưới sinh sau và mặc định vẽ đè lên. Vẫn dưới xe (DEPTH_CAR=2).
    cont.setDepth(1);
    cont.setData("choco", true);
    box.cont = cont;
    box.num = num;
  }

  /**
   * Bốn tông thân hộp, lấy từ MÀU RUY BĂNG (user 2026-08-14: "socola bên ngoài cũng nên cùng
   * màu, nhạt hơn chút so với ruy băng"). Cả hộp mang màu của luật, ruy băng là bản đậm nhất
   * nên vẫn nổi lên trên.
   *
   * "Nhạt" = vừa GIẢM BÃO HOÀ vừa SÁNG HƠN ruy băng.
   *
   * ⚠ Bản đầu chỉ giảm bão hoà và ĐÓNG CỨNG độ sáng ở 0.76. Với ruy băng sáng (xanh trời id15
   * có V≈0.94) thì nắp hoá ra TỐI HƠN HẲN ruy băng — user 2026-08-14: "màu của hộp hơi tối hơn
   * nhiều so với màu của ruybang". Nên độ sáng phải NEO VÀO CHÍNH V CỦA RUY BĂNG: nắp kéo lên
   * phía trắng, khung kéo xuống phía đen. Làm vậy thì công thức đúng cho cả ruy băng sáng lẫn
   * tối, thay vì đúng cho một khoảng rồi hỏng ở khoảng kia.
   *
   * Nắp SÁNG HƠN ruy băng, khung + mặt trước SẪM HƠN — nắp sáng nằm trong khung sẫm mới ra
   * "tấm panel nổi lên", đúng bố cục ảnh mẫu.
   * Màu gần xám (bão hoà < 0.12) không có tông màu để mượn → trả về nâu socola gốc.
   */
  private chocoTones(ribbon: number) {
    const BROWN = { rim: 0x3a2113, groove: 0x4a2a16, base: 0x69401f, face: 0x804f28 };
    if (ribbon < 0 || !COLORS[ribbon]) return BROWN; // cầu vồng: không có một màu để mượn
    const c = COLORS[ribbon];
    const r = ((c >> 16) & 0xff) / 255, gg = ((c >> 8) & 0xff) / 255, b = (c & 0xff) / 255;
    const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), dl = mx - mn;
    if (mx < 0.001 || dl / mx < 0.12) return BROWN; // trắng / xám / đen
    let h = 0;
    if (dl > 0) {
      if (mx === r) h = ((gg - b) / dl + 6) % 6;
      else if (mx === gg) h = (b - r) / dl + 2;
      else h = (r - gg) / dl + 4;
      h *= 60;
    }
    const S0 = dl / mx, V0 = mx; // bão hoà & độ sáng GỐC của ruy băng
    const hsv = (v: number, s: number) => {
      const cc = v * s, x = cc * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - cc;
      const [rr2, gg2, bb2] = h < 60 ? [cc, x, 0] : h < 120 ? [x, cc, 0] : h < 180 ? [0, cc, x]
        : h < 240 ? [0, x, cc] : h < 300 ? [x, 0, cc] : [cc, 0, x];
      return (Math.round((rr2 + m) * 255) << 16) | (Math.round((gg2 + m) * 255) << 8) | Math.round((bb2 + m) * 255);
    };
    const up = (k: number) => Math.min(0.97, V0 + (1 - V0) * k); // kéo về phía TRẮNG
    return {
      rim: hsv(Math.max(0.26, V0 * 0.56), S0 * 0.8),  // khung + mặt trước: sẫm để đóng khung
      groove: hsv(Math.max(0.40, V0 * 0.8), S0 * 0.6),
      base: hsv(up(0.3), S0 * 0.42),
      face: hsv(up(0.58), S0 * 0.3),                  // NẮP: sáng hơn ruy băng, bão hoà thấp
    };
  }

  /** Hình bo góc vẽ bằng arcTo — `ctx.roundRect` chưa chắc có ở mọi WebView Android. */
  private static roundPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /**
   * KHỐI 2.5D dùng chung cho HỘP SOCOLA và Ô BÀN CỜ (user 2026-08-14: "thử vẽ lại ô vuông, dùng
   * chung style khối với socola"). Vẽ bóng đổ → thân → mặt trước → viền nắp → mặt nắp, rồi trả
   * lại vùng NẮP để nơi gọi vẽ tiếp thứ của riêng nó (quai + viên đá, hay mặt slime).
   *
   * MỘT HÀM CHO CẢ HAI là điểm chính. Trước đó hộp vẽ tay còn ô gọi drawVoxelCube — cùng ngôn
   * ngữ nhưng hai bộ hằng số, tức sửa một bên là hai bên lệch nhau mà không ai biết.
   *
   * Nguồn sáng TRÊN-TRÁI ở mọi chỗ: bóng đổ xuống-phải, vát sáng ở mép trên và mép trái.
   */
  private drawBlock(
    ctx: CanvasRenderingContext2D,
    x: number, y: number, w: number, lidH: number, front: number,
    tone: { rim: number; face: number },
  ) {
    const R = GameScene.roundPath;
    const hx = (c: number) => `#${c.toString(16).padStart(6, "0")}`;
    const rr = w * 0.055;
    const H = lidH + front;

    R(ctx, x + w * 0.02, y + front * 0.5, w - w * 0.02, H - front * 0.1, rr);
    ctx.fillStyle = "rgba(20,10,16,0.30)"; ctx.fill();                       // bóng đổ xuống-phải
    R(ctx, x, y, w, H, rr);
    ctx.fillStyle = hx(shade(tone.rim, 0.72)); ctx.fill();                   // thân (lộ ra ở viền)
    const fg = ctx.createLinearGradient(0, y + lidH - rr, 0, y + H);         // mặt trước, vát dần
    fg.addColorStop(0, hx(tone.rim));
    fg.addColorStop(1, hx(shade(tone.rim, 0.66)));
    R(ctx, x + w * 0.012, y + lidH - rr, w - w * 0.024, front + rr, rr * 0.9);
    ctx.fillStyle = fg; ctx.fill();

    R(ctx, x, y, w, lidH, rr); ctx.fillStyle = hx(tone.rim); ctx.fill();     // viền quanh nắp
    const ins = w * 0.022;
    R(ctx, x + ins, y + ins, w - ins * 2, lidH - ins * 2, rr * 0.85);
    ctx.fillStyle = hx(tone.face); ctx.fill();                              // mặt nắp

    // lớp bọc bóng: quầng sáng trên-trái + nửa dưới chìm
    const glow = ctx.createRadialGradient(x + w * 0.36, y + lidH * 0.24, 0, x + w * 0.36, y + lidH * 0.24, w * 0.72);
    glow.addColorStop(0, "rgba(255,255,255,0.22)");
    glow.addColorStop(1, "rgba(255,255,255,0)");
    ctx.save(); R(ctx, x, y, w, lidH, rr); ctx.clip();
    ctx.fillStyle = glow; ctx.fillRect(x, y, w, lidH);
    const dim = ctx.createLinearGradient(0, y + lidH * 0.42, 0, y + lidH);
    dim.addColorStop(0, "rgba(0,0,0,0)");
    dim.addColorStop(1, "rgba(0,0,0,0.20)");
    ctx.fillStyle = dim; ctx.fillRect(x, y, w, lidH);
    ctx.restore();
    return { rr, ins };
  }

  /** Vát cạnh + khe nắp/mặt trước. Gọi SAU CÙNG nên nằm trên mọi thứ vẽ lên nắp. */
  private blockBevel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, lidH: number, rr: number) {
    ctx.fillStyle = "rgba(255,255,255,0.30)";
    ctx.fillRect(x + rr * 0.6, y + lidH * 0.008, w - rr * 1.2, lidH * 0.016);
    ctx.fillRect(x + w * 0.008, y + rr * 0.6, w * 0.014, lidH - rr * 1.2);
    // Khe sẫm giữa nắp và mặt trước — chính nó làm mắt đọc ra "nắp cao hơn", không phải bóng đổ.
    ctx.fillStyle = "rgba(0,0,0,0.34)";
    ctx.fillRect(x + rr * 0.4, y + lidH - lidH * 0.018, w - rr * 0.8, lidH * 0.018);
  }

  /**
   * Ô BÀN CỜ kiểu HẠT NHỰA BÓNG (user 2026-08-14 gửi ảnh game mẫu: "trông nét như kiểu này").
   *
   * ⚠ ĐÃ THỬ VÀ ĐÃ BỊ BỎ MỘT LẦN. CLAUDE.md ghi: 2026-08-01 thử 3 bản tile "3D jelly/bead" theo
   * game mẫu, cả ba đều NHIỄU Ở CỠ Ô NHỎ, user quyết quay về bản phẳng. Lần này user tự yêu cầu
   * lại nên làm tiếp, nhưng nguyên nhân cũ chưa mất:
   *
   *   game mẫu   bàn ~15 ô ngang trên màn 590px  →  ô ~39px
   *   bàn ở đây  25-39 ô ngang trên khung 480px  →  ô 11-17px
   *
   * Viền đậm + chấm sáng ở 17px thì đọc được; ở 11px (bàn 39×39) thì viền nuốt mất ruột ô.
   * Nên mọi số đo dưới đây là TỈ LỆ của cạnh ô, và viền có TRẦN THEO PIXEL để bàn to không bị
   * viền ăn hết. Phải nhìn ở CẢ bàn 25×25 lẫn 39×39 trước khi chốt.
   */
  /**
   * Ô ĐÁ vẽ bằng ĐÚNG khối của ô slime (user 2026-08-18: "design lại ô slime đá theo style như
   * các slime ô vuông hiện tại, trước là tôi dùng ảnh").
   *
   * Trước đây đá là PNG `art/rock-hard.png`, nên nó không ăn nhập gì với ô slime: khác tỉ lệ
   * nắp/thân, khác độ bo góc, khác kiểu bắt sáng. Dựng tại chỗ thì hai loại ô luôn khớp nhau dù
   * sau này có đổi `VOXEL_BODY` hay độ bo.
   *
   * Ba chỗ CỐ Ý khác ô slime, để mắt đọc ra "đá" chứ không phải "một viên kẹo màu xám":
   *   • KHÔNG có chấm sáng bóng — thứ làm ô slime trông như hạt nhựa; đá chỉ có một dải sáng mờ.
   *   • Mặt nắp rắc đốm sẫm/nhạt — vân đá, đủ để thấy ở cỡ ô 11px mà không thành nhiễu.
   *   • Sắc lạnh hơi ngả xanh, tách khỏi dải nâu-tan của bàn và của mọi màu slime.
   */
  private makeRockTile(key: string, size = 128) {
    if (this.textures.exists(key)) this.textures.remove(key);
    const tex = this.textures.createCanvas(key, size, size);
    const ctx = tex?.getContext();
    if (!tex || !ctx) return;
    const R = GameScene.roundPath;
    const hx = (c: number) => `#${c.toString(16).padStart(6, "0")}`;
    const STONE = 0x9aa0ad;                      // xám ngả xanh
    const m = size * 0.04;
    const w = size - m * 2;
    const lidH = w / (1 + VOXEL_BODY);           // cùng tỉ lệ nắp/thân với ô slime
    const rr = w * 0.24;                         // cùng độ bo góc
    const bw = Math.max(size * 0.03, 1);

    R(ctx, m, m, w, w, rr); ctx.fillStyle = hx(shade(STONE, 0.24)); ctx.fill();
    const fg = ctx.createLinearGradient(0, m + lidH, 0, m + w);
    fg.addColorStop(0, hx(shade(STONE, 0.58)));
    fg.addColorStop(1, hx(shade(STONE, 0.38)));
    R(ctx, m + bw, m + lidH - rr, w - bw * 2, w - lidH - bw + rr, rr * 0.9);
    ctx.fillStyle = fg; ctx.fill();
    R(ctx, m + bw, m + bw, w - bw * 2, lidH - bw, rr * 0.9);
    ctx.fillStyle = hx(STONE); ctx.fill();

    ctx.save(); R(ctx, m + bw, m + bw, w - bw * 2, lidH - bw, rr * 0.9); ctx.clip();
    // Dải sáng mờ thay cho khối cầu bóng của ô slime.
    const g = ctx.createLinearGradient(m, m, m + w, m + lidH);
    g.addColorStop(0, "rgba(255,255,255,0.16)");
    g.addColorStop(0.6, "rgba(255,255,255,0.01)");
    g.addColorStop(1, "rgba(0,0,0,0.20)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
    // Vân đá: đốm cố định (không random) để mọi ô đá trông giống nhau, và để bản dựng lại
    // luôn ra đúng một hình — ô nhấp nháy giữa các lần tải là lỗi khó truy nhất.
    const spots: [number, number, number, string][] = [
      [0.30, 0.34, 0.10, "rgba(0,0,0,0.16)"], [0.62, 0.28, 0.07, "rgba(255,255,255,0.16)"],
      [0.72, 0.52, 0.09, "rgba(0,0,0,0.13)"], [0.44, 0.60, 0.06, "rgba(255,255,255,0.11)"],
      [0.22, 0.62, 0.05, "rgba(0,0,0,0.11)"],
    ];
    for (const [px, py, pr, fill] of spots) {
      ctx.beginPath();
      ctx.ellipse(m + w * px, m + lidH * py, w * pr, lidH * pr * 0.9, 0.4, 0, Math.PI * 2);
      ctx.fillStyle = fill; ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = "rgba(0,0,0,0.32)";
    ctx.fillRect(m + rr * 0.5, m + lidH - Math.max(size * 0.012, 0.6), w - rr, Math.max(size * 0.012, 0.6));
    tex.refresh();
  }

  private makeBeadTile(key: string, col: number, size = 128) {
    if (this.textures.exists(key)) this.textures.remove(key);
    const tex = this.textures.createCanvas(key, size, size);
    const ctx = tex?.getContext();
    if (!tex || !ctx) { this.makeChocoStyleTile(key, col, size); return; }
    const R = GameScene.roundPath;
    const hx = (c: number) => `#${c.toString(16).padStart(6, "0")}`;
    const m = size * 0.04;                       // khe giữa hai ô
    const w = size - m * 2;
    // THÂN 2.5D: nắp cao lidH, mặt trước chiếm phần còn lại — cùng tỉ lệ 1/(1+VOXEL_BODY) mà ô
    // voxel vẫn dùng, nên cỡ ô không đổi một pixel. Bản bead đầu tiên bỏ mất phần này và ra ô
    // dẹt (user 2026-08-14: "bỏ phần thân kiểu 2D à").
    const lidH = w / (1 + VOXEL_BODY);
    const rr = w * 0.24;                         // bo góc mạnh → ra dáng hạt
    // Viền sẫm dày theo tỉ lệ, có SÀN 1px: bàn 39×39 chỉ có ô ~11px, viền mảnh hơn 1px thì mất
    // hẳn nét, mà dày quá thì nuốt ruột ô.
    const bw = Math.max(size * 0.03, 1);

    // 1) cả khối (nắp + mặt trước) tô bằng tông SẪM NHẤT — chỗ còn lộ ra chính là viền
    R(ctx, m, m, w, w, rr); ctx.fillStyle = hx(shade(col, 0.26)); ctx.fill();
    // 2) mặt trước: sẫm hơn nắp, sáng dần lên phía nắp
    const fg = ctx.createLinearGradient(0, m + lidH, 0, m + w);
    fg.addColorStop(0, hx(shade(col, 0.62)));
    fg.addColorStop(1, hx(shade(col, 0.42)));
    R(ctx, m + bw, m + lidH - rr, w - bw * 2, w - lidH - bw + rr, rr * 0.9);
    ctx.fillStyle = fg; ctx.fill();
    // 3) nắp = mặt hạt, màu thật
    R(ctx, m + bw, m + bw, w - bw * 2, lidH - bw, rr * 0.9);
    ctx.fillStyle = hx(col); ctx.fill();

    // 4) khối cầu trên mặt nắp + chấm sáng — thứ làm mắt đọc ra "hạt nhựa bóng"
    ctx.save(); R(ctx, m + bw, m + bw, w - bw * 2, lidH - bw, rr * 0.9); ctx.clip();
    // Độ bóng hạ một nấc (user 2026-08-14: "giảm độ bóng xuống 1 chút xíu"). Giữ nguyên hình
    // dạng — vẫn khối cầu + chấm sáng lệch trên-trái — chỉ nhạt đi, vì ở ô 11-17px thì chấm
    // sáng quá gắt làm màu thật của ô bị bạc đi.
    const g = ctx.createLinearGradient(m, m, m + w, m + lidH);
    g.addColorStop(0, "rgba(255,255,255,0.26)");
    g.addColorStop(0.55, "rgba(255,255,255,0.02)");
    g.addColorStop(1, "rgba(0,0,0,0.18)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
    ctx.beginPath();
    ctx.ellipse(m + w * 0.33, m + lidH * 0.32, w * 0.17, lidH * 0.15, -0.7, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,255,255,0.52)"; ctx.fill();
    ctx.restore();
    // 5) khe sẫm giữa nắp và mặt trước — chính nó làm nắp đọc ra là cao hơn
    ctx.fillStyle = "rgba(0,0,0,0.30)";
    ctx.fillRect(m + rr * 0.5, m + lidH - Math.max(size * 0.012, 0.6), w - rr, Math.max(size * 0.012, 0.6));
    tex.refresh();
  }

  /**
   * Ô BÀN CỜ vẽ bằng ĐÚNG khối của hộp socola (thử theo yêu cầu user 2026-08-14).
   * Bật/tắt bằng CHOCO_STYLE_TILES; tắt thì quay về makeVoxelTileTexture như cũ.
   *
   * ⚠ TEXTURE PHẢI VUÔNG. Hộp socola được phép cao hơn rộng vì buildChocoBox bù bằng origin
   * lệch, còn ô bàn cờ thì makeKey/runner/zipToCar đều coi là vuông — đổi tỉ lệ ở đây là lệch
   * cả bàn. Nên khối nhét GỌN trong ô vuông: nắp cao lidH, mặt trước chiếm phần còn lại, đúng
   * tỉ lệ 1/(1+VOXEL_BODY) mà drawVoxelCube vẫn dùng.
   */
  private makeChocoStyleTile(key: string, col: number, size = 128) {
    if (this.textures.exists(key)) this.textures.remove(key);
    const tex = this.textures.createCanvas(key, size, size);
    const ctx = tex?.getContext();
    if (!tex || !ctx) { this.makeVoxelTileTexture(key, col, size); return; }
    const m = size * 0.05;
    const w = size - m * 2;
    const lidH = w / (1 + VOXEL_BODY);
    const front = w - lidH;
    // Mặt nắp GIỮ NGUYÊN màu palette — ô bàn cờ phải đọc đúng màu của nó; chỉ viền và mặt trước
    // sẫm đi để ra khối. Khác hẳn hộp socola, nơi nắp cố tình nhạt hơn ruy băng.
    const { rr } = this.drawBlock(ctx, m, m, w, lidH, front, { rim: shade(col, 0.6), face: col });
    this.blockBevel(ctx, m, m, w, lidH, rr);
    tex.refresh();
  }

  /**
   * Nướng mặt tấm socola. Mọi số đo là tỉ lệ của cạnh `T`.
   *
   * Vẽ trên CANVAS chứ không phải Phaser Graphics vì cần GRADIENT THẬT: bản Graphics phải chồng
   * 16 hình bầu dục alpha 0.014 mới giả được rìa mềm, canvas có createRadialGradient.
   * Không có canvas (test/headless) thì rơi về bản Graphics phẳng bên dưới.
   */
  private bakeChocoTexture(key: string, n: number, ribbon: number, T: number) {
    if (this.textures.exists(key)) this.textures.remove(key);
    // Texture CAO HƠN RỘNG: nắp là ô vuông T×T phủ đúng n² ô bàn, mặt trước thò thêm `front`
    // xuống dưới. buildChocoBox bù lại bằng origin lệch, để nắp vẫn nằm đúng chỗ.
    const front = Math.round((T / n) * CHOCO_FRONT);
    const tex = this.textures.createCanvas(key, T, T + front);
    const ctx = tex?.getContext();
    if (!tex || !ctx) { this.bakeChocoFlat(key, n, ribbon, T); return; }

    const S = T;
    const tone = this.chocoTones(ribbon);
    const hx = (c: number) => `#${c.toString(16).padStart(6, "0")}`;
    const dk = (c: number, f: number) => shade(c, f);

    // ---- KHỐI: dùng CHUNG hàm với ô bàn cờ (user 2026-08-14: "lấy cách vẽ khối socola làm
    // chuẩn"). Nắp phủ đúng n² ô, mặt trước thò xuống dưới.
    // NẮP LÀ MỘT MẢNG LIỀN, không chia ô: lưới n² ô trước đây là để đọc được hộp giấu bao nhiêu
    // slime, nhưng ở cỡ 8×8 nó thành 64 ô lấm tấm tranh chỗ với quai và con số — mà hai thứ đó
    // mới là LUẬT. Cỡ hộp vẫn đọc được từ chính diện tích nó chiếm.
    const { rr, ins } = this.drawBlock(ctx, 0, 0, S, S, front, tone);
    const fx = ins, fw = S - ins * 2;
    const u = fw / n; // đơn vị cho bề rộng quai bên dưới

    // ---- ruy băng: một dải NGANG + một dải DỌC, mỗi dải rộng đúng một ô khuôn, neo vào TÂM
    // hình học nên n chẵn (hai dải cắt ở khe) hay lẻ (cắt giữa ô) đều đúng.
    const mid = (n - 1) / 2;
    const bw = u * 1.02;
    const b0 = fx + mid * u - (bw - u) / 2;
    const rain = ribbon === RAINBOW;
    // ⚠ QUANG PHỔ LẶP 2 LẦN: mặt đồng hồ che khúc giữa, trải một lần thì mỗi CÁNH chỉ còn 3-4
    // màu — đọc ra "hộp hai màu" chứ không ra cầu vồng.
    const HUES = [0, 1, 2, 3, 4, 5, 6, 7], SEG = HUES.length * 2;
    const band = (bx: number, by: number, w: number, h: number, horiz: boolean) => {
      if (!rain) { ctx.fillStyle = hx(COLORS[ribbon] ?? 0xffffff); ctx.fillRect(bx, by, w, h); }
      else for (let i = 0; i < SEG; i++) {
        ctx.fillStyle = hx(COLORS[HUES[i % HUES.length]]);
        if (horiz) ctx.fillRect(bx + (w * i) / SEG, by, w / SEG + 0.6, h);
        else ctx.fillRect(bx, by + (h * i) / SEG, w, h / SEG + 0.6);
      }
      // satin: gradient vắt NGANG THÂN quai — sáng ở giữa, sẫm dần ra hai mép, nên quai trông
      // như một sợi cuộn tròn chứ không phải một vệt sơn dẹt.
      const s = horiz ? ctx.createLinearGradient(0, by, 0, by + h) : ctx.createLinearGradient(bx, 0, bx + w, 0);
      s.addColorStop(0, "rgba(0,0,0,0.28)");
      s.addColorStop(0.28, "rgba(255,255,255,0.34)");
      s.addColorStop(0.55, "rgba(255,255,255,0.06)");
      s.addColorStop(1, "rgba(0,0,0,0.30)");
      ctx.fillStyle = s; ctx.fillRect(bx, by, w, h);
      // VIỀN SẪM hai mép quai (ảnh mẫu): thứ tách quai khỏi mặt hộp. Không có nó thì quai chỉ
      // như một mảng màu loang trên nắp, nhất là khi nắp đã cùng tông màu với quai.
      ctx.fillStyle = "rgba(0,0,0,0.42)";
      const t = Math.max(1, h * 0.055);
      if (horiz) { ctx.fillRect(bx, by, w, t); ctx.fillRect(bx, by + h - t, w, t); }
      else { ctx.fillRect(bx, by, t, h); ctx.fillRect(bx + w - t, by, t, h); }
    };
    band(fx, b0, fw, bw, true);
    ctx.fillStyle = "rgba(0,0,0,0.20)"; // bóng dải dọc hắt xuống dải ngang chỗ giao nhau
    ctx.fillRect(b0 - bw * 0.08, b0, bw * 1.16, bw);
    band(b0, fx, bw, fw, false);

    // ---- VIÊN ĐÁ ở giữa, thay cho mặt đồng hồ kem (user 2026-08-14 gửi ảnh mẫu).
    // Mặt kem có vành vàng + 12 vạch giờ là quá nhiều chi tiết cho một thứ chỉ để đỡ con số, và
    // nó kéo mắt khỏi chính con số. Viên đá tròn bóng thì gọn hơn, lại mang MÀU RUY BĂNG nên
    // nhắc lại luật một lần nữa ngay giữa hộp.
    // Đá nằm HƠI DƯỚI tâm, con số ngồi TRÊN nó — bố cục lấy từ ảnh mẫu.
    const R = S * CHOCO_DIAL(n), mx = S / 2, gy = S * 0.5 + R * 0.55;
    const gemCol = ribbon === RAINBOW ? 0xff4d6d : (COLORS[ribbon] ?? 0xff4d6d);
    const disc = (cx: number, cy: number, rad: number, fill: string) => {
      ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill();
    };
    disc(mx, gy + R * 0.12, R * 1.12, "rgba(0,0,0,0.30)");   // hốc đá
    disc(mx, gy, R * 1.02, hx(dk(gemCol, 0.45)));            // vành sẫm
    // Thân đá: gradient từ sáng ở trên-trái xuống sẫm ở dưới-phải → ra khối cầu, không phải đĩa.
    const gem = ctx.createRadialGradient(mx - R * 0.35, gy - R * 0.4, R * 0.05, mx, gy, R);
    gem.addColorStop(0, hx(0xffffff));
    gem.addColorStop(0.35, hx(gemCol));
    gem.addColorStop(1, hx(dk(gemCol, 0.6)));
    disc(mx, gy, R * 0.88, "#000"); ctx.fillStyle = gem;
    ctx.beginPath(); ctx.arc(mx, gy, R * 0.88, 0, Math.PI * 2); ctx.fill();
    // Chấm sáng nhỏ trên-trái = nguồn sáng, cùng hướng với cả hộp.
    ctx.save();
    ctx.beginPath(); ctx.ellipse(mx - R * 0.32, gy - R * 0.38, R * 0.30, R * 0.20, -0.6, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,255,255,0.75)"; ctx.fill();
    ctx.restore();

    // Vát cạnh vẽ SAU CÙNG nên nằm trên cả quai — cùng hàm với ô bàn cờ.
    this.blockBevel(ctx, 0, 0, S, S, rr);
    tex.refresh();
  }

  /** Bản phẳng dự phòng khi không tạo được canvas texture. Giữ nguyên bản Graphics đã dùng. */
  private bakeChocoFlat(key: string, n: number, ribbon: number, T: number) {
    const g = this.make.graphics({ x: 0, y: 0 }, false);
    const S = T;
    const rr = S * 0.055;
    const tone = this.chocoTones(ribbon);

    // Thân socola PHỦ KÍN 0..S — tấm đè đúng n² ô, không chừa lề, nên không có chỗ cho bóng đổ
    // ra ngoài. Chiều sâu lấy từ chính cái viền: cạnh sẫm lộ ra ~3% quanh mặt trên, thêm một
    // vệt sáng mảnh ở mép trên cho ra khối.
    g.fillStyle(tone.rim, 1);
    g.fillRoundedRect(0, 0, S, S, rr);
    g.fillStyle(0xffffff, 0.1);
    g.fillRoundedRect(S * 0.02, S * 0.012, S * 0.96, S * 0.03, rr * 0.4);
    const inset = S * 0.03;
    const fx = inset, fw = S - inset * 2;
    g.fillStyle(tone.groove, 1); // màu RÃNH giữa các ô — mặt ô sẽ nổi lên trên nền này
    g.fillRoundedRect(fx, fx, fw, fw, rr * 0.8);

    // n² ô vuông chìm — đúng một ô cho mỗi slime bên dưới, nên người chơi đọc được cỡ hộp
    const u = fw / n;
    const pad = u * 0.085;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const x0 = fx + c * u + pad, y0 = fx + r * u + pad, w = u - pad * 2;
        g.fillStyle(tone.base, 1);
        g.fillRoundedRect(x0, y0, w, w, u * 0.14);
        g.fillStyle(tone.face, 1); // mặt ô nổi (lệch lên trên-trái = ánh sáng từ trên xuống)
        g.fillRoundedRect(x0 + w * 0.07, y0 + w * 0.05, w * 0.86, w * 0.82, u * 0.12);
        g.fillStyle(0xffffff, 0.09);
        g.fillRoundedRect(x0 + w * 0.14, y0 + w * 0.12, w * 0.6, w * 0.24, u * 0.09);
      }
    }

    // ---- ruy băng: một dải NGANG + một dải DỌC, mỗi dải rộng đúng MỘT ô khuôn. n lẻ nên
    // chỗ hai dải cắt nhau rơi đúng ô giữa, và mặt đồng hồ ngồi lên ô đó.
    const mid = (n - 1) / 2;
    const bw = u * 1.02; // hơi tràn mép ô một chút cho ra dáng dải vải phủ lên
    const b0 = fx + mid * u - (bw - u) / 2;
    const rainbow = ribbon === RAINBOW;
    const ribCol = rainbow ? 0xffffff : (COLORS[ribbon] ?? 0xffffff);
    // Dải cầu vồng CHẠY QUA MỌI MÀU — vẽ thành từng đoạn màu kế tiếp nhau dọc theo dải.
    // ⚠ QUANG PHỔ PHẢI LẶP LẠI 2 LẦN: mặt đồng hồ che mất khúc giữa, nên nếu trải một lần
    // trên cả dải thì mỗi CÁNH chỉ còn 3-4 màu — đọc ra "hộp hai màu" chứ không ra cầu vồng.
    // Lặp 2 lần thì mỗi cánh vẫn quét đủ đỏ→hồng, và luật "màu nào cũng tính" hiện rõ.
    const HUES = [0, 1, 2, 3, 4, 5, 6, 7]; // đỏ→cam→vàng→lá→ngọc→lam→tím→hồng
    const SEG = HUES.length * 2;
    const band = (bx: number, by: number, w: number, h: number, horiz: boolean) => {
      if (!rainbow) { g.fillStyle(ribCol, 1); g.fillRect(bx, by, w, h); }
      else for (let i = 0; i < SEG; i++) {
        g.fillStyle(COLORS[HUES[i % HUES.length]], 1);
        if (horiz) g.fillRect(bx + (w * i) / SEG, by, w / SEG + 0.6, h);
        else g.fillRect(bx, by + (h * i) / SEG, w, h / SEG + 0.6);
      }
      // satin: một vệt sáng chạy dọc thân dải + hai mép sẫm
      g.fillStyle(0xffffff, 0.26);
      if (horiz) g.fillRect(bx, by + h * 0.16, w, h * 0.26);
      else g.fillRect(bx + w * 0.16, by, w * 0.26, h);
      g.fillStyle(0x000000, 0.22);
      if (horiz) { g.fillRect(bx, by, w, h * 0.07); g.fillRect(bx, by + h * 0.93, w, h * 0.07); }
      else { g.fillRect(bx, by, w * 0.07, h); g.fillRect(bx + w * 0.93, by, w * 0.07, h); }
    };
    // ---- BÓNG MỜ trên nền socola, TRƯỚC khi vẽ ruy băng.
    // Vì sao cần: màu nâu socola nằm ngay cạnh màu nâu id11 của bảng màu, nên tấm hộp dễ bị
    // đọc nhầm thành "một mảng slime nâu phải ăn" (user 2026-08-14). Ô bàn cờ là mặt PHẲNG mờ;
    // cho hộp một lớp bóng cong phủ ngang thì mắt phân loại ngay là VẬT THỂ BỌC KÍN, không phải
    // ô ăn được — phân biệt bằng CHẤT BỀ MẶT, không phải bằng màu, nên không phải đổi tông nâu.
    // Vẽ trước ruy băng để dải ruy băng giữ nguyên độ tươi (nó là LUẬT, phải đọc rõ nhất).
    //
    // ⚠ PHẢI CHỒNG NHIỀU LỚP, ĐỪNG VẼ MỘT HÌNH BẦU DỤC. Graphics không có gradient, nên một
    // fillEllipse alpha 0.10 ra một vệt VIỀN SẮC — nhìn như dán sticker chứ không ra mặt bóng
    // (đã dựng thử và thấy tận mắt). Chồng ~16 lớp alpha rất nhỏ, to dần ra ngoài, thì rìa tự
    // tan và mới thành quầng sáng. Nướng một lần nên số lớp không tốn gì lúc chạy.
    const soften = (cx: number, cy: number, w: number, h: number, col: number, steps = 16) => {
      for (let i = steps; i >= 1; i--) {
        const k = i / steps;
        g.fillStyle(col, 0.014);
        g.fillEllipse(cx, cy, w * k, h * k);
      }
    };
    soften(S * 0.38, S * 0.27, S * 1.0, S * 0.52, 0xffffff);  // quầng sáng vắt ngang nửa trên
    soften(S * 0.62, S * 0.82, S * 0.95, S * 0.44, 0x000000); // nửa dưới chìm → mặt cong

    band(fx, b0, fw, bw, true);   // ngang
    g.fillStyle(0x000000, 0.18);  // bóng của dải dọc hắt xuống dải ngang ở chỗ giao nhau
    g.fillRect(b0 - bw * 0.06, b0, bw * 1.12, bw);
    band(b0, fx, bw, fw, false);  // dọc (nằm trên, như nút thắt thật)

    // Vệt bóng mảnh vắt qua CẢ ruy băng — thứ khiến toàn bộ hộp trông như có một lớp bọc bóng
    // phủ lên trên, thay vì socola và ruy băng là hai miếng dán rời nhau.
    soften(S * 0.32, S * 0.17, S * 0.78, S * 0.17, 0xffffff, 12);

    // ---- mặt đồng hồ kem. Con số KHÔNG nướng vào đây (nó đếm ngược) — buildChocoBox đặt một
    // Text lên đúng tâm này, dùng CHUNG công thức bán kính CHOCO_DIAL.
    const R = S * CHOCO_DIAL(n);
    const mx = S / 2;
    g.fillStyle(0x000000, 0.25);
    g.fillCircle(mx, mx + R * 0.1, R * 1.03);
    g.fillStyle(0xe0b055, 1);
    g.fillCircle(mx, mx, R); // vành vàng
    g.fillStyle(0xf7ecd2, 1);
    g.fillCircle(mx, mx, R * 0.88); // mặt kem
    g.fillStyle(0xc9a06a, 0.55);
    for (let i = 0; i < 12; i++) { // vạch giờ — đủ để đọc ra "mặt đồng hồ", chưa tới mức rối
      const a = (Math.PI * 2 * i) / 12;
      g.fillCircle(mx + Math.sin(a) * R * 0.72, mx - Math.cos(a) * R * 0.72, R * 0.045);
    }

    g.generateTexture(key, T, T);
    g.destroy();
  }

  /**
   * Một slime vừa rời bàn → trừ số cho MỌI hộp mà nó hợp lệ. Gọi từ đúng một chỗ (fireTo),
   * tức là mọi đường ăn slime — tia, Magnet, đường ăn nhanh — đều tính như nhau.
   *
   * KHÔNG tính đá và gỗ: luật nói "slime". hitSoftRock/collectWood không đi qua đây.
   */
  private noteChocoCollect(color: number) {
    if (this.boxes.length === 0) return;
    for (const box of [...this.boxes]) {
      if (box.broken || !box.cont) continue; // !cont = đăng ký được nhưng buildBoard chưa dựng
      if (box.def.ribbon !== RAINBOW && box.def.ribbon !== color) continue;
      box.def.count -= 1;
      // KHÔNG vẽ vệt từ con slime vừa ăn tới hộp. Bản đầu có, để cho thấy CON NÀY trừ hộp KIA,
      // nhưng vệt đó trùng hệt vệt "xe bắn tia ăn slime" nên người chơi đọc thành XE ĐANG ĂN CẢ
      // TẤM SOCOLA (user 2026-08-14). Con số trên mặt đồng hồ nảy lên một cái là đủ phản hồi,
      // và nó nằm ngay trên hộp nên không thể hiểu nhầm sang xe.
      if (box.def.count <= 0) { this.breakChocoBox(box); continue; }
      box.num.setText(String(box.def.count));
      box.num.setScale(1.35);
      this.tweens.add({ targets: box.num, scale: 1, duration: 180, ease: "Back.out" });
    }
  }

  /** Hộp vỡ: quầng sáng + tia bắn ra từ tâm, rồi n² slime hiện LAN TỪ TÂM RA NGOÀI. */
  private breakChocoBox(box: LiveBox) {
    if (box.broken || !box.cont) return;
    box.broken = true;
    this.boxes.splice(this.boxes.indexOf(box), 1);
    const { cols } = this.level;
    const n = box.def.n;
    const cx = box.cont.x, cy = box.cont.y;
    const S = n * this.cell;

    // quầng sáng + tia từ tâm
    const glow = this.add.circle(cx, cy, S * 0.34, 0xffe9b0, 0.6).setDepth(DEPTH_RUNNER + 2);
    this.tweens.add({ targets: glow, scale: 2.1, alpha: 0, duration: 300, ease: "Quad.out", onComplete: () => glow.destroy() });
    for (let i = 0; i < 12; i++) {
      const a = (Math.PI * 2 * i) / 12;
      const ray = this.add.rectangle(cx, cy, S * 0.06, S * 0.5, 0xfff2c8, 0.85)
        .setOrigin(0.5, 1).setRotation(a).setDepth(DEPTH_RUNNER + 1);
      this.tweens.add({ targets: ray, scaleY: 1.7, scaleX: 0.2, alpha: 0, duration: 280, ease: "Quad.out", onComplete: () => ray.destroy() });
    }
    this.explode(cx, cy, S * 0.5, 14, 0x69401f, Math.max(4, Math.round(this.cell * 0.32)));
    this.tweens.add({ targets: box.cont, scale: 1.12, alpha: 0, duration: 200, ease: "Quad.out", onComplete: () => box.cont.destroy() });
    Audio.board();

    // Slime nhập vào bàn. keys[] được gán NGAY (không đợi tween) để tia và ô trống không
    // lệch nhau dù chỉ một khung hình; cái chạy theo nhịp chỉ là hiệu ứng hiện lên.
    const r0 = Math.floor(box.cells[0] / cols), c0 = box.cells[0] % cols;
    const mid = (n - 1) / 2;
    for (const ci of box.cells) {
      this.boxAt.delete(ci);
      const r = Math.floor(ci / cols), c = ci % cols;
      const { x, y } = this.cellCenter(r, c);
      const tile = this.hiddenSet.has(ci)
        ? this.makeHiddenKey(x, y, this.cell, this.level.board[ci], ci)
        : this.makeKey(this.level.board[ci], x, y, this.cell);
      if (!this.hiddenSet.has(ci) && this.level.layer2 && this.level.layer2[ci] >= 0) this.markTwoLayer(tile, this.cell);
      this.keys[ci] = tile;
      tile.setScale(0.1).setAlpha(0);
      // Cỡ 5×5 là 25 con ập xuống một nhịp — bật cùng lúc thì đọc thành GIẬT HÌNH. Cho hiện
      // lan theo vòng tính từ tâm (Chebyshev) để mắt đi theo chúng chui ra từ đống vụn.
      const ring = Math.max(Math.abs(r - (r0 + mid)), Math.abs(c - (c0 + mid)));
      this.tweens.add({
        targets: tile, scale: 1, alpha: 1, duration: 210, delay: 60 + ring * 75, ease: "Back.out",
        onStart: () => this.sparkle(x, y, COLORS[this.level.board[ci]] ?? 0xffffff),
      });
    }

    // Ô kề hộp có thể đã bị ăn sạch từ trước → slime "?" vừa lộ ra phải được mở ngay, đúng
    // như khi một ô cạnh nó bị dọn (revealHiddenAround bỏ qua ô còn nằm dưới hộp).
    if (this.hiddenSet.size) {
      const around: number[] = [];
      for (const ci of box.cells) {
        const r = Math.floor(ci / cols), c = ci % cols;
        for (const [rr2, cc2] of [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]] as const) {
          if (rr2 < 0 || cc2 < 0 || rr2 >= this.level.rows || cc2 >= cols) continue;
          const j = rr2 * cols + cc2;
          if (!this.keys[j]) around.push(j);
        }
      }
      if (around.length) this.revealHiddenAround(around);
    }

    // Bàn vừa đổi: xoá dấu "chuyến vừa rồi ăn được 0" của mọi xe và bắt auto-drive tính lại,
    // nếu không một xe đang chờ đúng màu vừa lộ ra vẫn bị coi là kẹt.
    this.boardSeq++;
  }

  // Build the ring of track nodes following the ROUNDED road (straight edges +
  // quarter-circle corners), counter-clockwise from the bottom-left. Matching the
  // road's corners keeps the cars on the tarmac as they turn.
  private buildTrack() {
    if (this.trackKind === "line") {
      // A single horizontal line: cars drive left→right, then park & re-enter.
      const y = this.beltTop;
      const n = Math.max(1, Math.round((this.beltRight - this.beltLeft) / TRACK_STEP));
      const nodes: TrackNode[] = [];
      for (let i = 0; i <= n; i++) {
        nodes.push({ x: this.beltLeft + ((this.beltRight - this.beltLeft) * i) / n, y });
      }
      this.track = nodes;
      this.startIndex = 0;
      return;
    }
    const left = this.beltLeft;
    const right = this.beltRight;
    const top = this.beltTop;
    const bottom = this.beltBottom;
    const r = this.roadRadius;
    const step = TRACK_STEP;
    const nodes: TrackNode[] = [];

    const line = (x0: number, y0: number, x1: number, y1: number) => {
      const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / step));
      for (let i = 0; i < n; i++) nodes.push({ x: x0 + ((x1 - x0) * i) / n, y: y0 + ((y1 - y0) * i) / n });
    };
    const arc = (cx: number, cy: number, a0: number, a1: number) => {
      const n = Math.max(1, Math.round((Math.abs(a1 - a0) * r) / step));
      for (let i = 0; i < n; i++) {
        const a = a0 + ((a1 - a0) * i) / n;
        nodes.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
      }
    };

    if (this.trackKind === "arch") {
      // Inverted-U (⊓), traversed COUNTER-CLOCKWISE like the loop: start at the
      // BOTTOM-RIGHT, up the right leg → across the top (right→left) → down the left
      // leg. One-way; the car parks at the bottom-left.
      line(right, bottom, right, top + r); // right leg ↑
      arc(right - r, top + r, 0, -Math.PI / 2); // TR bend (right→top)
      line(right - r, top, left + r, top); // top bar ←
      arc(left + r, top + r, -Math.PI / 2, -Math.PI); // TL bend (top→left)
      line(left, top + r, left, bottom); // left leg ↓
      nodes.push({ x: left, y: bottom }); // final node — park here
      this.track = nodes;
      this.startIndex = 0;
      return;
    }

    if (this.trackKind === "u") {
      // U (∪), matching buildRoadU: down the left leg → BL/BR bends along the bottom
      // → up the right leg. One-way; the car parks at the top-right.
      line(left, top, left, bottom - r); // left leg ↓
      arc(left + r, bottom - r, Math.PI, Math.PI / 2); // BL bend (left→bottom)
      line(left + r, bottom, right - r, bottom); // bottom bar →
      arc(right - r, bottom - r, Math.PI / 2, 0); // BR bend (bottom→right)
      line(right, bottom - r, right, top); // right leg ↑
      nodes.push({ x: right, y: top }); // final node — park here
      this.track = nodes;
      this.startIndex = 0;
      return;
    }

    // Full loop (square / rect): CCW from bottom-left, hugging the rounded corners.
    line(left + r, bottom, right - r, bottom); // bottom edge →
    arc(right - r, bottom - r, Math.PI / 2, 0); // BR corner
    line(right, bottom - r, right, top + r); // right edge ↑
    arc(right - r, top + r, 0, -Math.PI / 2); // TR corner
    line(right - r, top, left + r, top); // top edge ←
    arc(left + r, top + r, -Math.PI / 2, -Math.PI); // TL corner
    line(left, top + r, left, bottom - r); // left edge ↓
    arc(left + r, bottom - r, Math.PI, Math.PI / 2); // BL corner

    this.track = nodes;
    this.startIndex = 0;
  }

  // ---- Zone 2: waiting slots -----------------------------------------

  private buildSlots(topY: number) {
    this.slotY = topY + this.slotSize / 2;
    this.layoutSlots();
    if (this.trayMode && TRAY_BATCH && !this.slamMode) this.buildGoButton(); // slam: tap bays, no GO
  }

  // TRAY_BATCH: the GO button. Placeholder styling (user: "cần/button design sau"). The
  // bottom cluster is packed tight (bays almost touch the inventory), so it sits in the
  // RIGHT margin beside the bay row where there's guaranteed free space. Tapping launches
  // the whole batch. positionGoButton() keeps it beside the rightmost bay if the row grows.
  private buildGoButton() {
    const r = 24;
    const bg = this.add.circle(0, 0, r, 0x2ecc71, 1).setStrokeStyle(3, 0x1e8a4c, 1);
    bg.setInteractive({ useHandCursor: true });
    const label = this.add
      .text(0, 0, "GO", { fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "18px", color: "#ffffff" })
      .setOrigin(0.5);
    const btn = this.add.container(0, this.slotY, [bg, label]).setDepth(130);
    bg.on("pointerdown", () => this.launchBatch());
    this.goBtn = btn;
    this.goBtnBg = bg as unknown as Phaser.GameObjects.Rectangle;
    this.goBtnEnabled = true;
    this.positionGoButton();
    this.updateGoButton();
  }

  // Park the GO button just ABOVE the right end of the bay row, in the open strip between
  // the board and the bays. Anchored to fixed screen coords (NOT the bay geometry) so it
  // never shifts when the "Add" booster widens the row — with 6 bays the row spans almost
  // the full width and leaves no side margin, which used to make GO jump to the left.
  private positionGoButton() {
    if (!this.goBtn) return;
    const art = Math.round(this.slotSize * 1.5);
    this.goBtn.setPosition(GAME_W - 40, this.slotY - art / 2 - 30);
  }

  // Enable GO when the batch isn't running and at least one car sits in the bays; grey it
  // out (and ignore taps) otherwise. Cheap to call every frame — only restyles on change.
  private updateGoButton() {
    if (!this.goBtn || !this.goBtnBg) return;
    const hasCar = this.slots.some((s) => s !== null);
    const on = !this.batchRunning && hasCar && !this.won && !this.lost && !this.handMode && !this.magnetMode && !this.tutPaused;
    if (on === this.goBtnEnabled) return;
    this.goBtnEnabled = on;
    const bg = this.goBtnBg as Phaser.GameObjects.Rectangle;
    bg.setFillStyle(on ? 0x2ecc71 : 0x9aa0a6, 1);
    bg.setStrokeStyle(3, on ? 0x1e8a4c : 0x6b6f73, 1);
    this.goBtn.setAlpha(on ? 1 : 0.6);
  }

  // (Re)position the waiting bays for the current slotCount, creating any new tile
  // sprites and sliding already-parked cars to their shifted positions. Called on
  // build and again whenever the "Add" booster grows the row.
  private layoutSlots() {
    // Render the tile bigger than the logical slot so its dirt centre comfortably
    // holds a parked car. Space the bays so their grass borders slightly overlap
    // into one continuous strip, centered.
    // HAMSTER: ô chờ ĐƠN GIẢN — ô vuông trắng bo góc (user 2026-11-22: "để đơn giản giống lúc
    // nãy chứ không cần design có màu xanh như game cũ").
    const simple = !!this.crumb;
    if (simple) this.ensureSimpleSlotTexture();
    const art = simple ? Math.round(this.slotSize * 1.04) : Math.round(this.slotSize * 1.5);
    const pitch = simple ? Math.round(this.slotSize * 1.13) : art - 8;
    const totalW = (this.slotCount - 1) * pitch;
    const startX = (GAME_W - totalW) / 2;

    this.slotXs = [];
    for (let i = 0; i < this.slotCount; i++) {
      const x = startX + i * pitch;
      this.slotXs.push(x);
      if (this.slotTiles[i]) {
        this.slotTiles[i].setPosition(x, this.slotY);
      } else {
        this.slotTiles[i] = this.add
          .image(x, this.slotY, simple ? "slot-simple" : "slot")
          .setDisplaySize(art, art)
          .setDepth(-10);
      }
    }

    // slide any parked car to its (possibly shifted) bay
    for (let i = 0; i < this.slots.length; i++) {
      const v = this.slots[i];
      if (v?.container.scene) {
        this.tweens.add({
          targets: v.container,
          x: this.slotXs[i],
          y: this.slotY,
          duration: 220,
          ease: "Cubic.out",
        });
      }
    }
    if (this.goBtn) this.positionGoButton(); // keep GO beside the (possibly grown) bay row
  }

  // Flash the waiting bays red when they're ALL full — a warning that the next car
  // forced to park will overflow the queue and lose the level. Call after any change
  // to which bays are occupied.
  // SLAM: a bay whose reserved car is OUT on the ray shows a DIMMED "parked car" (its own
  // colour) so the slot reads as taken/busy. A bay holding a real PARKED (returned) car
  // shows nothing extra (the real car is there).
  private updateSlotLocks() {
    if (!this.slamMode) return;
    for (let i = 0; i < this.slots.length; i++) {
      const v = this.slots[i];
      const out = !!v && this.isOut(v);
      // HAMSTER: khối không rời ô chờ nên không cần "xe mờ" giữ chỗ — chỉ chạy bước tutorial.
      if (this.crumb) {
        if (out && this.tutStep === 11) {
          this.tutStep = 13;
          this.tutFloatTip(this.slotXs[i] ?? 0, this.slotY, tr(this.crumbText("tutBayLocked")));
        }
        continue;
      }
      let ghost = this.slotLocks[i];
      if (out && v) {
        const key = `car-${v.chest.color}`;
        const tex = this.textures.exists(key) ? key : "car-0";
        if (!ghost) {
          ghost = this.add.image(this.slotXs[i] ?? 0, this.slotY, tex).setOrigin(0.5).setDepth(DEPTH_RUNNER + 6).setAlpha(0.4);
          ghost.setDisplaySize(this.slotSize - 12, this.slotSize - 12);
          this.slotLocks[i] = ghost;
        }
        ghost.setTexture(tex).setPosition(this.slotXs[i] ?? ghost.x, this.slotY).setVisible(true);
        // Tutorial slam bước 2 (làm lại 2026-07-31): ghost khoá ô ĐẦU TIÊN vừa hiện → chỉ hiện
        // 1 chú thích NỔI, KHÔNG freeze, KHÔNG bắt bấm vào ô khoá (bản cũ kẹt ở đây vì ô khoá
        // không bấm được). Game vẫn chạy; đợi xe quay về (bước 13) mới spotlight tiếp.
        if (this.tutStep === 11) {
          this.tutStep = 13;
          this.tutFloatTip(this.slotXs[i] ?? 0, this.slotY, tr("tutBayLocked"));
        }
      } else if (ghost) {
        ghost.setVisible(false);
      }
    }
  }

  // SLAM idle nudge: after IDLE_NUDGE_MS with no launch, pulse a "tap me" marker on every
  // waiting car (queue front or parked bay) that could STILL collect if sent out now — a
  // gentle reminder the player has a useful move. Cleared the instant they act.
  private updateIdleNudge(now: number) {
    if (this.idleSince === 0) { this.idleSince = now; return; } // arm on first frame
    const suppress =
      this.tutStep > 0 || this.tutPaused || this.handMode || this.magnetMode ||
      this.won || this.lost || this.guideMode; // guide already points at the next move
    const idle = now - this.idleSince >= this.IDLE_NUDGE_MS;
    const want = (!suppress && idle) ? this.idleTapCandidates() : [];

    // Retire markers for cars no longer eligible.
    for (const [v, objs] of this.idleNudges) {
      if (!want.includes(v)) {
        objs.forEach((o) => { this.tweens.killTweensOf(o); o.destroy(); });
        this.idleNudges.delete(v);
      }
    }
    // Add / reposition markers for eligible cars.
    for (const v of want) {
      const cx = v.container.x;
      const cy = v.container.y - this.chestSize * 0.62;
      let objs = this.idleNudges.get(v);
      if (!objs) {
        const ring = this.add
          .circle(v.container.x, v.container.y, this.chestSize * 0.6)
          .setStrokeStyle(4, 0xffe14a, 0.95)
          .setDepth(DEPTH_TWINLINK + 1);
        this.tweens.add({ targets: ring, scale: 1.18, alpha: 0.25, duration: 720, yoyo: true, repeat: -1, ease: "Sine.inOut" });
        const hand = this.add
          .text(cx, cy, "👆", { fontSize: "26px" })
          .setOrigin(0.5)
          .setDepth(DEPTH_TWINLINK + 2);
        this.tweens.add({ targets: hand, y: cy + 10, duration: 560, yoyo: true, repeat: -1, ease: "Sine.inOut" });
        objs = [ring, hand];
        this.idleNudges.set(v, objs);
      } else {
        // Keep the marker glued to its car (queue/bay may shift while it lingers).
        const [ring, hand] = objs as [Phaser.GameObjects.Arc, Phaser.GameObjects.Text];
        ring.setPosition(v.container.x, v.container.y);
        hand.x = cx; // y is tween-driven around cy; nudge base only if it moved a lot
        if (Math.abs(hand.y - cy) > this.chestSize) hand.y = cy;
      }
    }
  }

  // Bay cars the player could usefully send out RIGHT NOW: a PARKED (returned) car in a
  // waiting bay whose colour is currently reachable and that has ray room. ONLY the bays —
  // the queue lineup is NOT nudged (user 2026-07-31: "chỉ nhắc khi xe ở hàng chờ").
  private idleTapCandidates(): ChestView[] {
    const out: ChestView[] = [];
    const onRay = this.active.length + this.pending.length;
    // Parked bay cars (a returned car sitting in its slot, not one out on the ray).
    for (const v of this.slots) {
      if (!v) continue;
      const outNow = this.isOut(v);
      if (outNow) continue;
      const group = this.groupOf(v).filter((m) => this.slots.includes(m));
      if (onRay + group.length > MAX_ON_TRACK) continue;
      if (this.bayCarLive(v)) out.push(v); // never nudge a car whose lap just proved futile
    }
    return out;
  }

  private updateSlotWarning() {
    // TRAY_BATCH: bays stay RESERVED (occupied) while the squad is out, but they LOOK empty
    // — don't flash the "full" warning during a run, only once cars have settled back.
    if (this.trayMode && TRAY_BATCH && this.batchRunning) {
      if (this.slotWarnActive) this.stopSlotWarning();
      return;
    }
    const occ = this.slots.reduce((n, s) => n + (s ? 1 : 0), 0);
    const full = this.slotCount > 0 && occ >= this.slotCount;
    if (full && !this.slotWarnActive) this.startSlotWarning();
    else if (!full && this.slotWarnActive) this.stopSlotWarning();
  }

  private startSlotWarning() {
    this.slotWarnActive = true;
    // The flag above still flips either way, so updateSlotWarning / stopSlotWarning and
    // every caller that clears the warning on a freed bay behave exactly as before — with
    // the rings off there is simply nothing drawn.
    if (!SLOT_WARNING_RINGS) return;
    const art = Math.round(this.slotSize * 1.5);
    for (let i = 0; i < this.slotCount; i++) {
      const ring = this.add
        .rectangle(this.slotXs[i], this.slotY, art - 6, art - 6)
        .setStrokeStyle(4, 0xff3b3b, 1)
        .setDepth(120);
      this.tweens.add({
        targets: ring,
        alpha: { from: 1, to: 0.12 },
        scale: { from: 1, to: 1.09 },
        duration: 440,
        yoyo: true,
        repeat: -1,
        ease: "Sine.inOut",
      });
      this.slotWarnG.push(ring);
    }
  }

  private stopSlotWarning() {
    this.slotWarnActive = false;
    for (const o of this.slotWarnG) {
      this.tweens.killTweensOf(o);
      o.destroy();
    }
    this.slotWarnG = [];
  }

  // Draws the moving cleats that make the Line read as a running conveyor.
  private animateBelt(dt: number) {
    const g = this.beltMarks;
    const N = this.track.length;
    if (!g || N === 0) return;
    this.beltOffset = (this.beltOffset + dt * BELT_SPEED) % N;
    g.clear();
    g.lineStyle(2.5, 0x5a5a76, 0.9);
    const half = this.beltThickness * 0.4;
    for (let k = 0; k < N; k += 2) {
      const p = (this.beltOffset + k) % N;
      const i = Math.floor(p) % N;
      const j = (i + 1) % N;
      const t = p - Math.floor(p);
      const ax = this.track[i].x;
      const ay = this.track[i].y;
      const bx = this.track[j].x;
      const by = this.track[j].y;
      const x = ax + (bx - ax) * t;
      const y = ay + (by - ay) * t;
      let dx = bx - ax;
      let dy = by - ay;
      const len = Math.hypot(dx, dy) || 1;
      dx /= len;
      dy /= len;
      const px = -dy;
      const py = dx;
      g.lineBetween(x - px * half, y - py * half, x + px * half, y + py * half);
    }
  }

  // ---- Zone 3: chest inventory ---------------------------------------

  private buildInventory(topY: number, perRow: number, visRows: number) {
    this.invVisRows = visRows;
    this.invTop = topY + 6 + this.chestSize / 2;
    const rowW = (perRow - 1) * (this.chestSize + this.invGapX);
    this.invStartX = (GAME_W - rowW) / 2;

    // Distribute chests into `perRow` vertical queues (columns), filling
    // row by row so each column is a stack the player draws from the top.
    this.invColumns = Array.from({ length: perRow }, () => [] as ChestView[]);
    const byPair = new Map<number, ChestView[]>();
    this.level.chests.forEach((chest, i) => {
      const view = this.makeChestView(chest, 0, 0);
      const hit = view.container.getData("hit") as Phaser.GameObjects.Rectangle;
      hit.on("pointerdown", () => this.launchFromInventory(view));
      this.invColumns[(chest.lane ?? i) % perRow].push(view); // lane: cột đặt tay ở trang design
      // Collect all cars sharing a pairId into ONE ordered group (2=twin, 3=triple, …).
      if (chest.pairId != null) {
        const list = byPair.get(chest.pairId) ?? [];
        list.push(view);
        byPair.set(chest.pairId, list);
      }
    });
    // Finalise the groups: point every member at the shared, ordered member list.
    for (const list of byPair.values()) {
      if (list.length < 2) continue; // a lone pairId isn't a group
      for (const v of list) v.group = list;
      this.carGroups.push(list);
    }

    this.applyInventoryMask();
    this.layoutInventory(false);
  }

  // Clip the inventory to `invVisRows` full rows plus a peek of the next.
  private applyInventoryMask() {
    const rowStep = this.chestSize + this.invGapY;
    const maskTop = this.invTop - this.chestSize / 2 - 4;
    const maskBottom =
      this.invTop + (this.invVisRows - 1) * rowStep + this.chestSize / 2 + this.invPeek;
    this.invMaskBottom = maskBottom; // twin-rope: don't rope to a car clipped below this
    const mg = this.make.graphics();
    mg.fillStyle(0xffffff, 1);
    mg.fillRect(0, maskTop, GAME_W, maskBottom - maskTop);
    this.invMaskG = mg;
    this.invMask = mg.createGeometryMask();
  }

  // Lay out the column queues. Only the top chest of each column is clickable;
  // rows 1 & 2 stay fully bright, only row 3+ is dimmed (and the mask makes it peek/hide).
  private layoutInventory(animate: boolean) {
    for (let j = 0; j < this.invColumns.length; j++) {
      const col = this.invColumns[j];
      const x = this.invStartX + j * (this.chestSize + this.invGapX);
      for (let r = 0; r < col.length; r++) {
        const view = col[r];
        const y = this.invTop + r * (this.chestSize + this.invGapY);
        const front = r === 0;

        const hit = view.container.getData("hit") as Phaser.GameObjects.Rectangle;
        if (front) hit.setInteractive({ useHandCursor: true });
        else hit.disableInteractive();
        if (front) this.revealBuried(view); // buried car flips face-up on reaching the front
        // rows 1 & 2 full; row 3+ dimmed. HAMSTER: chỉ mờ nhẹ để MÀU hàng 3 vẫn đọc được (user 2026-11-22).
        view.container.setAlpha(r <= 1 ? 1 : this.crumb ? 0.85 : 0.4);
        if (this.invMask) view.container.setMask(this.invMask);

        if (animate) {
          this.tweens.add({ targets: view.container, x, y, duration: 220, ease: "Cubic.out" });
        } else {
          view.container.setPosition(x, y);
        }
      }
    }
  }

  // ---- Zone 4: boosters ----------------------------------------------

  private buildBoosters(topY: number, boostH: number) {
    this.boostBarTop = topY;
    this.boostBarH = boostH;
    this.boostBar = this.add.container(0, 0).setDepth(30);
    this.drawBoosters();
  }

  // (Re)draw the four booster buttons reflecting unlock / owned-count / price state.
  private drawBoosters() {
    if (!this.boostBar) return;
    this.boostBar.removeAll(true);
    const topY = this.boostBarTop;
    // HAMSTER (user 2026-11-22): booster TO HƠN ~1.5× (52 → 78) trên nút tròn kem viền caramel,
    // icon chủ đề hamster (không còn hình xe).
    const size = Math.min(this.boostBarH - 26, 78);
    const iconY = topY + size / 2 + 2;
    const gap = 14;
    const totalW = BOOSTERS.length * size + (BOOSTERS.length - 1) * gap;
    const startX = (GAME_W - totalW) / 2 + size / 2;

    BOOSTERS.forEach((b, i) => {
      const x = startX + i * (size + gap);
      const unlocked = this.isBoosterUnlocked(b.key);
      const count = this.boosterCounts[b.key] ?? 0;
      const base = this.add.graphics();
      base.fillStyle(0xa8683a, unlocked ? 1 : 0.45).fillCircle(x, iconY + 4, size / 2);
      base.fillStyle(unlocked ? 0xfff4de : 0xd9cdb8, 1).fillCircle(x, iconY, size / 2);
      base.lineStyle(4, unlocked ? 0xe0a35c : 0xb8a88f, 1).strokeCircle(x, iconY, size / 2 - 2);
      this.boostBar!.add(base);
      const btn = this.add.image(x, iconY, b.img);
      btn.setScale((size * 0.74) / Math.max(btn.width, btn.height));
      this.boostBar!.add(btn);

      if (!unlocked) {
        // Locked until its unlock level: greyed out + lock + "Lv N".
        btn.setTint(0x555555).setAlpha(0.5);
        const lock = this.add.text(x, iconY, "🔒", { fontSize: "30px" }).setOrigin(0.5);
        const lv = this.add
          .text(x, iconY + size / 2 + 11, `Lv ${b.unlock}`, {
            fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "14px", color: "#7a5a3a",
          })
          .setOrigin(0.5);
        this.boostBar!.add(lock);
        this.boostBar!.add(lv);
        return;
      }

      // Unlocked → tappable.
      btn.setInteractive({ useHandCursor: true });
      btn.on("pointerdown", () => {
        this.tweens.add({ targets: btn, scale: btn.scale * 0.88, duration: 80, yoyo: true });
        this.runBooster(b.key);
      });
      // Owned-count badge on the icon's top-right corner — ALWAYS visible so the
      // player can see how many they have left right on the booster. Green when you
      // have some, red when empty.
      const bx = x + size / 2 - 3;
      const byy = iconY - size / 2 + 3;
      const dot = this.add.circle(bx, byy, 11, count > 0 ? 0x2f9f4a : 0xc0392b).setStrokeStyle(2, 0xffffff, 1);
      const dotN = this.add
        .text(bx, byy, String(count), {
          fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "13px", color: "#ffffff",
        })
        .setOrigin(0.5);
      this.boostBar!.add(dot);
      this.boostBar!.add(dotN);
      // (No price under the icon when empty — user 2026-08-02. The buy-confirm
      // modal that opens on tap shows the gold cost.)
    });
  }

  private runBooster(key: string) {
    // Out of stock → tapping offers to BUY one with gold (explicit confirm) instead
    // of using. Buying tops up the inventory; the player taps again to use it. This
    // keeps buying separate from using so a failed precondition can't waste gold.
    if (!this.tutPaused && this.isBoosterUnlocked(key) && (this.boosterCounts[key] ?? 0) <= 0) {
      this.promptBuyBooster(key);
      return;
    }

    // If this tap is completing a booster tutorial, drop its spotlight & unpause first.
    const tut = this.tutBooster && this.tutBooster.key === key ? this.tutBooster : undefined;
    if (tut) {
      this.tutBooster = undefined;
      this.clearTutHint();
    }

    if (key === "add") this.boosterAdd();
    else if (key === "hand") this.boosterHand();
    else if (key === "refresh") this.boosterRefresh();
    else if (key === "magnet") this.boosterMagnet();

    // Chain to the next just-unlocked booster's tutorial (only when several unlocked
    // at once — normally there's just one per level).
    if (tut && tut.idx < tut.list.length - 1) {
      this.time.delayedCall(450, () => this.showBoosterTutorials(tut.list, tut.idx + 1));
    }
  }

  // Confirm-and-buy one booster with gold (shown when the player taps an empty one).
  // On buy, +1 goes into the inventory; the player taps again to actually use it.
  private promptBuyBooster(key: string) {
    const def = BOOSTERS.find((b) => b.key === key)!;
    this.tutPaused = true; // freeze the board behind the modal (proper modal behaviour)
    const D = 400;
    const pw = 300;
    const ph = 226;
    const x0 = GAME_W / 2 - pw / 2;
    const y0 = GAME_H / 2 - ph / 2;
    const dim = this.add
      .rectangle(GAME_W / 2, GAME_H / 2, GAME_W, GAME_H, 0x000000, 0.6)
      .setDepth(D)
      .setInteractive();
    const panel = this.add.graphics().setDepth(D + 1);
    panel.fillStyle(0xf7edd0, 1);
    panel.fillRoundedRect(x0, y0, pw, ph, 20);
    panel.lineStyle(4, 0x8a5a12, 1);
    panel.strokeRoundedRect(x0, y0, pw, ph, 20);
    const objs: Phaser.GameObjects.GameObject[] = [dim, panel];

    const icon = this.add.image(GAME_W / 2, y0 + 56, def.img).setDisplaySize(60, 60).setDepth(D + 2);
    const title = this.add
      .text(GAME_W / 2, y0 + 104, trf("buyTitle", { name: tr(`boost_${key}_label`) }), {
        fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "20px", color: "#6a4a12",
      })
      .setOrigin(0.5)
      .setDepth(D + 2);
    const coin = this.add.circle(GAME_W / 2 - 22, y0 + 138, 11, 0xf9c22e).setStrokeStyle(2, 0xc98a10).setDepth(D + 2);
    const price = this.add
      .text(GAME_W / 2 - 6, y0 + 138, String(def.cost), {
        fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "19px", color: "#8a5a10",
      })
      .setOrigin(0, 0.5)
      .setDepth(D + 2);
    objs.push(icon, title, coin, price);

    const close = () => {
      objs.forEach((o) => o.destroy());
      this.tutPaused = false; // unfreeze
    };
    const no = this.add
      .text(GAME_W / 2 - 66, y0 + ph - 30, tr("cancel"), {
        fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "15px", color: "#ffffff",
        backgroundColor: "#b0392b", padding: { x: 16, y: 8 },
      })
      .setOrigin(0.5)
      .setDepth(D + 2)
      .setInteractive({ useHandCursor: true });
    const yes = this.add
      .text(GAME_W / 2 + 56, y0 + ph - 30, tr("buy"), {
        fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "15px", color: "#ffffff",
        backgroundColor: "#3a8a3a", padding: { x: 24, y: 8 },
      })
      .setOrigin(0.5)
      .setDepth(D + 2)
      .setInteractive({ useHandCursor: true });
    objs.push(no, yes);

    no.on("pointerdown", () => close());
    dim.on("pointerdown", () => close());
    yes.on("pointerdown", () => {
      if (this.gold < def.cost) {
        close();
        this.toast(trf("needGold", { n: def.cost }));
        return;
      }
      this.addGold(-def.cost);
      this.boosterCounts[key] = (this.boosterCounts[key] ?? 0) + 1;
      this.saveBoosterCounts();
      this.drawBoosters();
      close();
      this.toast(trf("purchased", { name: tr(`boost_${key}_label`) }));
    });
  }

  // ---- Booster inventory: owned counts + unlock gifts -----------------

  private loadBoosterCounts(): Record<string, number> {
    try {
      const raw = platform.storage.getItem("pf_boost_counts");
      return raw ? (JSON.parse(raw) as Record<string, number>) : {};
    } catch {
      return {};
    }
  }
  private saveBoosterCounts() {
    try {
      platform.storage.setItem("pf_boost_counts", JSON.stringify(this.boosterCounts));
    } catch {
      /* storage unavailable */
    }
  }
  private giftedSet(): Set<string> {
    try {
      return new Set((platform.storage.getItem("pf_boost_gifted") ?? "").split(",").filter(Boolean));
    } catch {
      return new Set();
    }
  }
  // Available once gifted — i.e. once the player has reached its unlock level.
  private isBoosterUnlocked(key: string): boolean {
    return this.giftedSet().has(key);
  }

  // Entering a level: gift (once) every booster whose unlock level is now reached so
  // the player owns it — but only TUTORIALISE the ones unlocking EXACTLY at this level.
  // (Jumping ahead, e.g. testing straight to level 11, still grants the earlier
  // boosters but won't replay tutorials for levels you've already passed.)
  private checkBoosterUnlocks(levelNum: number) {
    const gifted = this.giftedSet();
    let changed = false;
    const freshTut: BoosterDef[] = [];
    for (const b of BOOSTERS) {
      if (levelNum >= b.unlock && !gifted.has(b.key)) {
        gifted.add(b.key);
        this.boosterCounts[b.key] = (this.boosterCounts[b.key] ?? 0) + FREE_GIFT; // free copies
        changed = true;
        if (b.unlock === levelNum) freshTut.push(b); // tutorial only at its own unlock level
      }
    }
    if (!changed) return;
    try {
      platform.storage.setItem("pf_boost_gifted", [...gifted].join(","));
    } catch {
      /* storage unavailable */
    }
    this.saveBoosterCounts();
    this.drawBoosters();
    if (freshTut.length > 0) this.showBoosterTutorials(freshTut, 0);
  }

  // A modal explaining a just-unlocked booster (English). Chains through `list`.
  private showBoosterTutorials(list: BoosterDef[], idx: number) {
    if (idx >= list.length || this.won) return;
    this.tutPaused = true; // freeze the game behind the booster modal
    const b = list[idx];
    const D = 400;
    const pw = 320;
    const ph = 300;
    const x0 = GAME_W / 2 - pw / 2;
    const y0 = GAME_H / 2 - ph / 2;
    const dim = this.add
      .rectangle(GAME_W / 2, GAME_H / 2, GAME_W, GAME_H, 0x000000, 0.6)
      .setDepth(D)
      .setInteractive();
    const panel = this.add.graphics().setDepth(D + 1);
    panel.fillStyle(0xf7edd0, 1);
    panel.fillRoundedRect(x0, y0, pw, ph, 20);
    panel.lineStyle(4, 0x8a5a12, 1);
    panel.strokeRoundedRect(x0, y0, pw, ph, 20);
    const icon = this.add.image(GAME_W / 2, y0 + 66, b.img).setDisplaySize(72, 72).setDepth(D + 2);
    const title = this.add
      .text(GAME_W / 2, y0 + 126, tr(`boost_${b.key}_title`), {
        fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "21px", color: "#6a4a12",
      })
      .setOrigin(0.5)
      .setDepth(D + 2);
    const desc = this.add
      .text(GAME_W / 2, y0 + 178, tr(`boost_${b.key}_desc`), {
        fontFamily: "Arial, sans-serif", fontSize: "14px", color: "#6a4a12", align: "center",
        wordWrap: { width: pw - 44 },
      })
      .setOrigin(0.5)
      .setDepth(D + 2);
    const gift = this.add
      .text(GAME_W / 2, y0 + ph - 66, trf("giftFree", { n: FREE_GIFT }), {
        fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "15px", color: "#2a7a2a",
      })
      .setOrigin(0.5)
      .setDepth(D + 2);
    const ok = this.add
      .text(GAME_W / 2, y0 + ph - 32, tr("showMe"), {
        fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "16px", color: "#ffffff",
        backgroundColor: "#3a8a3a", padding: { x: 26, y: 8 },
      })
      .setOrigin(0.5)
      .setDepth(D + 2)
      .setInteractive({ useHandCursor: true });
    const kill = () => {
      [dim, panel, icon, title, desc, gift, ok].forEach((o) => o.destroy());
      this.tutPaused = false; // unfreeze
      // Now point at the REAL booster button and let the player tap it themselves.
      this.spotlightBooster(list, idx);
    };
    ok.on("pointerdown", kill);
    dim.on("pointerdown", kill);
  }

  // Highlight the actual booster button in the bar and wait for the player to tap it
  // (the tap runs the booster via its own handler; runBooster() clears this spotlight
  // and chains to the next unlocked booster's tutorial, if any).
  private spotlightBooster(list: BoosterDef[], idx: number) {
    const b = list[idx];
    const pos = this.boosterButtonPos(b.key);
    if (!pos) {
      // No button to point at (shouldn't happen) → just run it so the flow continues.
      this.time.delayedCall(80, () => this.runBooster(b.key));
      return;
    }
    this.tutBooster = { list, idx, key: b.key };
    const size = Math.min(this.boostBarH - 26, 52);
    this.showTutHint(pos.x, pos.y, tr("tutBooster"), size * 0.72);
  }

  // World position of a booster's button (mirrors the layout math in drawBoosters).
  private boosterButtonPos(key: string): { x: number; y: number } | null {
    const i = BOOSTERS.findIndex((b) => b.key === key);
    if (i < 0) return null;
    const size = Math.min(this.boostBarH - 26, 52);
    const iconY = this.boostBarTop + size / 2 + 2;
    const gap = 16;
    const totalW = BOOSTERS.length * size + (BOOSTERS.length - 1) * gap;
    const startX = (GAME_W - totalW) / 2 + size / 2;
    return { x: startX + i * (size + gap), y: iconY };
  }

  // Usable now = unlocked AND at least one owned. Buying (with gold) is a separate
  // step handled by promptBuyBooster when the player taps an empty booster.
  private canUseBooster(key: string): boolean {
    return this.isBoosterUnlocked(key) && (this.boosterCounts[key] ?? 0) > 0;
  }
  // Spend one from owned stock.
  private consumeBooster(key: string) {
    if ((this.boosterCounts[key] ?? 0) > 0) {
      this.boosterCounts[key] -= 1;
      this.boosterUse[key] = (this.boosterUse[key] ?? 0) + 1; // telemetry: booster nào thật sự được dùng
      this.saveBoosterCounts();
    }
    this.drawBoosters();
  }
  // Gate for immediate boosters: true if one is owned, else a hint to buy it.
  private affordToast(key: string): boolean {
    if (this.canUseBooster(key)) return true;
    const def = BOOSTERS.find((b) => b.key === key)!;
    this.toast(trf("tapToBuy", { name: tr(`boost_${key}_label`), n: def.cost }));
    return false;
  }

  // "Add": grow the waiting row by one bay (max 6).
  private boosterAdd() {
    if (this.won) return;
    if (this.slotCount >= 6) {
      this.toast(tr("max6"));
      return;
    }
    if (!this.affordToast("add")) return;
    this.consumeBooster("add");
    this.slotCount += 1;
    this.slots.push(null);
    this.layoutSlots();
    if (this.slotWarnActive) this.stopSlotWarning(); // a fresh empty bay clears the warning
    this.flashNewSlot(this.slotCount - 1); // draw the eye to the brand-new bay
    this.toast(tr("plusBay"));
  }

  // Pulse a green ring on a bay a few times to call out that it's newly added.
  private flashNewSlot(index: number) {
    if (!this.slotXs[index]) return;
    const s = Math.round(this.slotSize * 1.5) - 6;
    const ring = this.add
      .rectangle(this.slotXs[index], this.slotY, s, s)
      .setStrokeStyle(4, 0x3ad14a, 1)
      .setDepth(120);
    this.tweens.add({
      targets: ring,
      alpha: { from: 1, to: 0.1 },
      scale: { from: 1, to: 1.14 },
      duration: 360,
      yoyo: true,
      repeat: 4,
      ease: "Sine.inOut",
      onComplete: () => ring.destroy(),
    });
  }

  // "Hand": arm a one-shot tap that launches ANY car from the lineup queue (zone 3)
  // immediately, jumping the front-of-column rule. Charged only on a valid pick.
  private boosterHand() {
    if (this.won || this.handMode || this.magnetMode) return;
    const queued = this.invColumns.flat().filter((v) => v.container.scene);
    if (queued.length === 0) {
      this.toast(tr("queueEmptyT"));
      return;
    }
    if (!this.affordToast("hand")) return;
    this.handMode = true;
    // ZOOMED PICKER (user 2026-08-08): the lineup only shows 2 rows, so "grab ANY car"
    // was a promise the player couldn't act on — the useful buried car was off-screen.
    // Same shape as the Magnet picker: freeze, blow the queue up over 5 rows, confirm.
    this.time.delayedCall(40, () => {
      if (this.won || this.lost) { this.handMode = false; return; }
      this.openGrabPicker();
    });
  }

  // The zoomed Grab picker — 5 queue rows at a readable size. Every exit funnels
  // through one closeAll() so handMode/tutPaused can't stick half-set (the same bug
  // class that bit the Magnet picker).
  private openGrabPicker() {
    this.tutPaused = true;
    const D = 400;
    const lanes = Math.max(1, this.invColumns.length);

    // BOTTOM-ANCHORED (user 2026-08-08): "phần zoom ở dưới màn hình thôi, phần trên vẫn
    // phải nhìn thấy map". The player decides WHICH car to grab by reading what is still
    // on the board, so a centred panel covering the board asked them to choose blind.
    //
    // The bays sit at the top of the bottom cluster, so their top edge is exactly where
    // the board area ends — everything from there down is ours to use.
    const boardBottom = this.slotY - this.slotSize / 2;
    const margin = 8;
    const headH = 52, footH = 76;
    const wCap = (GAME_W - 56) / lanes;
    const hAvail = GAME_H - boardBottom - margin - headH - footH;
    // Take as many rows as genuinely fit under the board. A 16:9 desktop frame is short
    // and only affords 2-3; a portrait phone fits all 5. Never fewer than 2 — the lineup
    // already shows 2, so a picker showing less would be worse than no picker at all.
    let ROWS = 5;
    while (ROWS > 2 && hAvail / ROWS < 34) ROWS--;
    const zc = Math.max(30, Math.min(wCap, hAvail / ROWS));
    const bw = lanes * zc, bh = ROWS * zc;
    const pw = Math.max(bw + 28, 300), ph = headH + bh + footH;
    const x0 = GAME_W / 2 - pw / 2;
    const y0 = GAME_H - margin - ph; // pinned to the bottom, not centred
    const bx = GAME_W / 2 - bw / 2, by = y0 + headH;

    // Swallow taps over the board so nothing behind reacts — but do NOT close on them.
    // The player is meant to study the board while choosing; a stray tap there cancelling
    // the booster would punish exactly the behaviour this change is for. CANCEL is the exit.
    const blocker = this.add.rectangle(GAME_W / 2, GAME_H / 2, GAME_W, GAME_H, 0x000000, 0.001)
      .setDepth(D).setInteractive();
    // Shade only the strip the panel sits on, so the board above stays at full brightness.
    const dim = this.add.rectangle(GAME_W / 2, (y0 + GAME_H) / 2, GAME_W, GAME_H - y0 + margin, 0x000000, 0.45)
      .setDepth(D).setInteractive();
    const panel = this.add.graphics().setDepth(D + 1);
    panel.fillStyle(0xf7edd0, 1); panel.fillRoundedRect(x0, y0, pw, ph, 18);
    panel.lineStyle(4, 0x8a5a12, 1); panel.strokeRoundedRect(x0, y0, pw, ph, 18);
    const title = this.add.text(GAME_W / 2, y0 + 24, tr("grabPickTitle"), {
      fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "19px", color: "#6a4a12",
    }).setOrigin(0.5).setDepth(D + 2);
    const info = this.add.text(GAME_W / 2, y0 + 46, tr("grabPickHint"), {
      fontFamily: "Arial, sans-serif", fontSize: "13px", color: "#6a4a12",
    }).setOrigin(0.5).setDepth(D + 2);

    // One sprite per queued car, laid out exactly like the lineup: column = its
    // queue column, row = how deep it sits in that column.
    const slots: { v: ChestView; img: Phaser.GameObjects.Image; txt: Phaser.GameObjects.Text; cx: number; cy: number }[] = [];
    this.invColumns.forEach((col, ci) => {
      col.slice(0, ROWS).forEach((v, ri) => {
        if (!v.container.scene) return;
        const cx = bx + ci * zc + zc / 2, cy = by + ri * zc + zc / 2;
        const ham = !!this.crumb && (v.chest.kind ?? "color") === "color";
        const key = ham ? this.blockTexture(v.chest.color)
          : v.chest.kind === "hammer" ? "car-hammer" : v.chest.kind === "wood" ? "car-wood" : `car-${v.chest.color}`;
        const hasTrim = !ham && this.textures.get(key).has("trim");
        const img = (hasTrim ? this.add.image(cx, cy, key, "trim") : this.add.image(cx, cy, key)).setDepth(D + 2);
        img.setScale(((ham ? 0.78 : 0.82) * zc) / (img.height || zc));
        const txt = this.add.text(cx, cy, String(v.chest.count), {
          fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: `${Math.round(zc * 0.3)}px`,
          color: TEXT_LIGHT, stroke: "#00000099", strokeThickness: 3,
        }).setOrigin(0.5).setDepth(D + 3);
        slots.push({ v, img, txt, cx, cy });
      });
    });

    const ring = this.add.graphics().setDepth(D + 4);
    const btnY = y0 + ph - 30;
    const no = this.add.text(GAME_W / 2 - 66, btnY, tr("cancel"), {
      fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "15px", color: "#ffffff",
      backgroundColor: "#b0392b", padding: { x: 16, y: 8 },
    }).setOrigin(0.5).setDepth(D + 5).setInteractive({ useHandCursor: true });
    const yes = this.add.text(GAME_W / 2 + 60, btnY, tr("use"), {
      fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "15px", color: "#ffffff",
      backgroundColor: "#3a8a3a", padding: { x: 22, y: 8 },
    }).setOrigin(0.5).setDepth(D + 5).setInteractive({ useHandCursor: true }).setVisible(false);
    const hit = this.add.rectangle(bx + bw / 2, by + bh / 2, bw + zc, bh + zc, 0x000000, 0.001)
      .setDepth(D + 4).setInteractive();

    const objs: Phaser.GameObjects.GameObject[] = [blocker, dim, panel, title, info, ring, no, yes, hit,
      ...slots.map((s) => s.img), ...slots.map((s) => s.txt)];
    let closed = false;
    const closeAll = () => {
      if (closed) return;
      closed = true;
      objs.forEach((o) => o.destroy());
      this.handMode = false;
      this.tutPaused = false;
    };

    let pick: ChestView | null = null;
    hit.on("pointerdown", (p: Phaser.Input.Pointer) => {
      let best: typeof slots[number] | null = null, bestD = (zc * 0.75) ** 2;
      for (const s of slots) {
        const d = (p.worldX - s.cx) ** 2 + (p.worldY - s.cy) ** 2;
        if (d < bestD) { bestD = d; best = s; }
      }
      if (!best) return;
      pick = best.v;
      ring.clear(); ring.lineStyle(4, 0xffd34d, 1);
      ring.strokeRoundedRect(best.cx - zc * 0.45, best.cy - zc * 0.45, zc * 0.9, zc * 0.9, 8);
      // Linked cars leave together, so the whole group must sit in the first two rows.
      const group = pick.group ? this.groupOf(pick) : null;
      const ok = !group || group.every((m) => { const q = this.findInInventory(m); return q && q.r <= 1; });
      yes.setVisible(ok);
      if (!ok) this.toast(tr("twinGrabAll"));
    });
    yes.on("pointerdown", () => {
      const chosen = pick;
      closeAll();
      if (!chosen || !chosen.container.scene) return;
      this.consumeBooster("hand");
      this.launchQueued(chosen);
      this.toast(tr("carSent"));
    });
    no.on("pointerdown", () => { closeAll(); this.toast(tr("cancelled")); });
    // Tapping the shaded strip beside the cards still cancels (the old affordance);
    // tapping the BOARD deliberately does nothing — see the blocker note above.
    dim.on("pointerdown", () => { closeAll(); this.toast(tr("cancelled")); });
  }


  // Launch a specific queued car regardless of its position in the column.
  private launchQueued(view: ChestView) {
    this.playPop(); // same "pop" feedback as a normal launch
    // Linked cars leave together (Hand booster bypasses the front-of-column rule).
    const group = this.groupOf(view);
    // HAMSTER: khối được gắp lên Ô CHỜ trống (như một lần bấm hàng chờ) rồi gửi hamster ngay —
    // không có ray để thả thẳng ra. Đủ ô cho cả nhóm thì mới gắp.
    if (this.crumb) {
      const free = this.slots.reduce((n, s) => n + (s ? 0 : 1), 0);
      if (free < group.length) { this.smallNotice(tr("slotsLocked")); return; }
      const start = group.length >= 2 ? this.openAdjacentSlotsForGroup(group.length) : -1;
      group.forEach((v, k) => {
        const p = this.findInInventory(v);
        if (!p) return;
        p.col.splice(p.r, 1);
        (v.container.getData("hit") as Phaser.GameObjects.Rectangle).disableInteractive();
        v.container.clearMask();
        this.revealBuried(v);
        const si = group.length >= 2 ? start + k : this.slots.findIndex((s) => s === null);
        this.parkIntoSlot(v, si);
        this.time.delayedCall(340, () => {
          if (!this.won && !this.lost && this.slots[si] === v && !this.isOut(v)) this.relaunchFromSlot(si, true);
        });
      });
      this.layoutInventory(true);
      this.updateSlotWarning();
      return;
    }
    for (const v of group) {
      const p = this.findInInventory(v);
      if (!p) continue;
      p.col.splice(p.r, 1);
      const hit = v.container.getData("hit") as Phaser.GameObjects.Rectangle;
      hit.disableInteractive();
      v.container.clearMask();
      this.pending.push(v);
    }
    this.layoutInventory(true);
  }

  // "Refresh": re-colour the cars still in the lineup queue to random colours that
  // still exist on the board (each remaining colour gets at least one car if it
  // fits), so you can bring a colour you need to the front.
  private boosterRefresh() {
    if (this.won) return;
    const cars = this.invColumns.flat().filter((v) => v.container.scene);
    if (cars.length === 0) {
      this.toast(tr("queueEmptyT"));
      return;
    }
    // colours that still have uncollected SLIMES on the board (skip obstacles)
    const left: number[] = [];
    const seen = new Set<number>();
    for (let i = 0; i < this.keys.length; i++) {
      if (this.keys[i]) {
        const c = this.level.board[i];
        if (c >= 0 && c < HARD_ROCK && !seen.has(c)) {
          seen.add(c);
          left.push(c);
        }
      }
    }
    // HAMSTER: màu còn mẩu trên tranh (không có keys[] ô keycap).
    const crumbLeft = new Map<number, number>();
    if (this.crumb) {
      const B = this.crumb;
      B.patches.forEach((P, k) => { if (B.alive[k]) crumbLeft.set(P.color, (crumbLeft.get(P.color) ?? 0) + 1); });
      for (const c of crumbLeft.keys()) if (!seen.has(c)) { seen.add(c); left.push(c); }
    }
    if (left.length === 0) {
      this.toast(tr("noSlimes"));
      return;
    }
    if (!this.affordToast("refresh")) return;
    this.consumeBooster("refresh");

    // MOVE THE CARS, DO NOT RE-DEAL THEM (user 2026-08-08: "shuffle chỉ đổi chỗ xe thôi,
    // k chia lại gì cả").
    //
    // ⚠ THE OLD VERSION MADE LEVELS UNWINNABLE. It called setCarColor() on each queued car,
    // which rewrites chest.color and leaves chest.count alone — so a 47-seat red car became
    // a 47-seat blue one. The whole game rests on: for every colour, total seats == cells of
    // that colour, because a car only leaves its bay at 100% full. Re-dealing colours over
    // fixed capacities breaks that on contact. On L16 (9 cars of 47..89 seats over three
    // colours needing 208/192/225) one Shuffle left 31-59 cells with no seat to ride in —
    // the board simply could not be finished, which is what the user hit.
    //
    // Permuting whole cars cannot break it: each (colour, count) pair travels together, so
    // the per-colour totals are identical before and after. Only the ORDER changes.
    const remainCount = new Map<number, number>(crumbLeft);
    for (let i = 0; i < this.keys.length; i++) {
      if (!this.keys[i]) continue;
      const c = this.level.board[i];
      if (c >= 0 && c < HARD_ROCK) remainCount.set(c, (remainCount.get(c) ?? 0) + 1);
    }

    // Read the queue back in the order the player sees it (row by row, left to right) —
    // invColumns is column-major, so flat() alone would scramble the reading order.
    const perRow = this.invColumns.length;
    const depth = Math.max(...this.invColumns.map((c) => c.length));
    const visual: ChestView[] = [];
    for (let r = 0; r < depth; r++)
      for (let j = 0; j < perRow; j++) if (this.invColumns[j][r]) visual.push(this.invColumns[j][r]);

    // Linked cars (twin/triple) move as ONE unit and keep their internal order, otherwise a
    // shuffle could strand a pair on opposite ends of the queue and stretch its tether.
    const units: ChestView[][] = [];
    const placed = new Set<ChestView>();
    for (const v of visual) {
      if (placed.has(v)) continue;
      const g = (v.group ?? [v]).filter((m) => visual.includes(m));
      g.forEach((m) => placed.add(m));
      units.push(g.length ? g : [v]);
    }

    // Sort so the cars worth sending come to the front: a colour that can be eaten RIGHT NOW
    // outranks one that cannot, and among those, the colour with most left on the board wins.
    // A unit is ranked by its BEST member.
    //
    // ⚠ BURIED "?" CARS MUST NOT BE RANKED BY THEIR COLOUR. Their whole point is that the
    // player cannot see it yet, and layoutInventory() flips any car that reaches the front of
    // a column face-up — so ranking one by its hidden colour would both leak the answer (a
    // buried car promoted to the front is a buried car whose colour is edible) and physically
    // reveal it as a side effect of pressing Shuffle. They sort to the back with the
    // hammer/wood cars, which have no edible colour either, and reveal in normal play instead.
    this.computeReachableColors();
    const rankOne = (v: ChestView) => {
      if (v.chest.buried || (v.chest.kind ?? "color") !== "color") return 2e6;
      return (this.reachableColors.has(v.chest.color) ? 0 : 1) * 1e6 - (remainCount.get(v.chest.color) ?? 0);
    };
    // A group is ranked by its BEST member — EXCEPT that one buried member sends the whole
    // group to the back. Linked cars move together, so ranking a twin on its face-up partner
    // would drag its buried sibling to the front and flip it (levels L109+ pair a "?" car
    // with an ordinary one, so this is reachable in play, not theoretical).
    const rankUnit = (u: ChestView[]) =>
      u.some((v) => v.chest.buried) ? 2e6 : Math.min(...u.map(rankOne));
    units.sort((a, b) => rankUnit(a) - rankUnit(b));

    // Re-emit row by row, exactly as buildInventory fills the columns.
    this.invColumns = Array.from({ length: perRow }, () => [] as ChestView[]);
    units.flat().forEach((v, i) => this.invColumns[i % perRow].push(v));

    this.focusLineup(900);
    this.layoutInventory(true); // slides every car to its new seat
    this.time.delayedCall(320, () => this.toast(tr("reshuffled")));
  }

  // Briefly dim everything EXCEPT the lineup queue (zone 3), with a pulsing frame, so
  // the player notices a change is happening there. Auto-fades after `dur` ms. Purely
  // visual — not interactive, so it never blocks taps.
  private focusLineup(dur: number) {
    const cars = this.invColumns.flat().filter((v) => v.container.scene);
    if (cars.length === 0) return;
    const xs = cars.map((v) => v.container.x);
    const ys = cars.map((v) => v.container.y);
    const pad = this.chestSize * 0.85;
    const x0 = Math.max(0, Math.min(...xs) - pad);
    const y0 = Math.max(0, Math.min(...ys) - pad);
    const x1 = Math.min(GAME_W, Math.max(...xs) + pad);
    const y1 = Math.min(GAME_H, Math.max(...ys) + pad);
    const objs: Phaser.GameObjects.GameObject[] = [];
    const mat = (mx: number, my: number, mw: number, mh: number) => {
      if (mw <= 0 || mh <= 0) return;
      const r = this.add.rectangle(mx, my, mw, mh, 0x000000, 0).setOrigin(0, 0).setDepth(115);
      this.tweens.add({ targets: r, fillAlpha: 0.45, duration: 200 });
      objs.push(r);
    };
    mat(0, 0, GAME_W, y0); // above
    mat(0, y1, GAME_W, GAME_H - y1); // below
    mat(0, y0, x0, y1 - y0); // left
    mat(x1, y0, GAME_W - x1, y1 - y0); // right
    const frame = this.add
      .rectangle((x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0)
      .setStrokeStyle(4, 0xffe14a, 1)
      .setDepth(116)
      .setAlpha(0);
    this.tweens.add({ targets: frame, alpha: 1, duration: 200 });
    this.tweens.add({ targets: frame, scale: 1.02, duration: 460, yoyo: true, repeat: -1, ease: "Sine.inOut" });
    objs.push(frame);
    this.time.delayedCall(dur, () => {
      for (const o of objs) {
        this.tweens.killTweensOf(o);
        this.tweens.add({ targets: o, alpha: 0, duration: 320, onComplete: () => o.destroy() });
      }
    });
  }

  // (setCarColor removed 2026-08-08 — see the note in boosterRefresh. Rewriting a queued
  // car's colour while keeping its seat count breaks "seats per colour == cells per colour"
  // and can leave a board unfinishable. If some future feature really must repaint a car,
  // it has to move the capacity with the colour.)

  // "Magnet": open a ZOOMED copy of the board — flat colour swatches at ~1.3× the
  // live cell size — so picking a cluster is easy on a phone (live tiles are fiddly,
  // user 2026-08-01). Tap a cell → its whole connected cluster lights up with a
  // count; USE spends the booster, CANCEL / tapping outside costs nothing.
  private boosterMagnet() {
    if (this.won || this.handMode || this.magnetMode) return;
    // HAMSTER: bộ chọn vùng của Nam châm đọc ô keycap — chưa làm cho ảnh mịn. Báo và KHÔNG trừ
    // booster (affordToast/consumeBooster ở dưới chưa chạy).
    if (this.crumb) { this.toast(tr("hmMagnetSoon")); return; }
    if (this.keysRemaining <= 0) {
      this.toast(tr("noSlimes"));
      return;
    }
    // Seat accounting needs every same-colour car settled in a bay or the queue —
    // with cars mid-run the books can't be squared (user 2026-08-02: block + tell them).
    if (this.active.length > 0 || this.pending.length > 0) {
      this.toast(tr("waitCars"));
      return;
    }
    if (!this.affordToast("magnet")) return;
    this.magnetMode = true; // claims bay/queue taps until the picker closes
    // Defer one tick so the tap that pressed the booster button isn't captured.
    this.time.delayedCall(40, () => {
      if (this.won || this.lost || this.keysRemaining <= 0) { this.magnetMode = false; return; }
      this.openMagnetPicker();
    });
  }

  // The zoomed magnet picker. EVERY exit path funnels through one closeAll() so
  // magnetMode/tutPaused can never stick half-set (stuck booster flags were a repeat
  // bug source in this area). The game is frozen while it's open, so the cluster the
  // player confirms is exactly the cluster that gets pulled.
  private openMagnetPicker() {
    this.tutPaused = true; // freeze the game so the board can't change mid-pick
    const D = 400;
    const { cols, rows } = this.level;
    const board = this.level.board;

    // Layout: zoomed board almost full-width, header above, count + buttons below.
    const zc = Math.min((GAME_W - 44) / cols, (GAME_H * 0.62) / rows); // zoomed cell size
    const bw = cols * zc;
    const bh = rows * zc;
    const headH = 52;
    const footH = 92;
    const pw = Math.max(bw + 28, 300);
    const ph = headH + bh + footH;
    const x0 = GAME_W / 2 - pw / 2;
    const y0 = GAME_H / 2 - ph / 2;
    const bx = GAME_W / 2 - bw / 2;
    const by = y0 + headH;

    const dim = this.add.rectangle(GAME_W / 2, GAME_H / 2, GAME_W, GAME_H, 0x000000, 0.6).setDepth(D).setInteractive();
    const panel = this.add.graphics().setDepth(D + 1);
    panel.fillStyle(0xf7edd0, 1);
    panel.fillRoundedRect(x0, y0, pw, ph, 20);
    panel.lineStyle(4, 0x8a5a12, 1);
    panel.strokeRoundedRect(x0, y0, pw, ph, 20);
    // Dark mat behind the swatches so every colour pops (incl. cream/white tiles).
    panel.fillStyle(0x2b2f4a, 1);
    panel.fillRoundedRect(bx - 6, by - 6, bw + 12, bh + 12, 10);

    // One flat swatch per remaining tile — no bevel/eyes, so colours read instantly.
    // Obstacles = dark slate (not pickable), still-hidden "?" = neutral grey.
    const cellsG = this.add.graphics().setDepth(D + 2);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        if (!this.keys[idx]) continue;
        const code = board[idx];
        // Hộp socola vẽ nâu socola (không lộ màu bên dưới), y như đá vẽ xám: không chọn được.
        const fill = this.boxAt.has(idx)
          ? 0x69401f
          : isObstacle(code) ? 0x565b6e : this.hiddenSet.has(idx) ? 0x9aa0ad : (COLORS[code] ?? 0x888888);
        cellsG.fillStyle(fill, 1);
        cellsG.fillRect(bx + c * zc + 0.5, by + r * zc + 0.5, Math.max(1, zc - 1), Math.max(1, zc - 1));
      }
    }

    const hi = this.add.graphics().setDepth(D + 3); // picked-cluster highlight
    const title = this.add
      .text(GAME_W / 2, y0 + 28, tr("magnetTitle"), {
        fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "19px", color: "#6a4a12",
      })
      .setOrigin(0.5)
      .setDepth(D + 2);
    const info = this.add
      .text(GAME_W / 2, by + bh + 20, tr("magnetHint"), {
        fontFamily: "Arial, sans-serif", fontSize: "13px", color: "#6a4a12", align: "center",
        wordWrap: { width: pw - 44 },
      })
      .setOrigin(0.5)
      .setDepth(D + 2);
    const btnY = y0 + ph - 32;
    const no = this.add
      .text(GAME_W / 2 - 66, btnY, tr("cancel"), {
        fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "15px", color: "#ffffff",
        backgroundColor: "#b0392b", padding: { x: 16, y: 8 },
      })
      .setOrigin(0.5)
      .setDepth(D + 5)
      .setInteractive({ useHandCursor: true });
    const yes = this.add
      .text(GAME_W / 2 + 60, btnY, tr("use"), {
        fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "15px", color: "#ffffff",
        backgroundColor: "#3a8a3a", padding: { x: 22, y: 8 },
      })
      .setOrigin(0.5)
      .setDepth(D + 5)
      .setInteractive({ useHandCursor: true })
      .setVisible(false); // appears once a cluster is picked

    // Tap zone slightly BIGGER than the board so a near-miss at the edge still snaps
    // to the nearest cell instead of falling through to the cancel dim.
    const hit = this.add
      .rectangle(bx + bw / 2, by + bh / 2, bw + zc * 2, bh + zc * 2, 0x000000, 0.001)
      .setDepth(D + 4)
      .setInteractive();

    const objs: Phaser.GameObjects.GameObject[] = [dim, panel, cellsG, hi, title, info, no, yes, hit];
    let closed = false;
    const closeAll = () => {
      if (closed) return;
      closed = true;
      objs.forEach((o) => o.destroy());
      this.magnetMode = false;
      this.tutPaused = false;
    };

    // Nearest pickable cell to a world point, within ~1.3 zoomed cells. Hidden "?"
    // tiles are NOT pickable here (their colour is a secret the picker won't leak).
    const nearest = (wx: number, wy: number): number => {
      const c0 = Math.floor((wx - bx) / zc);
      const r0 = Math.floor((wy - by) / zc);
      let best = -1;
      let bestD = (zc * 1.3) ** 2;
      for (let r = r0 - 1; r <= r0 + 1; r++) {
        for (let c = c0 - 1; c <= c0 + 1; c++) {
          if (c < 0 || c >= cols || r < 0 || r >= rows) continue;
          const idx = r * cols + c;
          if (!this.keys[idx] || isObstacle(board[idx]) || this.hiddenSet.has(idx) || this.boxAt.has(idx)) continue;
          const dx = wx - (bx + c * zc + zc / 2);
          const dy = wy - (by + r * zc + zc / 2);
          const d = dx * dx + dy * dy;
          if (d < bestD) {
            bestD = d;
            best = idx;
          }
        }
      }
      return best;
    };

    let picked: number[] = [];
    let pickedColor = -1;
    hit.on("pointerdown", (p: Phaser.Input.Pointer) => {
      // worldX/worldY, NOT x/y — the camera is zoomed by dpr (repeat gotcha here).
      const idx = nearest(p.worldX, p.worldY);
      if (idx < 0) return; // dead spot inside the panel — ignore, don't cancel
      picked = this.connectedSameColor(idx);
      pickedColor = board[idx];
      hi.clear();
      hi.fillStyle(0xffffff, 0.28);
      hi.lineStyle(Math.max(2, zc * 0.16), 0xffffff, 1);
      for (const i of picked) {
        const r = Math.floor(i / cols);
        const c = i % cols;
        hi.fillRect(bx + c * zc, by + r * zc, zc, zc);
        hi.strokeRect(bx + c * zc + 1, by + r * zc + 1, zc - 2, zc - 2);
      }
      info.setText(trf("magnetCount", { n: picked.length }));
      yes.setVisible(true);
    });

    no.on("pointerdown", () => {
      closeAll();
      this.toast(tr("cancelled"));
    });
    dim.on("pointerdown", () => {
      closeAll();
      this.toast(tr("cancelled"));
    });
    yes.on("pointerdown", () => {
      if (!picked.length) return;
      // Belt-and-braces: re-verify against the live board before spending the booster
      // (the freeze should make this a no-op, but a stale cluster must never charge).
      const alive = picked.filter((i) => this.keys[i] && board[i] === pickedColor);
      closeAll();
      if (!alive.length) {
        this.toast(tr("slimesGone"));
        return;
      }
      this.consumeBooster("magnet");
      this.spawnVipCollector(pickedColor, alive);
    });
  }

  // All slimes orthogonally connected to `startIdx` that share its colour — a
  // flood-fill cluster where each cell touches the next by an EDGE. Obstacles,
  // empty cells and different colours break the connection.
  private connectedSameColor(startIdx: number): number[] {
    const { cols, rows } = this.level;
    const color = this.level.board[startIdx];
    if (color < 0 || !this.keys[startIdx] || isObstacle(color)) return [];
    if (this.boxAt.has(startIdx)) return []; // dưới hộp socola — Magnet không hút xuyên hộp
    const seen = new Set<number>([startIdx]);
    const stack = [startIdx];
    const out: number[] = [];
    while (stack.length) {
      const i = stack.pop()!;
      out.push(i);
      const r = Math.floor(i / cols);
      const c = i % cols;
      const neigh = [
        r > 0 ? i - cols : -1, // up
        r < rows - 1 ? i + cols : -1, // down
        c > 0 ? i - 1 : -1, // left
        c < cols - 1 ? i + 1 : -1, // right
      ];
      for (const n of neigh) {
        if (n < 0 || seen.has(n)) continue;
        if (this.keys[n] && !this.boxAt.has(n) && this.level.board[n] === color) {
          seen.add(n);
          stack.push(n);
        }
      }
    }
    return out;
  }

  // A VIP car appears and reels in the given cluster of slimes, one every ~40ms,
  // then drives off once full (handled by the runner boarding code).
  private spawnVipCollector(color: number, group: number[]) {
    const remaining = group.filter((i) => this.keys[i] && this.level.board[i] === color);
    const total = remaining.length;
    if (total === 0) {
      this.toast(tr("noColorSlimes"));
      return;
    }
    // Same-colour cars pay the pulled seats back one-by-one as the suction runs
    // (bays first, then queue top-to-bottom) — see buildMagnetDebtPlan/payMagnetDebt.
    const debtPlan = this.buildMagnetDebtPlan(color, total);
    const view = this.makeVipView(color, total);
    view.waiting = true; // magnet slimes use the runners' RUSH lane (3× speed) — faster suction, user 2026-08-02
    // Park the VIP car down near the waiting row, centred — slimes reel all the
    // way down to it (just above the waiting bays).
    const cx = GAME_W / 2;
    const cy = this.slotY - Math.round(this.chestSize * 0.85);
    view.container.setPosition(cx, cy);
    view.container.setDepth(DEPTH_RUNNER + 5);
    const baseScale = view.container.scale;
    view.container.setScale(baseScale * 0.2);
    this.tweens.add({ targets: view.container, scale: baseScale, duration: 300, ease: "Back.out" });

    // reel slimes in quickly, one at a time (90 → 40ms: snappier suction, user 2026-08-02)
    const timer = this.time.addEvent({
      delay: 40,
      loop: true,
      callback: () => {
        if (!view.container.scene) {
          timer.remove();
          return;
        }
        // Next still-present slime in the tapped cluster.
        let idx = -1;
        while (remaining.length) {
          const cand = remaining.shift()!;
          if (this.keys[cand] && this.level.board[cand] === color) {
            idx = cand;
            break;
          }
        }
        if (idx < 0) {
          timer.remove(); // whole cluster is already reeling in / gone
          return;
        }
        this.fireTo(view, idx); // slime runs to the VIP car; boards on arrival
        this.payMagnetDebt(debtPlan); // one seat off a same-colour car, in step with the pull
      },
    });
    this.toast(tr("vipIncoming"));
  }

  // MAGNET accounting (user 2026-08-02, refined): the pulled cluster's seats come off
  // the same-colour cars so board-slime count == car capacity stays true. Priority:
  // waiting-bay cars first, then the queue top-to-bottom (row by row). Counts tick
  // down IN SYNC with the suction — one seat per slime actually dispatched to the
  // VIP (payMagnetDebt), never an instant lump — so a cluster cell grabbed by a
  // regular car mid-effect is never double-charged. Buried face-down cars pay too
  // but silently (their count stays secret); twin/triple members go all the way to
  // 0 — the group departs/vanishes only once EVERY member is empty.
  private buildMagnetDebtPlan(color: number, pulled: number): { car: ChestView; take: number }[] {
    let debt = pulled;
    const out = (v: ChestView) => this.isOut(v);
    const cands: ChestView[] = [];
    for (const v of this.slots) if (v && !out(v)) cands.push(v);
    const maxRows = Math.max(0, ...this.invColumns.map((c) => c.length));
    for (let r = 0; r < maxRows; r++) {
      for (const col of this.invColumns) {
        const v = col[r];
        if (v && v.container.scene) cands.push(v);
      }
    }
    const plan: { car: ChestView; take: number }[] = [];
    for (const v of cands) {
      if (debt <= 0) break;
      if ((v.chest.kind ?? "color") !== "color" || v.chest.color !== color) continue;
      const spare = Math.max(0, v.chest.count - v.inFlight);
      const take = Math.min(debt, spare);
      if (take <= 0) continue;
      debt -= take;
      plan.push({ car: v, take });
    }
    return plan;
  }

  // Pay ONE seat of the magnet debt — called per dispatched slime so the numbers
  // visibly count down in step with the suction effect.
  private payMagnetDebt(plan: { car: ChestView; take: number }[]) {
    while (plan.length) {
      const head = plan[0];
      const v = head.car;
      if (head.take <= 0 || !v.container.scene || v.left) {
        plan.shift();
        continue;
      }
      head.take--;
      if (head.take <= 0) plan.shift();
      v.chest.count = Math.max(0, v.chest.count - 1);
      if (!v.chest.buried) v.countText.setText(String(v.chest.count)); // buried: silent, count stays secret
      if (v.chest.count <= 0) this.onMagnetEmptied(v);
      return;
    }
  }

  // A car the magnet emptied: solo cars (and only FULLY-empty groups — matching
  // finishCar's leave-together rule) depart. Parked ones drive off and free their
  // bay(s) (slam refills from the queue); queued ones vanish and the columns close up.
  private onMagnetEmptied(v: ChestView) {
    const group = this.liveGroup(v);
    if (group.some((m) => m.chest.count > 0)) return; // some member still has seats → all stay
    const parked = group.filter((m) => this.slots.includes(m));
    const queued = group.filter((m) => !this.slots.includes(m) && m.container.scene);
    for (const m of parked) this.leaveCar(m);
    if (parked.length) this.updateSlotWarning();
    let relayout = false;
    for (const m of queued) {
      const p = this.findInInventory(m);
      if (p) {
        p.col.splice(p.r, 1);
        relayout = true;
      }
      m.left = true;
      this.tweens.add({ targets: m.container, scale: 0.15, alpha: 0, duration: 260, ease: "Back.in", onComplete: () => m.container.destroy() });
    }
    if (relayout) this.layoutInventory(true);
  }

  // The VIP magnet car (bigger, premium sprite, its seat count on top).
  private makeVipView(color: number, count: number): ChestView {
    const w = this.chestSize;
    const container = this.add.container(0, 0);
    const frame = this.textures.get("car-vip").has("trim") ? "trim" : undefined;
    const img = frame ? this.add.image(0, 0, "car-vip", frame) : this.add.image(0, 0, "car-vip");
    img.setScale((w * 1.72) / (img.height || w)); // ~1.5x a normal car (1.15) — premium & big
    const countText = this.add
      .text(0, 0, String(count), {
        fontFamily: "Arial, sans-serif",
        fontStyle: "bold",
        fontSize: `${Math.round(w * 0.6)}px`,
        color: TEXT_LIGHT,
        stroke: "#00000099",
        strokeThickness: 6,
      })
      .setOrigin(0.5);
    container.add([img, countText]);
    return { chest: { color, count }, container, countText, carImg: img, inFlight: 0 };
  }

  // ---- Top HUD: settings (left) · level pill (center) · gold (right) ----

  private buildTopBar(levelNum: number) {
    const y = 20; // HUD sát viền TRÊN (user 2026-08-02) — ô LEVEL/gear/gold dồn lên đỉnh
    const D = 40;

    // Settings button (left): a round red button with a white gear (real-game look).
    // HAMSTER (user 2026-11-24: "design cả menu lại cho đẹp với hợp với theme hơn"): nút bánh răng
    // mật ong ChatGPT vẽ, cùng nét với booster.
    if (this.crumb && this.textures.exists("ui-gear")) {
      const gb = fit(this.add.image(30, y + 1, "ui-gear"), 44).setDepth(D).setInteractive({ useHandCursor: true });
      const gs0 = gb.scale;
      gb.on("pointerdown", () => {
        this.tweens.add({ targets: gb, scale: gs0 * 0.88, duration: 80, yoyo: true });
        this.openSettings();
      });
    } else {
      const sBtn = this.add
        .circle(30, y, 20, 0xe23b3b, 1)
        .setStrokeStyle(3, 0xffffff, 0.95)
        .setDepth(D)
        .setInteractive({ useHandCursor: true });
      this.add
        .text(30, y - 1, "⚙", { fontFamily: "Arial, sans-serif", fontSize: "22px", color: "#ffffff" })
        .setOrigin(0.5)
        .setDepth(D + 1);
      sBtn.on("pointerdown", () => {
        this.tweens.add({ targets: sBtn, scale: 0.88, duration: 80, yoyo: true });
        this.openSettings();
      });
    }

    /* ===== DEBUG STRIP — PREV · WIN · NEXT =================================
    // COMMENTED OUT 2026-08-08 for the CrazyGames submission — these are test shortcuts
    // and a level-skip button in a published game is an instant QA rejection. Kept rather
    // than deleted so local playtesting can switch them back on in one edit.
    //
    // Test-only shortcuts (WIN user 2026-07-27; PREV/NEXT 2026-08-05). Deliberately TINY
    // because they are temporary — user: "cho bé hẳn nhé (sau này sẽ bỏ)". To remove them
    // later, delete this whole block; nothing else references it.
    //
    // They share the free strip between the gear (ends x≈51) and the level pill (starts
    // x≈173 at "LEVEL 300", the widest label) — about 121px for all three. Hence 34×18 with
    // 4px gaps: the row ends at x=165, leaving ~8px. A FOURTH button will not fit here.
    const dbgW = 34, dbgH = 18;
    const dbgBtn = (cx: number, label: string, fill: number, onTap: () => void) => {
      const g = this.add.graphics().setDepth(D);
      g.fillStyle(fill, 1);
      g.fillRoundedRect(cx - dbgW / 2, y - dbgH / 2, dbgW, dbgH, dbgH / 2);
      g.lineStyle(1.5, 0xffffff, 0.85);
      g.strokeRoundedRect(cx - dbgW / 2, y - dbgH / 2, dbgW, dbgH, dbgH / 2);
      this.add
        .text(cx, y, label, { fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "10px", color: "#ffffff" })
        .setOrigin(0.5)
        .setDepth(D + 2);
      this.add
        .rectangle(cx, y, dbgW, dbgH + 8, 0xffffff, 0.001) // hit area taller than the pill — 18px is below a comfortable tap target
        .setDepth(D + 3)
        .setInteractive({ useHandCursor: true })
        .on("pointerdown", () => {
          this.tweens.add({ targets: [g], scale: 0.9, duration: 80, yoyo: true });
          onTap();
        });
    };
    // PREV/NEXT JUMP — they do NOT go through win(): no reward, no win screen, no progress
    // unlock. startLevel() wipes the scene and resets won/lost, so both are safe to hit even
    // while the win or lose overlay is up. PREV floors at level 1.
    dbgBtn(72, "PREV", 0x8a7fd6, () => this.startLevel(Math.max(1, this.levelNum - 1)));
    dbgBtn(110, "WIN", 0x5cb85c, () => { // xanh tươi đồng bộ với nút "+" (user 2026-08-02)
      if (this.won || this.lost) return;
      this.win();
    });
    dbgBtn(148, "NEXT", 0x3f7fd6, () => this.startLevel(this.levelNum + 1));
    ===== END DEBUG STRIP ================================================== */

    // Level pill — DỒN SANG TRÁI (user 2026-08-13), không còn canh giữa. Neo theo MÉP TRÁI cố
    // định chứ không theo tâm: bề rộng pill đổi theo số chữ số của level, canh tâm thì mép
    // phải xê dịch và cái tag HARD/SUPER bên cạnh sẽ nhảy theo từng màn.
    // CHỈ dồn sang trái khi có tag HARD/SUPER cần chỗ (user 2026-08-13); level thường thì
    // giữ nguyên canh giữa như cũ. Khi dồn thì neo theo MÉP TRÁI cố định chứ không theo tâm:
    // bề rộng ô đổi theo số chữ số của level, canh tâm thì mép phải xê dịch và tag bên cạnh
    // sẽ nhảy chỗ mỗi màn.
    const daily = dailyRunning();
    const tier = levelDifficulty(levelNum);
    const LVL_X0 = 68; // ngay sau nút bánh răng (tâm 30, bán kính 20 → hết ở x≈50)
    const lph = 34;
    const ly0 = y - lph / 2;
    const lvlText = this.add
      // Ván thử thách KHÔNG hiện số level (user 2026-08-15: "bỏ chữ level đi, để chữ daily
      // challenge chung"). Người chơi vào từ huy hiệu, họ không cần biết bên dưới là bàn nào —
      // và hiện số sẽ lộ ra rằng thử thách chỉ là một level thường của game.
      .text(0, y, daily ? tr("dailyTitle") : `LEVEL ${levelNum}`, {
        fontFamily: "Arial, sans-serif",
        fontStyle: "bold",
        // "DAILY CHALLENGE" dài gấp đôi "LEVEL 41", mà bề rộng ô tính theo bề rộng chữ — để
        // nguyên 18px là ô phình ra đè hết ô Coin bên phải (user 2026-08-15). Hạ xuống 12px cho
        // ô ngắn lại; chữ nhỏ vẫn đọc được vì nó là NHÃN, không phải con số cần liếc nhanh.
        fontSize: daily ? "12px" : "18px",
        color: "#ffffff",
      })
      .setOrigin(0.5)
      .setDepth(D + 2);
    const lpw = lvlText.width + (daily ? 26 : 40);
    const lx0 = tier === "normal" ? GAME_W / 2 - lpw / 2 : LVL_X0;
    lvlText.setX(lx0 + lpw / 2);
    const lpill = this.add.graphics().setDepth(D + 1);
    if (this.crumb) {
      // HAMSTER: viên MẬT ONG viền socola, cùng kiểu nút trong menu/pop-up (hamsterUI).
      lvlText.setFontFamily(UI_FONT).setFontStyle("").setFontSize(21).setStroke("#9a5310", 5).setY(y - 1);
      lpill.fillStyle(PAL.outline, 1).fillRoundedRect(lx0, ly0, lpw, lph + 3, lph / 2);
      lpill.fillStyle(0xc06f14, 1).fillRoundedRect(lx0 + 3, ly0 + 3, lpw - 6, lph - 3, (lph - 6) / 2);
      lpill.fillStyle(0xf6a93b, 1).fillRoundedRect(lx0 + 3, ly0 + 3, lpw - 6, lph - 7, (lph - 6) / 2);
      lpill.fillStyle(0xffe2a6, 0.6).fillRoundedRect(lx0 + 10, ly0 + 5, lpw - 20, 6, 3);
    } else {
      lpill.fillStyle(0xdb524d, 1); // đỏ coral như ảnh (user 2026-08-02)
      lpill.fillRoundedRect(lx0, ly0, lpw, lph, lph / 2);
      lpill.lineStyle(3, 0xffffff, 1); // viền TRẮNG ngoài
      lpill.strokeRoundedRect(lx0, ly0, lpw, lph, lph / 2);
      lpill.lineStyle(1.5, 0xffc9c2, 0.9); // viền HỒNG nhạt bên trong (tạo khối mềm)
      lpill.strokeRoundedRect(lx0 + 3, ly0 + 3, lpw - 6, lph - 6, (lph - 6) / 2);
    }

    // Tag HARD / SUPER HARD ngay cạnh ô LEVEL — đứng thường trực chứ không chỉ loé 1.5s như
    // banner lúc vào màn, để người chơi nhìn lại lúc nào cũng biết mình đang ở mức nào.
    // Luật ở `levelDifficulty`: chia hết 15 → siêu khó, chia hết 5 và trên L15 → khó.
    if (tier !== "normal") {
      const isSuper = tier === "superhard";
      const tTx = this.add
        .text(0, y, isSuper ? tr("tagSuper") : tr("tagHard"), {
          fontFamily: "Arial, sans-serif", fontStyle: "bold",
          fontSize: isSuper ? "11px" : "12px", color: "#ffffff",
        })
        .setOrigin(0.5)
        .setDepth(D + 2);
      const tw = tTx.width + 18, th = 22;
      // Bề rộng chữ chỉ biết được lúc chạy (còn phụ thuộc emoji của từng máy). Nếu tag không
      // lọt vào khoảng trống trước ô vàng (mép trái x≈342) thì tụt xuống DƯỚI ô LEVEL — thà
      // xuống dòng còn hơn đè lên số xu.
      const GOLD_LEFT = this.crumb ? GAME_W - 14 - GameScene.SPEED_W : GAME_W - 138; // hamster: mép trái nút tăng tốc
      const sideX = lx0 + lpw + 8;
      const fits = sideX + tw <= GOLD_LEFT - 8;
      const tx0 = fits ? sideX : lx0;
      const ty = fits ? y : y + lph / 2 + th / 2 + 2;
      tTx.setX(tx0 + tw / 2).setY(ty);
      const tg = this.add.graphics().setDepth(D + 1);
      tg.fillStyle(isSuper ? 0xd11e5e : 0xe06a12, 1); // cùng màu với tag ở Home
      tg.fillRoundedRect(tx0, ty - th / 2, tw, th, th / 2);
      tg.lineStyle(2, 0xffffff, 0.9);
      tg.strokeRoundedRect(tx0, ty - th / 2, tw, th, th / 2);
    }

    // Ô XU (phải) — CÙNG MÀU VỚI ĐƯỜNG RAY (user 2026-08-18: "ô xu cho màu giống màu ray ấy").
    //
    // Dùng ĐÚNG ba tông của `buildRoadLoop`, không phải nâu tự chọn: #A1734A viền tối, #CFA67D
    // mặt gỗ, #E8C7A5 bắt sáng. Ô gỗ cũ nâu SẪM HƠN HẲN đường ray (#5E3D1E/#9C6A3A/#C79A6B)
    // nên nó không thật sự thuộc về khung gỗ, chỉ na ná.
    //
    // ⚠ CHỮ PHẢI ĐỔI THEO. Số xu trước là kem #FFE9B0 — hợp trên nền gỗ sẫm, nhưng trên mặt gỗ
    // sáng này thì gần như mất hút. Đổi sang nâu sẫm, cùng tông với viền.
    //
    // BỀ RỘNG TÍNH THEO NỘI DUNG. Nút "+" đã tắt từ 2026-08-08 nhưng ô vẫn giữ 124px để chừa
    // chỗ cho nó, nên mép phải thừa một mảng trống. Đo theo chữ, có sàn cho 4 chữ số để số xu
    // tăng lên không làm ô nhảy bề rộng giữa chừng.
    // HAMSTER (user 2026-11-24: "ở menu in-game, bỏ phần coin ra, thay ở đó là nút speed-up nhé"):
    // ô xu nhường chỗ cho nút tua nhanh. Xu vẫn hiện ở pop-up thua (giá Revive) và màn thắng.
    if (this.crumb) {
      this.goldText = undefined;
      this.buildSpeedButton(GAME_W - 14 - GameScene.SPEED_W / 2, y);
      void this.buyGold;
      return;
    }
    const pillRight = GAME_W - 14;
    const COIN_W = 26, PAD_L = 9, GAP = 5, PAD_R = 13;
    // coin — XU SAO (star.png) thống nhất với Home/màn thắng; thiếu art → đĩa vẽ tay cũ
    this.goldText = this.add
      .text(0, y, String(this.gold), {
        fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "17px", color: "#4a2f16",
      })
      .setOrigin(0, 0.5)
      .setDepth(D + 2);
    const numW = Math.max(this.goldText.width, 40); // sàn ~4 chữ số
    const pw = PAD_L + COIN_W + GAP + numW + PAD_R;
    const pillLeft = pillRight - pw;
    const pill = this.add.graphics().setDepth(D);
    pill.fillStyle(0xa1734a, 1);  // viền/bóng tối của đường ray, lộ ra ở đáy → khối
    pill.fillRoundedRect(pillLeft, y - 15, pw, 30, 15);
    pill.fillStyle(0xcfa67d, 1);  // mặt gỗ chủ đạo của đường ray
    pill.fillRoundedRect(pillLeft + 2, y - 15 + 2, pw - 4, 30 - 5, 13);
    pill.fillStyle(0xe8c7a5, 0.95); // dải bắt sáng, đúng tông bevel của đường ray
    pill.fillRoundedRect(pillLeft + 3, y - 13, pw - 6, 9, 8);
    pill.lineStyle(2.5, 0x8a5f3a, 1); // viền sẫm hơn một bậc để ô tách khỏi mặt bàn cùng họ màu
    pill.strokeRoundedRect(pillLeft, y - 15, pw, 30, 15);

    const coinX = pillLeft + PAD_L + COIN_W / 2;
    this.goldText.setX(coinX + COIN_W / 2 + GAP);
    if (this.textures.exists("star-icon")) {
      const st = this.add.image(coinX, y, "star-icon").setDepth(D + 1);
      st.setScale(26 / Math.max(st.width, st.height));
    } else {
      this.add.circle(coinX, y, 12, 0xf9c22e).setStrokeStyle(2, 0xc98a10).setDepth(D + 1);
    }

    /* ---- buy "+" button: hidden for submission ---------------------------
    // COMMENTED OUT 2026-08-08. This one was LIVE, not decorative like the pill on Home:
    // every tap handed out 5000 free Coin with no limit and no purchase behind it. Shipping
    // that would make Coin meaningless — Revive costs 300 — and it is exactly the kind of
    // leftover test control a QA pass rejects. Restore when a real shop exists.
    //
    // nút xanh BÓNG như ảnh (user 2026-08-02): đế xanh đậm + thân + đốm gloss + viền trắng
    const plusBase = this.add.circle(plusX, y + 1, plusR, 0x3f9b45).setDepth(D + 1); // đế đậm lộ ở đáy → khối
    const plus = this.add
      .circle(plusX, y, plusR, 0x5cb85c)
      .setStrokeStyle(2, 0xffffff, 0.95)
      .setDepth(D + 1)
      .setInteractive({ useHandCursor: true });
    const plusGloss = this.add
      .ellipse(plusX, y - plusR * 0.4, plusR * 1.15, plusR * 0.72, 0x9be08f, 0.5)
      .setDepth(D + 1); // đốm gloss đỉnh
    this.add
      .text(plusX, y - 1, "+", {
        fontFamily: "Arial, sans-serif",
        fontStyle: "bold",
        fontSize: "20px",
        color: "#ffffff",
      })
      .setOrigin(0.5)
      .setDepth(D + 2);
    plus.on("pointerdown", () => {
      this.tweens.add({ targets: [plus, plusBase, plusGloss], scale: 0.85, duration: 80, yoyo: true });
      this.buyGold();
    });
    ---- end hidden ------------------------------------------------------- */
    // `plusX`/`plusR` biến mất cùng ô gỗ cũ (2026-08-18) — khối "+" bên trên nếu bật lại thì
    // phải tự dựng lại toạ độ của nó trong ô mới.
    void this.buyGold; // giữ cho hàm khỏi bị báo là không ai dùng khi khối trên đang tắt
  }

  private loadGold(): number {
    try {
      return parseInt(platform.storage.getItem("pf_gold") ?? "0", 10) || 0;
    } catch {
      return 0;
    }
  }

  private saveGold() {
    try {
      platform.storage.setItem("pf_gold", String(this.gold));
    } catch {
      /* storage unavailable — keep gold in-memory only */
    }
  }

  private addGold(n: number) {
    this.gold = Math.max(0, this.gold + n);
    this.saveGold();
    if (this.goldText) {
      this.goldText.setText(String(this.gold));
      this.tweens.add({ targets: this.goldText, scale: 1.35, duration: 120, yoyo: true });
    }
  }

  // First-clear reward gate: returns true (and records it) only the FIRST time a
  // given level is beaten, so replaying an easy level can't farm gold.
  private claimFirstClearReward(levelNum: number): boolean {
    try {
      const raw = platform.storage.getItem("pf_rewarded") ?? "[]";
      const done = new Set<number>(JSON.parse(raw));
      if (done.has(levelNum)) return false;
      done.add(levelNum);
      platform.storage.setItem("pf_rewarded", JSON.stringify([...done]));
      return true;
    } catch {
      return true; // storage unavailable — just award it (in-memory session)
    }
  }

  // Bump the saved progress so the level picker unlocks/star-marks levels.
  /** Level cao nhất người chơi từng mở khoá (pf_progress). 1 nếu chưa có gì. */
  private readProgress(): number {
    try { return parseInt(platform.storage.getItem("pf_progress") ?? "1", 10) || 1; } catch { return 1; }
  }

  private unlockProgress(reached: number) {
    try {
      const cur = this.readProgress();
      if (reached > cur) platform.storage.setItem("pf_progress", String(reached));
    } catch {
      /* storage unavailable — progress just won't persist */
    }
  }

  // Real store / IAP not wired up yet. For now the "+" hands out free gold with
  // no limit (testing convenience).
  private buyGold() {
    this.addGold(5000);
    this.toast("+5000 Gold");
  }

  // Minimal settings overlay (placeholder — sound/music toggles come later).
  // Confirm any action that SPENDS A HEART, naming the price first (user 2026-08-02: the
  // charge used to be silent, so it felt like hearts were never deducted). Used by all
  // three exits that cost one: Settings → Home mid-level, and Replay / Home on the lose
  // screen. Cancelling closes only this box and leaves whatever is underneath intact.
  private confirmHeartCost(opts: {
    title: string;
    body: string;
    cancelLabel: string;
    confirmLabel: string;
    onConfirm: () => void;
  }) {
    const C = 600; // above BOTH the settings overlay (200) and the lose screen (~404)
    const pw = 306;
    const ph = 210;
    const x0 = GAME_W / 2 - pw / 2;
    const y0 = GAME_H / 2 - ph / 2;
    const objs: Phaser.GameObjects.GameObject[] = [];
    const dim = this.add
      .rectangle(GAME_W / 2, GAME_H / 2, GAME_W, GAME_H, 0x000000, 0.55)
      .setDepth(C)
      .setInteractive();
    objs.push(dim);
    const panel = this.add.graphics().setDepth(C + 1);
    panel.fillStyle(0xf7edd0, 1);
    panel.fillRoundedRect(x0, y0, pw, ph, 18);
    panel.lineStyle(4, 0x8a5a12, 1);
    panel.strokeRoundedRect(x0, y0, pw, ph, 18);
    objs.push(panel);
    objs.push(
      this.add
        .text(GAME_W / 2, y0 + 38, opts.title, {
          fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "21px", color: "#6a4a12",
        })
        .setOrigin(0.5)
        .setDepth(C + 2)
    );
    // Price line: the sentence plus the real heart sprite, so the cost is unmistakable.
    const msg = this.add
      .text(GAME_W / 2 - 15, y0 + 88, opts.body, {
        fontFamily: "Arial, sans-serif", fontSize: "15px", color: "#6a4a12",
      })
      .setOrigin(0.5)
      .setDepth(C + 2);
    objs.push(msg);
    if (this.textures.exists("heart-icon")) {
      const h = this.add.image(msg.x + msg.width / 2 + 18, y0 + 88, "heart-icon").setDepth(C + 2);
      h.setScale(26 / h.width);
      objs.push(h);
    }

    const closeConfirm = () => objs.forEach((o) => o.destroy());
    const btnY = y0 + ph - 40;
    const cbw = 128;
    const cbh = 50;
    for (const o of tileButton(this, {
      x: GAME_W / 2 - 68, y: btnY, w: cbw, h: cbh, label: opts.cancelLabel,
      fill: 0x3a9a44, dark: 0x246e2c, depth: C + 2, onClick: closeConfirm,
    })) objs.push(o);
    for (const o of tileButton(this, {
      x: GAME_W / 2 + 68, y: btnY, w: cbw, h: cbh, label: opts.confirmLabel,
      fill: 0xe0483a, dark: 0xa5281e, depth: C + 2,
      onClick: () => { closeConfirm(); opts.onConfirm(); },
    })) objs.push(o);
    dim.on("pointerdown", closeConfirm);
  }

  private openSettings() {
    if (this.crumb) { this.openHamsterSettings(); return; }
    const D = 200;
    const pw = 300;
    // Three rows now (Sound, Home, Privacy) instead of six — 438 minus the three still
    // hidden, at 46 apart. Restore to 438 when the commented-out rows below come back.
    const ph = 438 - 2 * 46; // +1 hàng: Reset progress (user 2026-11-22: "menu có thêm nút reset progress")
    const x0 = GAME_W / 2 - pw / 2;
    const y0 = GAME_H / 2 - ph / 2;
    const dim = this.add
      .rectangle(GAME_W / 2, GAME_H / 2, GAME_W, GAME_H, 0x000000, 0.5)
      .setDepth(D)
      .setInteractive();
    const panel = this.add.graphics().setDepth(D + 1);
    panel.fillStyle(0xf7edd0, 1);
    panel.fillRoundedRect(x0, y0, pw, ph, 18);
    panel.lineStyle(4, 0x8a5a12, 1);
    panel.strokeRoundedRect(x0, y0, pw, ph, 18);
    const title = this.add
      .text(GAME_W / 2, y0 + 34, tr("settings"), {
        fontFamily: "Arial, sans-serif",
        fontStyle: "bold",
        fontSize: "22px",
        color: "#6a4a12",
      })
      .setOrigin(0.5)
      .setDepth(D + 2);
    // Music + SFX toggles (procedural audio — no files, so no licensing).
    // Uniform rows (user 2026-08-02 "cùng màu, xếp ngay ngắn"): every setting is the
    // SAME green pill — same size, even 46px vertical rhythm. Toggle state lives in
    // the label text (BẬT/TẮT), not in the button colour.
    const ROW_W = 244;
    const ROW_H = 38;
    const rows: { g: Phaser.GameObjects.Graphics; tx: Phaser.GameObjects.Text; hit: Phaser.GameObjects.Rectangle }[] = [];
    const mkRow = (ty: number, label: string, onTap: () => void) => {
      const g = this.add.graphics().setDepth(D + 2);
      g.fillStyle(0x3a8a3a, 1);
      g.fillRoundedRect(GAME_W / 2 - ROW_W / 2, ty - ROW_H / 2, ROW_W, ROW_H, 12);
      g.lineStyle(3, 0x1f6329, 1);
      g.strokeRoundedRect(GAME_W / 2 - ROW_W / 2, ty - ROW_H / 2, ROW_W, ROW_H, 12);
      const tx = this.add
        .text(GAME_W / 2, ty, label, {
          fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "15px", color: "#ffffff",
        })
        .setOrigin(0.5)
        .setDepth(D + 3);
      const hit = this.add
        .rectangle(GAME_W / 2, ty, ROW_W, ROW_H, 0xffffff, 0.001)
        .setDepth(D + 4)
        .setInteractive({ useHandCursor: true });
      hit.on("pointerdown", onTap);
      const row = { g, tx, hit };
      rows.push(row);
      return row;
    };

    Audio.unlock(); // opening settings is a user gesture — safe to init audio
    const rowYs = [84, 130, 176, 222, 268, 314].map((dy) => y0 + dy);

    const mkToggle = (ty: number, label: string, get: () => boolean, set: (v: boolean) => void) => {
      const row = mkRow(ty, "", () => {
        set(!get());
        row.tx.setText(`${label}: ${get() ? tr("on") : tr("off")}`);
      });
      row.tx.setText(`${label}: ${get() ? tr("on") : tr("off")}`);
      return row;
    };
    // TRIMMED 2026-08-08 for the CrazyGames submission: Sound and Home only. Everything
    // else is commented out just below rather than deleted — put the rows back and restore
    // `ph` (see the note where it is declared) to bring the full menu back.
    //
    // The hidden rows were the only callers of these four, and noUnusedLocals fails the
    // build on an unused symbol. This line keeps them compiling; delete it when the rows
    // are restored. resetProgress() and openPlayLog() are otherwise untouched.
    void [getLang, setLang, this.openPlayLog, this.resetProgress];

    mkToggle(rowYs[0], tr("sfx"), () => Audio.isSfxOn, (v) => Audio.setSfx(v));

    /* ---- hidden for submission -------------------------------------------
    // Step guide (user 2026-07-30): default OFF; when ON the game points at the next move.
    mkToggle(rowYs[1], tr("guide"), () => this.guideMode, (v) => {
      this.guideMode = v;
      try { platform.storage.setItem("hopin_guide", v ? "1" : "0"); } catch { } // ignore
      if (!v) this.clearGuidePointer();
    });

    // Language switch: English default since 2026-08-08, tap flips vi ↔ en and the
    // modal reopens fully redrawn (booster bar too). The rest of the HUD keeps
    // universal words (Level/Home/Coin) so no live redraw is needed there.
    mkRow(rowYs[2], tr("language"), () => {
      setLang(getLang() === "vi" ? "en" : "vi");
      this.drawBoosters();
      kill();
      this.openSettings();
    });

    // Reset progress — replay from Level 1 (keeps gold; re-arms the tutorials). Two-tap
    // confirm so a stray tap can't wipe the player's climb (user 2026-07-31).
    let resetArmed = false;
    const resetRow = mkRow(rowYs[3], tr("resetBtn"), () => {
      if (!resetArmed) {
        resetArmed = true;
        resetRow.tx.setText(tr("resetConfirm"));
        this.time.delayedCall(2600, () => {
          if (resetRow.tx.active) { resetArmed = false; resetRow.tx.setText(tr("resetBtn")); }
        });
        return;
      }
      this.resetProgress();
    });

    // Nhật ký chơi — chép log ra clipboard (dùng được cả khi chơi trên GitHub).
    mkRow(rowYs[4], tr("logBtn"), () => { kill(); this.openPlayLog(); });
    ---- end hidden ------------------------------------------------------- */

    // Back to the Home screen + Close — same pill as everything above.
    mkRow(rowYs[1], tr("levelsBtn"), () => {
      // Walking out of a LIVE level is a failed attempt too — otherwise quitting when a
      // loss looks certain would dodge the heart (user 2026-08-02). That charge used to be
      // silent, which read as "no heart was taken at all", so ask first and name the price.
      // Once the level is already won/lost there is nothing to charge — leave straight away.
      if (this.won || this.lost) { this.scene.start("select"); return; }
      // THỬ THÁCH HẰNG NGÀY KHÔNG TÍNH TIM (user 2026-08-15: "quit không chơi daily challenge
      // thì k bị mất tim"). Bỏ dở một ván thường là né mất một ván thua nên phải trả giá; còn
      // thử thách thì bậc đã tiêu ngay lúc VÀO và không lấy lại được, nên thu thêm tim là
      // phạt hai lần cho một lượt.
      if (dailyRunning()) { kill(); this.scene.start("select"); return; }
      this.confirmHeartCost({
        title: tr("quitTitle"),
        body: tr("quitBody"),
        cancelLabel: tr("quitStay"),
        confirmLabel: tr("quitLeave"),
        onConfirm: () => {
          kill(); // drop the settings panel underneath
          spendLife();
          this.scene.start("select");
        },
      });
    });
    // Privacy Policy. Required IN GAME, not just on the submission form: their rules say a
    // game collecting anything beyond the SDK's own events has to display the notice, and
    // this one sends level results to Firebase. Opens in a new tab so the game is never
    // navigated away from mid-level.
    mkRow(rowYs[2], tr("privacyBtn"), () => openPrivacyPolicy());

    // Reset progress — chơi lại từ Level 1 (user 2026-11-22). Bấm HAI lần để xác nhận, để một cú
    // chạm nhầm không xoá cả chặng đường (luật cũ 2026-07-31, hàng này từng bị ẩn lúc nộp game).
    let resetArmed = false;
    const resetRow = mkRow(rowYs[3], tr("resetBtn"), () => {
      if (!resetArmed) {
        resetArmed = true;
        resetRow.tx.setText(tr("resetConfirm"));
        this.time.delayedCall(2600, () => {
          if (resetRow.tx.active) { resetArmed = false; resetRow.tx.setText(tr("resetBtn")); }
        });
        return;
      }
      this.resetProgress();
    });

    mkRow(y0 + ph - 30, tr("close"), () => kill());

    const kill = () => {
      dim.destroy();
      panel.destroy();
      title.destroy();
      for (const r of rows) { r.g.destroy(); r.tx.destroy(); r.hit.destroy(); }
    };
    dim.on("pointerdown", kill);
  }


  // =============================================================================================
  // GIAO DIỆN THEME HAMSTER (user 2026-11-24): menu cài đặt, pop-up thua (Revive), quà đăng nhập.
  // Vẽ bằng src/game/hamsterUI.ts (khung gỗ mật ong, biển gỗ tiêu đề, nút bóng viền socola) và
  // ảnh ChatGPT vẽ trong public/art/hamster/ui/. Bàn XE cũ vẫn dùng bản cũ của từng hàm.
  // =============================================================================================

  /** Menu / pop-up theme đang mở → đoàn hamster đứng hình (xem updateCrumb). */
  private menuOpen = false;
  private static loginOfferedThisSession = false;

  /** "🔄 Restart from Level 1" → "Restart from Level 1": bỏ emoji đầu nhãn cũ (nút mới đã có hình). */
  private plainLabel(s: string): string {
    return s.replace(/^[^\p{L}\p{N}]+/u, "").trim();
  }

  /** MENU CÀI ĐẶT (user 2026-11-24: "design cả menu lại cho đẹp với hợp với theme hơn"). */
  private openHamsterSettings() {
    if (this.menuOpen) return;
    const D = 200;
    Audio.unlock(); // mở menu là cú chạm của người chơi — bật âm thanh an toàn
    this.menuOpen = true;
    const rowH = 54, gap = 14, n = 4;
    const w = Math.min(GAME_W - 48, 360), h = 120 + n * rowH + (n - 1) * gap;
    const dim = dimmer(this, GAME_W, GAME_H, D, 0.55);
    const kill = () => { this.menuOpen = false; dim.destroy(); card.destroy(); };
    const card = themedCard(this, { cx: GAME_W / 2, cy: GAME_H / 2, w, h, depth: D + 1, title: tr("settings"), onClose: kill });
    dim.on("pointerdown", kill);
    const bw = w - 64;
    let y = card.top + 54 + rowH / 2;
    themedToggle(this, card.root, {
      x: 0, y, w: bw, h: rowH, label: this.plainLabel(tr("sfx")), iconOn: "ui-sound", iconOff: "ui-sound-off",
      get: () => Audio.isSfxOn, set: (v) => Audio.setSfx(v),
    });
    y += rowH + gap;
    themedButton(this, card.root, {
      x: 0, y, w: bw, h: rowH, label: tr("home"), style: "honey", icon: "ui-house", onTap: () => {
        // Bỏ một ván đang chơi = một lượt thua (mất tim, user 2026-08-02) — hỏi trước, nêu rõ giá.
        if (this.won || this.lost) { this.scene.start("select"); return; }
        if (dailyRunning()) { kill(); this.scene.start("select"); return; }
        this.confirmHeartCost({
          title: tr("quitTitle"), body: tr("quitBody"), cancelLabel: tr("quitStay"), confirmLabel: tr("quitLeave"),
          onConfirm: () => { kill(); spendLife(); this.scene.start("select"); },
        });
      },
    });
    y += rowH + gap;
    themedButton(this, card.root, {
      x: 0, y, w: bw, h: rowH, label: this.plainLabel(tr("privacyBtn")), style: "cream", icon: "ui-privacy", fontSize: 20,
      onTap: () => openPrivacyPolicy(),
    });
    y += rowH + gap;
    // Chơi lại từ đầu — bấm HAI lần (lần 1 đổi nhãn thành câu hỏi), để một cú chạm nhầm không xoá
    // cả chặng đường. Xoá TOÀN BỘ tiến trình: xem wipeProgress.
    let armed = false;
    const rb = themedButton(this, card.root, {
      x: 0, y, w: bw, h: rowH, label: this.plainLabel(tr("resetBtn")), style: "red", icon: "ui-restart", fontSize: 19,
      onTap: () => {
        if (!armed) {
          armed = true;
          rb.setLabel(this.plainLabel(tr("resetConfirm")));
          this.time.delayedCall(2600, () => { if (rb.root.active) { armed = false; rb.setLabel(this.plainLabel(tr("resetBtn"))); } });
          return;
        }
        this.menuOpen = false;
        this.resetProgress();
      },
    });
  }

  /** POP-UP THUA (user 2026-11-24: "design làm lại phần pop-up khi thua (Revive) cho đẹp"). */
  private showHamsterLose(pending?: ActiveChest) {
    platform.gameplayStop(); // ván đã dừng — lúc hợp lệ cho quảng cáo của nền tảng
    const REVIVE_COST = 300;
    const canAfford = this.gold >= REVIVE_COST;
    const D = 400;
    const dim = dimmer(this, GAME_W, GAME_H, D - 1, 0.0);
    this.tweens.add({ targets: dim, fillAlpha: 0.72, duration: 260 });
    // quầng sáng ấm sau thẻ
    const glow = this.add.circle(GAME_W / 2, GAME_H / 2 - 60, Math.min(GAME_W * 0.55, 260), 0xffb347, 0.16).setDepth(D - 1);
    this.tweens.add({ targets: glow, scale: 1.08, alpha: 0.24, duration: 1400, yoyo: true, repeat: -1, ease: "Sine.inOut" });
    const w = Math.min(GAME_W - 36, 364), h = 486;
    const card = themedCard(this, { cx: GAME_W / 2, cy: GAME_H / 2 + 6, w, h, depth: D, title: tr("queueFull"), titleSize: 30 });
    const R = card.root;
    const closeAll = () => { dim.destroy(); glow.destroy(); card.destroy(); };
    const top = card.top;
    // Chú hamster mệt bên hàng ô đầy — thở phập phồng nhẹ cho đỡ đứng im.
    if (this.textures.exists("lose-hero")) {
      const sh = this.add.ellipse(0, top + 196, 220, 20, 0xe9c99a, 0.9);
      const hero = fit(this.add.image(0, top + 122, "lose-hero"), 214);
      const hs = hero.scale;
      hero.setScale(hs * 0.4);
      this.tweens.add({ targets: hero, scale: hs, duration: 380, ease: "Back.out" });
      this.tweens.add({ targets: hero, y: top + 117, scaleY: hs * 1.02, duration: 1100, yoyo: true, repeat: -1, ease: "Sine.inOut", delay: 400 });
      R.add([sh, hero]);
    }
    // Ví xu (thanh trên cùng không còn ô xu — người chơi cần thấy số dư trước khi trả 300).
    const wallet = this.add.container(0, top + 236);
    const wg = this.add.graphics();
    const wt = this.add.text(12, 0, String(this.gold), { fontFamily: UI_FONT, fontSize: "20px", color: PAL.ink }).setOrigin(0, 0.5);
    const ww = wt.width + 52;
    wg.fillStyle(0xf3dcb2, 1).fillRoundedRect(-ww / 2, -16, ww, 32, 16);
    wg.lineStyle(2.5, 0xd9b67e, 1).strokeRoundedRect(-ww / 2, -16, ww, 32, 16);
    wallet.add(wg);
    if (this.textures.exists("ui-coin")) wallet.add(fit(this.add.image(-ww / 2 + 20, 0, "ui-coin"), 26));
    wt.setX(-ww / 2 + 38);
    wallet.add(wt);
    R.add(wallet);
    // Revive làm gì: THÊM 1 Ô CHỜ, bàn giữ nguyên (user 2026-08-08) — nói trước khi đòi xu.
    R.add(this.add.text(0, top + 274, tr("reviveDesc"), {
      fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "14px", color: PAL.ink, align: "center", wordWrap: { width: w - 70 },
    }).setOrigin(0.5));
    const bw = w - 60;
    // REVIVE (user 2026-08-01): trả xu, THÊM MỘT ô chờ trống — không dọn cả hàng.
    const revive = () => {
      if (this.gold < REVIVE_COST) return;
      this.addGold(-REVIVE_COST);
      this.lost = false;
      this.reviveCount += 1; // lượt này chưa kết thúc — dòng kết quả sau sẽ mang số này
      closeAll();
      this.slotCount += 1;
      this.slots.push(null);
      this.layoutSlots();
      if (this.slotWarnActive) this.stopSlotWarning();
      this.flashNewSlot(this.slotCount - 1);
      if (pending) this.parkChest(pending);
      platform.gameplayStart(); // cùng một lượt chơi tiếp tục
    };
    // Giá hiện CÙNG MỘT KIỂU với ví (đồng xu hamster + số), đủ hay thiếu xu đều vậy (user 2026-11-24:
    // "giá coin và cách hiển thị đang k khớp" — bản trước thiếu xu thì đổi sang chữ "Need 300 🪙").
    // Thiếu xu: nút xám + số trong ví đỏ lên, nhìn là thấy 200 < 300.
    const rv = themedButton(this, R, {
      x: 0, y: top + 332, w: bw, h: 68, label: "REVIVE",
      style: "green", icon: "booster-add", fontSize: 30, price: REVIVE_COST, onTap: revive,
    });
    if (!canAfford) {
      rv.setEnabled(false);
      wt.setColor("#d23b2a");
      this.tweens.add({ targets: wallet, x: 5, duration: 60, yoyo: true, repeat: 3, delay: 500 });
    } else this.tweens.add({ targets: rv.root, scale: 1.04, duration: 700, yoyo: true, repeat: -1, ease: "Sine.inOut", delay: 600 });
    // Chơi lại | Về Home — bỏ cuộc là mất 1 tim (user 2026-08-02), hỏi trước và nêu giá. Thử thách
    // hằng ngày miễn tim (user 2026-08-15).
    const gap = 14, hw = (bw - gap) / 2, by = top + 418;
    const freeRun = dailyRunning();
    themedButton(this, R, {
      x: -gap / 2 - hw / 2, y: by, w: hw, h: 52, label: tr("replay"), style: "honey", fontSize: 22, onTap: () => {
        if (freeRun) { closeAll(); this.startLevel(this.levelNum); return; }
        this.confirmHeartCost({
          title: tr("retryTitle"), body: tr("attemptCostBody"), cancelLabel: tr("cancel"), confirmLabel: tr("replay"),
          onConfirm: () => {
            const left = spendLife();
            closeAll();
            if (left <= 0 && !canEnterLevel()) { this.showOutOfHearts(); return; }
            this.startLevel(this.levelNum);
          },
        });
      },
    });
    themedButton(this, R, {
      x: gap / 2 + hw / 2, y: by, w: hw, h: 52, label: tr("home"), style: "cream", icon: "ui-house", fontSize: 22, onTap: () => {
        if (freeRun) { closeAll(); this.scene.start("select"); return; }
        this.confirmHeartCost({
          title: tr("quitTitle"), body: tr("attemptCostBody"), cancelLabel: tr("cancel"), confirmLabel: tr("quitLeave"),
          onConfirm: () => { spendLife(); closeAll(); this.scene.start("select"); },
        });
      },
    });
  }

  /** Booster tặng ở ngày `day`: xoay vòng các booster ĐÃ MỞ (chưa mở cái nào thì Add). */
  private loginBoosterKey(day: number): string {
    const unl = BOOSTERS.filter((b) => this.isBoosterUnlocked(b.key)).map((b) => b.key);
    return unl.length ? unl[(day - 1) % unl.length] : "add";
  }

  /** Toạ độ nút booster `key` ở thanh dưới (cùng phép tính với drawBoosters). */
  private boosterXY(key: string): { x: number; y: number } {
    const size = Math.min(this.boostBarH - 26, 78), gap = 14;
    const totalW = BOOSTERS.length * size + (BOOSTERS.length - 1) * gap;
    const i = Math.max(0, BOOSTERS.findIndex((b) => b.key === key));
    return { x: (GAME_W - totalW) / 2 + size / 2 + i * (size + gap), y: this.boostBarTop + size / 2 + 2 };
  }

  /** QUÀ ĐĂNG NHẬP (user 2026-11-24): mở khi hôm nay còn quà và người chơi đã có booster đầu tiên. */
  private maybeShowDailyLogin() {
    if (!this.crumb || this.won || this.lost || this.tutPaused || this.menuOpen || dailyRunning()) return;
    if (GameScene.loginOfferedThisSession) return;
    let progress = 1;
    try { progress = parseInt(platform.storage.getItem("pf_progress") ?? "1", 10) || 1; } catch { /* storage unavailable */ }
    if (Math.max(progress, this.levelNum) < LOGIN_FROM_LEVEL) return;
    const st = loginState();
    if (!st.claimable) return;
    GameScene.loginOfferedThisSession = true;
    this.showDailyLogin(st.day);
  }

  private showDailyLogin(today: number) {
    const D = 450;
    this.menuOpen = true;
    const dim = dimmer(this, GAME_W, GAME_H, D - 1, 0.62);
    const ch = 118; // chiều cao một ô ngày
    const w = Math.min(GAME_W - 28, 404), h = 80 + 2 * ch + 14 + 60 + 32 + 24 + 30; // ôm vừa nội dung
    let claimed = false;
    const close = () => { this.menuOpen = false; dim.destroy(); card.destroy(); };
    const card = themedCard(this, { cx: GAME_W / 2, cy: GAME_H / 2, w, h, depth: D, title: tr("loginTitle"), titleSize: 28, onClose: () => { if (!claimed) close(); } });
    const R = card.root, top = card.top;
    R.add(this.add.text(0, top + 50, tr("loginSub"), {
      fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "14px", color: PAL.ink, align: "center", wordWrap: { width: w - 70 },
    }).setOrigin(0.5));
    // 7 ô: hàng trên 4 ô, hàng dưới Ngày 5, 6 và Ngày 7 rộng gấp đôi (rương lớn).
    const inner = w - 56, cg = 10, cw = Math.floor((inner - 3 * cg) / 4);
    const rowY = [top + 80 + ch / 2, top + 80 + ch + 14 + ch / 2];
    const x0 = -inner / 2 + cw / 2;
    const cells: { day: number; x: number; y: number; w: number }[] = [];
    for (let d = 1; d <= 7; d++) {
      if (d <= 4) cells.push({ day: d, x: x0 + (d - 1) * (cw + cg), y: rowY[0], w: cw });
      else if (d <= 6) cells.push({ day: d, x: x0 + (d - 5) * (cw + cg), y: rowY[1], w: cw });
      else cells.push({ day: d, x: x0 + 2 * (cw + cg) + (cw + cg) / 2, y: rowY[1], w: cw * 2 + cg });
    }
    let todayCell: Phaser.GameObjects.Container | null = null;
    for (const c of cells) {
      const prize = LOGIN_DAYS[c.day - 1];
      const isToday = c.day === today, done = c.day < today;
      const box = this.add.container(c.x, c.y);
      const g = this.add.graphics();
      g.fillStyle(PAL.outline, 1).fillRoundedRect(-c.w / 2, -ch / 2, c.w, ch + 4, 14);
      g.fillStyle(isToday ? 0xffd25a : 0xfff7e6, 1).fillRoundedRect(-c.w / 2 + 3, -ch / 2 + 3, c.w - 6, ch - 2, 12);
      if (isToday) g.fillStyle(0xfff3c4, 1).fillRoundedRect(-c.w / 2 + 7, -ch / 2 + 24, c.w - 14, ch - 30, 9);
      // tab "Ngày N"
      g.fillStyle(isToday ? 0xec6a4c : 0xd08a3c, 1).fillRoundedRect(-c.w / 2 + 3, -ch / 2 + 3, c.w - 6, 20, { tl: 12, tr: 12, bl: 0, br: 0 });
      box.add(g);
      box.add(this.add.text(0, -ch / 2 + 13, trf("loginDay", { n: c.day }), { fontFamily: UI_FONT, fontSize: "14px", color: "#ffffff", stroke: "#5a3418", strokeThickness: 3 }).setOrigin(0.5));
      const big = c.day === 7;
      const giftKey = big ? "ui-gift-b" : "ui-gift-s";
      if (this.textures.exists(giftKey)) box.add(fit(this.add.image(big ? -c.w / 4 + 6 : 0, big ? 4 : -14, giftKey), big ? 70 : 40));
      // xu + booster
      const lineY1 = big ? -10 : 18, lineY2 = big ? 22 : 38, lx = big ? c.w / 4 - 8 : 0;
      const coinRow = this.add.container(lx, lineY1);
      const ct = this.add.text(0, 0, String(prize.coins), { fontFamily: UI_FONT, fontSize: big ? "20px" : "16px", color: PAL.ink }).setOrigin(0, 0.5);
      const cs = big ? 22 : 17;
      const rowW = cs + 4 + ct.width;
      if (this.textures.exists("ui-coin")) coinRow.add(fit(this.add.image(-rowW / 2 + cs / 2, 0, "ui-coin"), cs));
      ct.setX(-rowW / 2 + cs + 4);
      coinRow.add(ct);
      box.add(coinRow);
      const bk = this.loginBoosterKey(c.day);
      const bRow = this.add.container(lx, lineY2);
      const bt = this.add.text(0, 0, `x${prize.boosters}`, { fontFamily: UI_FONT, fontSize: big ? "20px" : "16px", color: PAL.ink }).setOrigin(0, 0.5);
      const bs = big ? 26 : 20;
      const bW = bs + 3 + bt.width;
      if (this.textures.exists(`booster-${bk}`)) bRow.add(fit(this.add.image(-bW / 2 + bs / 2, 0, `booster-${bk}`), bs));
      bt.setX(-bW / 2 + bs + 3);
      bRow.add(bt);
      box.add(bRow);
      if (done) {
        box.setAlpha(0.6);
        const tick = this.add.container(c.w / 2 - 14, ch / 2 - 12);
        tick.add(this.add.circle(0, 0, 13, 0x4cbf4f).setStrokeStyle(2.5, PAL.outline));
        tick.add(this.add.text(0, -1, "✓", { fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "16px", color: "#ffffff" }).setOrigin(0.5));
        R.add(box);
        R.add(tick.setPosition(c.x + c.w / 2 - 10, c.y - ch / 2 + 10)); // góc trên phải — không che số
        continue;
      }
      R.add(box);
      if (isToday) {
        todayCell = box;
        this.tweens.add({ targets: box, scale: 1.06, duration: 620, yoyo: true, repeat: -1, ease: "Sine.inOut" });
      }
    }
    const btnY = rowY[1] + ch / 2 + 60;
    const cb = themedButton(this, R, {
      x: 0, y: btnY, w: w - 90, h: 64, label: tr("loginClaim"), style: "green", fontSize: 30, onTap: () => {
        if (claimed) return;
        claimed = true;
        cb.setEnabled(false);
        const prize = claimLogin();
        const bk = this.loginBoosterKey(prize.day);
        this.addGold(prize.coins);
        this.boosterCounts[bk] = (this.boosterCounts[bk] ?? 0) + prize.boosters;
        this.saveBoosterCounts();
        Audio.finish();
        // ✓ đóng dấu lên ô hôm nay + xu bung ra + booster bay xuống đúng nút của nó ở thanh dưới.
        const tc = cells[prize.day - 1];
        const wx = GAME_W / 2 + tc.x, wy = GAME_H / 2 + tc.y;
        if (todayCell) { this.tweens.killTweensOf(todayCell); todayCell.setScale(1); }
        const stamp = this.add.container(wx, wy).setDepth(D + 5);
        stamp.add(this.add.circle(0, 0, 26, 0x4cbf4f).setStrokeStyle(4, PAL.outline));
        stamp.add(this.add.text(0, -2, "✓", { fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "30px", color: "#ffffff" }).setOrigin(0.5));
        stamp.setScale(0.3);
        this.tweens.add({ targets: stamp, scale: 1, duration: 260, ease: "Back.out" });
        for (let i = 0; i < 10; i++) {
          if (!this.textures.exists("ui-coin")) break;
          const cn = fit(this.add.image(wx, wy, "ui-coin"), 26).setDepth(D + 6);
          const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2, dist = 70 + Math.random() * 60;
          this.tweens.add({ targets: cn, x: wx + Math.cos(a) * dist, y: wy + Math.sin(a) * dist, alpha: 0, angle: (Math.random() - 0.5) * 120, duration: 650 + Math.random() * 200, ease: "Quad.out", delay: i * 25, onComplete: () => cn.destroy() });
        }
        const dest = this.boosterXY(bk);
        this.time.delayedCall(700, () => {
          stamp.destroy();
          close();
          this.drawBoosters();
          for (let i = 0; i < prize.boosters; i++) {
            if (!this.textures.exists(`booster-${bk}`)) break;
            const fly = fit(this.add.image(GAME_W / 2, GAME_H / 2, `booster-${bk}`), 54).setDepth(D + 6);
            const fs = fly.scale;
            this.tweens.add({ targets: fly, x: dest.x, y: dest.y, scale: fs * 0.7, duration: 520, ease: "Cubic.in", delay: i * 120, onComplete: () => fly.destroy() });
          }
          this.smallNotice(tr(prize.day === 1 ? "loginTomorrow2x" : "loginTomorrow"));
        });
      },
    });
  }

  // ---- Nhật ký chơi ---------------------------------------------------
  // Bản trên GitHub Pages là web tĩnh nên không có server nhận log; mọi ván chơi ở đó
  // trước nay bốc hơi sạch. Panel này liệt kê các ván đã lưu THEO NGÀY × THIẾT BỊ và cho
  // chép ra clipboard đúng định dạng playlog.jsonl, dán thẳng vào máy dev là phát lại được.
  private openPlayLog() {
    const D = 500;
    const groups = groupRuns();
    const pw = 320;
    const rowsN = Math.min(groups.length, 6);
    const ph = 150 + rowsN * 44 + 96;
    const x0 = GAME_W / 2 - pw / 2;
    const y0 = GAME_H / 2 - ph / 2;
    const objs: Phaser.GameObjects.GameObject[] = [];
    const dim = this.add.rectangle(GAME_W / 2, GAME_H / 2, GAME_W, GAME_H, 0x000000, 0.6).setDepth(D).setInteractive();
    const panel = this.add.graphics().setDepth(D + 1);
    panel.fillStyle(0xf7edd0, 1);
    panel.fillRoundedRect(x0, y0, pw, ph, 18);
    panel.lineStyle(4, 0x8a5a12, 1);
    panel.strokeRoundedRect(x0, y0, pw, ph, 18);
    objs.push(dim, panel);
    const txt = (x: number, y: number, t: string, size: number, color: string, origin = 0.5) =>
      this.add.text(x, y, t, { fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: size + "px", color })
        .setOrigin(origin, 0.5).setDepth(D + 2);
    objs.push(txt(GAME_W / 2, y0 + 28, tr("logTitle"), 20, "#6a4a12"));
    objs.push(txt(GAME_W / 2, y0 + 52, trf("logDevice", { d: deviceId() }), 13, "#8a6a2a"));

    const status = txt(GAME_W / 2, y0 + ph - 62, "", 13, "#2a7a2a");
    objs.push(status);

    const copy = async (text: string, label: string) => {
      if (!text) { status.setText(tr("logEmpty")); status.setColor("#b0392b"); return; }
      const ok = await copyToClipboard(text);
      status.setColor(ok ? "#2a7a2a" : "#b0392b");
      status.setText(ok ? trf("logCopied", { n: text.split("\n").length, what: label }) : tr("logCopyFail"));
    };

    // mỗi dòng = một (ngày × thiết bị)
    let y = y0 + 82;
    if (!groups.length) objs.push(txt(GAME_W / 2, y + 14, tr("logNone"), 14, "#8a6a2a"));
    for (const g of groups.slice(0, rowsN)) {
      const bw = pw - 44, bh = 38, bx = GAME_W / 2;
      const gg = this.add.graphics().setDepth(D + 2);
      gg.fillStyle(0x3a8a3a, 1);
      gg.fillRoundedRect(bx - bw / 2, y - bh / 2, bw, bh, 10);
      gg.lineStyle(2.5, 0x1f6329, 1);
      gg.strokeRoundedRect(bx - bw / 2, y - bh / 2, bw, bh, 10);
      const label = `${g.day}  ·  ${g.dev}`;
      const sub = trf("logRuns", { n: g.runs, w: g.wins });
      objs.push(gg,
        this.add.text(bx - bw / 2 + 12, y - 8, label, { fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "13px", color: "#ffffff" }).setOrigin(0, 0.5).setDepth(D + 3),
        this.add.text(bx - bw / 2 + 12, y + 8, sub, { fontFamily: "Arial, sans-serif", fontSize: "11px", color: "#eafff0" }).setOrigin(0, 0.5).setDepth(D + 3));
      const hit = this.add.rectangle(bx, y, bw, bh, 0xffffff, 0.001).setDepth(D + 4).setInteractive({ useHandCursor: true });
      hit.on("pointerdown", () => void copy(exportJsonl({ day: g.day, dev: g.dev }), g.day));
      objs.push(hit);
      y += 44;
    }

    // nút: chép tất cả · xoá · đóng
    const mkBtn = (bx: number, by: number, bw: number, label: string, fill: number, edge: number, onTap: () => void) => {
      const g2 = this.add.graphics().setDepth(D + 2);
      g2.fillStyle(fill, 1); g2.fillRoundedRect(bx - bw / 2, by - 17, bw, 34, 10);
      g2.lineStyle(2.5, edge, 1); g2.strokeRoundedRect(bx - bw / 2, by - 17, bw, 34, 10);
      const t2 = this.add.text(bx, by, label, { fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "13px", color: "#ffffff" }).setOrigin(0.5).setDepth(D + 3);
      const h2 = this.add.rectangle(bx, by, bw, 34, 0xffffff, 0.001).setDepth(D + 4).setInteractive({ useHandCursor: true });
      h2.on("pointerdown", onTap);
      objs.push(g2, t2, h2);
    };
    const by2 = y0 + ph - 34;
    const half = (pw - 56) / 2;
    mkBtn(GAME_W / 2 - half / 2 - 6, by2, half, tr("logCopyAll"), 0x2f6fd0, 0x1c4a94, () => void copy(exportJsonl(), tr("logAll")));
    let armed = false;
    mkBtn(GAME_W / 2 + half / 2 + 6, by2, half, tr("logClear"), 0xb23a2a, 0x7d2418, () => {
      if (!armed) { armed = true; status.setColor("#b0392b"); status.setText(tr("logClearConfirm")); return; }
      clearRuns(); status.setText(tr("logCleared"));
    });

    const kill = () => objs.forEach((o) => o.destroy());
    const closeBtn = this.add.text(GAME_W / 2, y0 + ph - 6, tr("close"), {
      fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "13px", color: "#8a5a12",
    }).setOrigin(0.5).setDepth(D + 3).setInteractive({ useHandCursor: true });
    objs.push(closeBtn);
    closeBtn.on("pointerdown", kill);
    dim.on("pointerdown", kill);
  }

  // Out of hearts after a failed attempt: buy with Coin or watch the refill timer, with
  // Home as the way out. Closing with a heart in hand drops straight back into the level.
  private showOutOfHearts() {
    let handled = false;
    showHeartsModal(this, {
      getGold: () => this.gold,
      spendGold: (n) => this.addGold(-n),
      onClose: () => {
        if (handled) return;
        handled = true;
        // A heart bought in the panel — or a still-open free-play window — drops
        // straight back into the level rather than bouncing to Home.
        if (getLives() > 0 || graceMsLeft() > 0) this.startLevel(this.levelNum);
        else this.scene.start("select");
      },
      extra: { label: tr("home"), onTap: () => { handled = true; this.scene.start("select"); } },
    });
  }

  // Wipe ALL progress (levels, gold, boosters, events, hearts) so the player restarts at Level 1
  // like a new player — see wipeProgress().
  private resetProgress() {
    wipeProgress();
    this.scene.start("game", { level: 1 });
  }

  // Small contextual notice just above the waiting bays.
  private smallNotice(msg: string) {
    const y = this.slotY - this.slotSize * 0.9;
    const t = this.add
      .text(GAME_W / 2, y, msg, {
        fontFamily: "Arial, sans-serif",
        fontStyle: "bold",
        fontSize: "15px",
        color: "#fff2c8",
        stroke: "#8a2a10",
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setDepth(320)
      .setScale(0.8);
    this.tweens.add({ targets: t, scale: 1, duration: 140, ease: "Back.out" });
    this.tweens.add({
      targets: t,
      y: y - 18,
      alpha: 0,
      delay: 650,
      duration: 480,
      ease: "Quad.out",
      onComplete: () => t.destroy(),
    });
  }

  // Too many cars on the road: bounce the "N/5" signal + a small notice.
  private trackFullNotice() {
    if (this.signalPost?.scene) {
      this.tweens.add({
        targets: this.signalPost,
        scale: 1.28,
        duration: 110,
        yoyo: true,
        repeat: 2,
        ease: "Quad.out",
      });
    }
    this.smallNotice(`Max ${MAX_ON_TRACK}/${MAX_ON_TRACK} cars on the track!`);
  }

  private toast(msg: string) {
    const y = GAME_H * 0.3;
    const label = this.add
      .text(0, 0, msg, {
        fontFamily: "Arial, sans-serif",
        fontStyle: "bold",
        fontSize: "24px",
        color: "#fff8d0",
        align: "center",
      })
      .setOrigin(0.5);
    // rounded pill behind the text for a chunky, readable banner
    const pw = label.width + 48;
    const ph = label.height + 26;
    const bg = this.add.graphics();
    bg.fillStyle(0x3a250a, 0.9);
    bg.fillRoundedRect(-pw / 2, -ph / 2, pw, ph, ph / 2);
    bg.lineStyle(3, 0xffd98a, 0.95);
    bg.strokeRoundedRect(-pw / 2, -ph / 2, pw, ph, ph / 2);

    const box = this.add.container(GAME_W / 2, y, [bg, label]).setDepth(300);
    box.setScale(0.6);
    // pop in, hold, then float up and fade
    this.tweens.add({ targets: box, scale: 1, duration: 200, ease: "Back.out" });
    this.tweens.add({
      targets: box,
      y: y - GAME_H * 0.06,
      alpha: 0,
      delay: 700,
      duration: 650,
      ease: "Quad.out",
      onComplete: () => box.destroy(),
    });
  }

  // Register a tight "trim" frame around a sprite's non-transparent pixels, so the
  // art's transparent padding doesn't affect its on-screen size. Runs once per key.
  // Procedural placeholder slime for a colour that has no slime-*.png yet: a glossy
  // rounded square in the tile colour with a little face, matching the real art's read.
  // A FACELESS board tile: flat palette colour with a thin darker rim + a soft top
  // gloss for a little depth. No eyes/mouth — keeps the mosaic clean (faces live only
  // on the tray cars). Uniform 128px so setTexture on reveal needs no resize juggling.
  // Tile BEVEL PHẲNG — bản gốc (user 2026-08-01 thử 3 bản "3D jelly" rồi quyết quay về:
  // các bản khối/hạt cườm đều nhiễu ở cỡ ô nhỏ; bản phẳng nguyên thuỷ sạch nhất).
  // Ô bàn cờ vẽ theo lối KHỐI KẸO NỔI (public/pixel-voxel-rendering/PLAYBOOK.md).
  // Toàn bộ khối — mặt trên phồng, mặt trước tối, 4 cạnh vát, sheen, bóng đổ — suy ra từ ĐÚNG
  // MỘT màu phẳng, nên không cần asset và không bao giờ lệch với palette.ts.
  //
  // HÌNH HỌC: khối vẽ CAO HƠN ô của nó — nắp trồi lên trên một dải `overlap = 0.2·h` (playbook
  // §3). Ở đây mỗi ô là một sprite VUÔNG riêng, nên phải chọn h sao cho (h + overlap) = w, tức
  // h = w/1.2; nếu không Phaser ép ảnh về vuông và khối bị nén dẹt.
  //
  // Playbook §1: dưới ~6px thì khối đọc thành nhiễu. Bàn 39×39 cho ô ~9px nên vẫn trên ngưỡng,
  // nhưng đó là lý do bàn càng thưa ô càng đẹp.
  private makeVoxelTileTexture(key: string, col: number, size = 128) {
    if (this.textures.exists(key)) this.textures.remove(key);
    const tex = this.textures.createCanvas(key, size, size);
    const ctx = tex?.getContext();
    if (!tex || !ctx) { this.makeTileTexture(key, col, size); return; }
    setVoxelFrontRatio(VOXEL_BODY);
    const margin = size * 0.06;                    // chừa chỗ cho bóng đổ tràn phải/dưới
    const w = size - margin * 2;
    const h = w / (1 + VOXEL_BODY);                // (h + ratio·h) = w → khối vừa khít ô vuông
    const overlap = voxelFrontOverlap(h);
    drawVoxelCube(ctx, margin, margin + overlap, w, h, [(col >> 16) & 0xff, (col >> 8) & 0xff, col & 0xff]);
    tex.refresh();
  }

  private makeTileTexture(key: string, col: number, size = 128) {
    if (this.textures.exists(key)) this.textures.remove(key);
    const g = this.make.graphics({ x: 0, y: 0 }, false);
    const r = size * 0.24;
    g.fillStyle(shade(col, 0.82), 1);
    g.fillRoundedRect(size * 0.03, size * 0.04, size * 0.94, size * 0.94, r); // thin rim
    g.fillStyle(col, 1);
    g.fillRoundedRect(size * 0.09, size * 0.08, size * 0.82, size * 0.82, r * 0.9); // flat body
    g.fillStyle(0xffffff, 0.18);
    g.fillRoundedRect(size * 0.18, size * 0.14, size * 0.5, size * 0.16, size * 0.09); // soft gloss
    // Two very small, very faint eyes — a hint of life without the noisy full face.
    g.fillStyle(0x2a2a34, 0.28);
    g.fillCircle(size * 0.42, size * 0.5, size * 0.032);
    g.fillCircle(size * 0.58, size * 0.5, size * 0.032);
    g.generateTexture(key, size, size);
    g.destroy();
  }

  private makeSlimeTexture(colorId: number, size = 128) {
    const key = `slime-${colorId}`;
    if (this.textures.exists(key)) this.textures.remove(key);
    const col = COLORS[colorId] ?? 0x888888;
    const g = this.make.graphics({ x: 0, y: 0 }, false);
    const r = size * 0.24;
    // The tile reads as the FLAT palette colour: fill almost the whole square with it,
    // only a thin slightly-darker rim for depth (a heavy dark base/outline made dark
    // hues like navy/brown look black and mismatch the editor swatch).
    g.fillStyle(shade(col, 0.82), 1);
    g.fillRoundedRect(size * 0.03, size * 0.04, size * 0.94, size * 0.94, r); // thin rim
    g.fillStyle(col, 1);
    g.fillRoundedRect(size * 0.09, size * 0.08, size * 0.82, size * 0.82, r * 0.9); // body = flat colour
    g.fillStyle(0xffffff, 0.2);
    g.fillRoundedRect(size * 0.18, size * 0.14, size * 0.38, size * 0.16, size * 0.09); // soft gloss
    // small, soft eyes (not solid black) so the hue still dominates at tiny sizes
    g.fillStyle(0x33333c, 0.75);
    g.fillCircle(size * 0.41, size * 0.47, size * 0.042);
    g.fillCircle(size * 0.59, size * 0.47, size * 0.042);
    g.generateTexture(key, size, size);
    g.destroy();
  }

  // Simple hand-drawn stand-ins for the obstacle tiles + special cars until the real
  // PNGs are dropped into public/art. Called only for keys whose file didn't load.
  private makePlaceholderTexture(key: string, size = 128) {
    if (this.textures.exists(key)) this.textures.remove(key);
    const g = this.make.graphics({ x: 0, y: 0 }, false);
    const rr = size * 0.22;
    const tile = (fill: number, edge: number) => {
      g.fillStyle(edge, 1);
      g.fillRoundedRect(size * 0.05, size * 0.05, size * 0.9, size * 0.9, rr);
      g.fillStyle(fill, 1);
      g.fillRoundedRect(size * 0.09, size * 0.08, size * 0.82, size * 0.82, rr * 0.9);
    };
    const carBody = (fill: number) => {
      g.fillStyle(0x2f3237, 1);
      g.fillRoundedRect(size * 0.24, size * 0.34, size * 0.52, size * 0.5, size * 0.1); // shadow/base
      g.fillStyle(fill, 1);
      g.fillRoundedRect(size * 0.24, size * 0.3, size * 0.52, size * 0.5, size * 0.1); // body
      g.fillStyle(0xffffff, 0.85);
      g.fillCircle(size * 0.37, size * 0.4, size * 0.05); // headlights (eyes)
      g.fillCircle(size * 0.63, size * 0.4, size * 0.05);
    };
    switch (key) {
      case "rock-hard":
        tile(0x646b76, 0x3a3f47); // dark slate = "unbreakable"
        g.lineStyle(size * 0.03, 0x3a3f47, 0.9);
        g.beginPath();
        g.moveTo(size * 0.32, size * 0.24);
        g.lineTo(size * 0.5, size * 0.5);
        g.lineTo(size * 0.4, size * 0.72);
        g.strokePath();
        break;
      case "rock-soft":
        tile(0xd9c08a, 0xb0955a);
        break;
      case "rock-soft-cracked":
        tile(0xd9c08a, 0xb0955a);
        g.lineStyle(size * 0.045, 0x6a5326, 1);
        g.beginPath();
        g.moveTo(size * 0.5, size * 0.1);
        g.lineTo(size * 0.42, size * 0.44);
        g.lineTo(size * 0.6, size * 0.62);
        g.lineTo(size * 0.48, size * 0.9);
        g.strokePath();
        break;
      case "wood":
        tile(0xb5834a, 0x7c5628);
        g.lineStyle(size * 0.02, 0x7c5628, 0.9);
        g.lineBetween(size * 0.09, size * 0.42, size * 0.91, size * 0.42);
        g.lineBetween(size * 0.09, size * 0.66, size * 0.91, size * 0.66);
        break;
      case "car-hammer":
        carBody(0x9aa0a6);
        g.fillStyle(0x6a4a2a, 1);
        g.fillRect(size * 0.47, size * 0.1, size * 0.06, size * 0.24); // handle
        g.fillStyle(0x555b61, 1);
        g.fillRoundedRect(size * 0.36, size * 0.06, size * 0.28, size * 0.12, size * 0.03); // head
        break;
      case "car-wood":
        carBody(0x9c6b3f);
        g.fillStyle(0xdadada, 1);
        g.fillCircle(size * 0.5, size * 0.2, size * 0.14); // saw blade
        g.fillStyle(0x8a8a8a, 1);
        g.fillCircle(size * 0.5, size * 0.2, size * 0.05);
        break;
      default:
        tile(0xcccccc, 0x888888);
    }
    g.generateTexture(key, size, size);
    g.destroy();
  }

  private trimTexture(key: string) {
    const tex = this.textures.get(key);
    if (!tex || tex.key === "__MISSING" || tex.has("trim")) return;
    const src = tex.getSourceImage() as HTMLImageElement;
    const cw = src.width;
    const ch = src.height;
    const canvas = document.createElement("canvas");
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(src, 0, 0);
    const data = ctx.getImageData(0, 0, cw, ch).data;
    const step = 3;
    let minX = cw;
    let minY = ch;
    let maxX = 0;
    let maxY = 0;
    for (let y = 0; y < ch; y += step) {
      for (let x = 0; x < cw; x += step) {
        if (data[(y * cw + x) * 4 + 3] > 12) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX <= minX || maxY <= minY) return;
    minX = Math.max(0, minX - step);
    minY = Math.max(0, minY - step);
    maxX = Math.min(cw - 1, maxX + step);
    maxY = Math.min(ch - 1, maxY + step);
    tex.add("trim", 0, minX, minY, maxX - minX, maxY - minY);
  }

  // ---- Chest rendering (a treasure chest) ----------------------------

  // A collector = a PRE-COLOURED car sprite picked by the chest's colour id (no
  // tint, so the baked outline / tyres / face stay crisp), with its seat count on
  // top. Auto-trimmed so any export size works. Rotated to follow the road.
  private makeChestView(chest: Chest, x: number, y: number): ChestView {
    const w = this.chestSize;
    const container = this.add.container(x, y).setDepth(DEPTH_CAR); // above the twin rope, below runners

    // HAMSTER level: khối = Ô VUÔNG màu có số (blockTexture), hamster chạy ra từ nó.
    const ham = !!this.crumb && (chest.kind ?? "color") === "color";
    // Special cars use their own sprite; colour cars use the pre-coloured one.
    const key = ham ? this.blockTexture(chest.color)
      : chest.kind === "hammer" ? "car-hammer" : chest.kind === "wood" ? "car-wood" : `car-${chest.color}`;
    const hasTrim = !ham && this.textures.get(key).has("trim");
    const img = hasTrim ? this.add.image(0, 0, key, "trim") : this.add.image(0, 0, key);
    img.setScale(((ham ? 1.3 : 1.15) * w) / (img.height || w)); // car height ≈ collector size · khối hamster TO (user 2026-11-22: "các ô hơi bé quá")
    const carW = img.displayWidth;
    const carH = img.displayHeight;

    // Centered on the car body (y=0) so it stays put no matter how the car sprite
    // rotates — an offset looked fine facing up but drifted off the body once the
    // car turned to drive horizontally along the line.
    const countText = this.add
      .text(0, ham ? -w * 0.05 : 0, String(chest.count), {
        fontFamily: ham ? '"Lilita One", Arial, sans-serif' : "Arial, sans-serif",
        fontStyle: ham ? "normal" : "bold",
        fontSize: `${Math.round(w * (ham ? 0.54 : 0.42))}px`,
        color: TEXT_LIGHT,
        stroke: ham ? "#" + (chest.color === 8 ? 0x9aa3b0 : shade(COLORS[chest.color] ?? 0, 0.45)).toString(16).padStart(6, "0") : "#00000099",
        strokeThickness: ham ? 7 : 5,
      })
      .setOrigin(0.5);

    const hit = this.add
      .rectangle(0, 0, carW, carH, 0xffffff, 0.001)
      .setInteractive({ useHandCursor: true });

    container.add([img, countText, hit]);

    // Placeholder special cars get a readable tag above them so hammer vs wood is
    // obvious (removed automatically once real art replaces the texture).
    if ((chest.kind === "hammer" || chest.kind === "wood") && this.missingArt.has(key)) {
      const tag = chest.kind === "hammer" ? "HAMMER" : "WOOD";
      const t = this.add
        .text(0, -carH * 0.52, tag, {
          fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: `${Math.round(w * 0.2)}px`,
          color: "#ffffff", stroke: "#000000", strokeThickness: 3,
        })
        .setOrigin(0.5);
      container.add(t);
    }

    container.setData("hit", hit);
    const view: ChestView = { chest, container, countText, carImg: img, inFlight: 0 };

    // BURIED car ("xe chôn"): its REAL colour still shows but WASHED-OUT toward a soft
    // pale blue (user 2026-07-25: "vẫn hiển thị màu mờ… mặc định màu xanh nhẹ đi"), with
    // a bold "?" over it — so you get a faint hue hint but the exact colour + seat count
    // stay a mystery until it reaches the front of its column (see revealBuried).
    if (chest.buried) {
      img.setTintFill(BURIED_TINT); // solid light-blue silhouette — real colour fully hidden
                                    // (returns only on reveal: reaches column front, or tapped)
      countText.setVisible(false);
      const q = this.add
        .text(0, 0, "?", {
          fontFamily: "Arial, sans-serif",
          fontStyle: "bold",
          fontSize: `${Math.round(w * 0.62)}px`,
          color: "#ffffff",
          stroke: "#2a3550",
          strokeThickness: Math.max(3, Math.round(w * 0.11)),
        })
        .setOrigin(0.5);
      container.add(q);
      view.qMark = q;
    }
    return view;
  }

  // Flip a buried car face-up (called when it reaches the front of its column, or
  // as a safety right before it enters the track). Small pop so the reveal reads.
  private revealBuried(view: ChestView) {
    if (!view.chest.buried) return;
    view.chest.buried = false;
    view.carImg.clearTint();
    view.carImg.setAlpha(1); // undo the ghost — full real colour on reveal
    view.countText.setVisible(true);
    view.qMark?.destroy();
    view.qMark = undefined;
    this.tweens.add({
      targets: view.container,
      scaleX: { from: 1.18, to: 1 },
      scaleY: { from: 1.18, to: 1 },
      duration: 170,
      ease: "Back.out",
    });
  }

  // ---- Launching ------------------------------------------------------

  private findInInventory(view: ChestView): { col: ChestView[]; r: number } | null {
    for (const col of this.invColumns) {
      const r = col.indexOf(view);
      if (r >= 0) return { col, r };
    }
    return null;
  }

  private launchFromInventory(view: ChestView) {
    if (this.won || this.handMode || this.magnetMode) return; // a booster claims this tap
    const pos = this.findInInventory(view);
    if (!pos || pos.r !== 0) return; // only the front chest of a column launches

    // Linked cars leave together. A member is launchable when NO non-member sits ahead
    // of it in its column — so a same-column STACKED pair (rows 0,1) launches as one unit
    // (its rope stays a clean short vertical link even buried deep, user 2026-07-27), while
    // a member with a stranger in front still waits for that column to drain.
    const group = this.groupOf(view);
    for (const v of group) {
      const p = this.findInInventory(v);
      if (!p || !p.col.slice(0, p.r).every((c) => group.includes(c))) {
        this.smallNotice(tr(group.length > 2 ? "twinWaitAll" : "twinWaitBoth"));
        return;
      }
    }

    // SLAM: a queue tap plays a TWO-HOP launch — the car hops up into a free waiting slot
    // (claiming it), then springs from the slot onto the ray. The slot stays RESERVED
    // (shown as "a car parked there") until the car fills & leaves; it returns there if it
    // can't fill. Needs a free slot AND room on the ray.
    if (this.slamMode) {
      const need = group.length;
      const freeSlots = this.slots.reduce((n, s) => n + (s ? 0 : 1), 0);
      if (freeSlots < need) { this.smallNotice(tr("slotsLocked")); return; }
      if (this.active.length + this.pending.length + need > MAX_ON_TRACK) { this.trackFullNotice(); return; }
      this.playPop();
      this.idleSince = this.time.now; // player acted → restart the idle-nudge timer
      // TELEMETRY: a queue tap is the player's core DECISION — log it with context (streamed live).
      const _p0 = this.findInInventory(group[0]); const launchEv = { ev: "launch", col: _p0 ? this.invColumns.indexOf(_p0.col) : -1, t: Math.round((typeof performance !== "undefined" ? performance.now() : 0) - this.playStart), colors: group.map((v) => v.chest.color), counts: group.map((v) => v.chest.count), buried: group.some((v) => !!(v.chest as unknown as { buried?: boolean }).buried), freeSlotsBefore: freeSlots, onRay: this.active.length + this.pending.length, twin: group.length > 1 };
      this.postLog(launchEv); // postLog tự gom vào playLog
      { const p0 = this.findInInventory(group[0]); if (p0) this.onGuideAction("q" + this.invColumns.indexOf(p0.col)); } // guide plan: player launched column j
      // A twin/triple must claim ADJACENT bays. If the free slots are scattered between
      // locked ones, shift the locked cars RIGHT first so a contiguous run opens on the left
      // (user 2026-07-31 — "nhường 2/3 ô trống cho xe đôi, xe 3"). Singles keep first-free.
      const startSlot = need >= 2 ? this.openAdjacentSlotsForGroup(need) : -1;
      group.forEach((v, k) => {
        const p = this.findInInventory(v)!;
        p.col.splice(p.r, 1);
        (v.container.getData("hit") as Phaser.GameObjects.Rectangle).disableInteractive();
        v.container.clearMask();
        this.revealBuried(v);
        const si = need >= 2 ? startSlot + k : this.slots.findIndex((s) => s === null);
        this.parkIntoSlot(v, si); // HOP 1: queue → waiting slot (claims slots[si] = v)
        // HOP 2: once it's up in the slot, spring it onto the ray (slot stays reserved/locked).
        this.time.delayedCall(340, () => {
          if (this.won || this.lost) return;
          const parked = this.slots[si] === v && !this.isOut(v);
          if (parked) this.relaunchFromSlot(si, true); // auto hop-2 of the queue launch — not a player bay tap (telemetry)
        });
      });
      this.notePeak();
      this.layoutInventory(true);
      this.updateSlotWarning();
      // Tutorial slam: bước 1 xong (đã phóng) → chờ ghost khoá ô xuất hiện (bước 11, bắt ở
      // updateSlotLocks). Twin intro (tutStep 8) cũng hoàn thành ở đây vì nhánh slam return sớm.
      if (this.tutStep === 1) { this.clearTutHint(); this.tutStep = this.crumb ? 0 : 11; } // hamster: bấm khối là xong (không có bước khoá ô / xe quay về)
      else if (this.tutStep === 8) { this.clearTutHint(); this.tutStep = 0; }
      return;
    }

    // TRAY mode: a queue tap STAGES the car(s) into the waiting bays (fill 1→5), never
    // straight to the ray — the bay then auto-launches them when their colour is reachable
    // (see autoRelaunchBays). Needs a free bay per member; a group needs that many.
    if (this.trayMode) {
      if (TRAY_BATCH && this.batchRunning) { this.smallNotice("Wait — the batch is out collecting!"); return; } // bays locked mid-run
      const freeBays = this.slots.reduce((n, s) => n + (s ? 0 : 1), 0);
      if (freeBays < group.length) { this.trackFullNotice(); return; }
      this.playPop();
      group.forEach((v) => {
        const p = this.findInInventory(v)!;
        p.col.splice(p.r, 1);
        const hit = v.container.getData("hit") as Phaser.GameObjects.Rectangle;
        hit.disableInteractive();
        v.container.clearMask();
        this.revealBuried(v); // it's committed to a bay → flip any "?" face-up
        // Stage into the FIRST EMPTY bay (parkIntoSlot marks it occupied), NOT a left-packed
        // count — after a batch, emptied cars leave GAPS, so counting occupied bays could aim
        // a new car straight onto one that's already parked (user bug: all cars piled onto
        // the "20" bay). findIndex always lands each car in a genuinely free slot.
        const si = this.slots.findIndex((s) => s === null);
        if (si >= 0) this.parkIntoSlot(v, si);
      });
      this.layoutInventory(true);
      this.updateSlotWarning();
      return;
    }

    // Road must have room for the whole group (a triple needs 3 free slots, etc.).
    if (this.active.length + this.pending.length + group.length > MAX_ON_TRACK) {
      this.trackFullNotice();
      return;
    }

    this.playPop(); // same cheerful "pop" as sending a car out of a waiting bay
    for (const v of group) {
      const p = this.findInInventory(v)!;
      p.col.splice(p.r, 1); // r === 0 → front of its column
      const hit = v.container.getData("hit") as Phaser.GameObjects.Rectangle;
      hit.disableInteractive();
      v.container.clearMask(); // leaving the inventory viewport
      this.pending.push(v);
    }
    this.layoutInventory(true); // the chests below slide straight up
    if (this.tutStep === 1) {
      this.clearTutHint(); // step 1 done; wait for a car to park, then guide step 2
      this.tutStep = 2;
    } else if (this.tutStep === 8) {
      this.clearTutHint(); // twin intro done — player sent the pair off
      this.tutStep = 0;
    }
  }

  private relaunchFromSlot(slotIndex: number, auto = false) {
    if (this.won || this.handMode || this.magnetMode) return; // a booster claims this tap
    if (this.trayMode && !auto && !this.slamMode) return; // one-way bays: no manual relaunch (auto-fire only). SLAM: tapping a bay IS the launch.
    const view = this.slots[slotIndex];
    if (!view) return;
    this.disarmBay(view); // clear any "about to hop" bob before it actually launches
    // Linked cars relaunch together (all are parked side by side). Only the members
    // still parked in bays join — any that already left are skipped.
    const group = this.groupOf(view).filter((m) => this.slots.includes(m));
    if (this.active.length + this.pending.length + group.length > MAX_ON_TRACK) {
      this.trackFullNotice();
      return;
    }
    // HAMSTER: không "pop" lúc khối bắt đầu gửi hamster (user 2026-11-22) — tiếng gặm/thả bánh thay.
    if (!this.crumb) this.playPop(); // cheerful "pop" as the car springs out of its bay
    if (!auto) this.idleSince = this.time.now; // real bay tap → restart the idle-nudge timer
    for (const m of group) { (m as unknown as { _capOut?: number })._capOut = m.chest.count; m.seqOut = this.boardSeq; } // trip start: seats + board seq (futility proof)
    if (!auto) { this.postLog({ ev: "bayTap", colors: group.map((m) => m.chest.color), counts: group.map((m) => m.chest.count), slot: slotIndex }); this.onGuideAction("bay" + slotIndex); } // slam: tapping a bay is the player's 2nd decision type
    for (const v of group) {
      const si = this.slots.indexOf(v);
      // TRAY mode: the car darts out to collect but its bay stays RESERVED (slots[si]
      // keeps pointing at it) so it returns to the SAME slot — matching the bot's
      // "collect from the bay, leave only when empty" model. Classic mode frees the slot.
      if (this.trayMode) { if (si >= 0) v.traySlot = si; }
      else if (si >= 0) this.slots[si] = null;
      (v.container.getData("hit") as Phaser.GameObjects.Rectangle).disableInteractive();
      // No in-place hop / hold: it goes straight to the ray. trySpawn glides it out
      // next frame — the glide itself IS the motion, so it feels immediate & smooth.
      // HAMSTER: khối ngồi yên ở ô chờ (ô vẫn khoá) và bắt đầu gửi hamster.
      if (this.crumb) this.startFetch(v);
      else this.pending.push(v);
    }
    if (this.tutStep === 3 || this.tutStep === 14) {
      this.clearTutHint(); // tutorial complete (3 = chế độ cũ, 14 = slam "xe quay về")
      this.tutStep = 0;
    }

    this.updateSlotWarning(); // a bay just freed → clear the full-queue warning
  }

  // TRAY_BATCH: launch the WHOLE batch — every car currently sitting in a bay darts out
  // onto the ray at once. Each keeps its bay RESERVED (traySlot) so a still-blocked car
  // returns to the same slot; emptied cars leave. The bays lock (batchRunning) until the
  // last batch car is off the ray. The squad chains laps while any member can still eat
  // (see canKeepCircling). GO is the only launch trigger in this mode — no auto-fire.
  private launchBatch() {
    if (!this.trayMode || !TRAY_BATCH) return;
    if (this.won || this.lost || this.handMode || this.magnetMode || this.tutPaused) return;
    if (this.batchRunning) return;
    const cars: ChestView[] = [];
    for (let i = 0; i < this.slots.length; i++) {
      const v = this.slots[i];
      if (v) cars.push(v);
    }
    if (cars.length === 0) return;
    this.playPop();
    this.batchRunning = true;
    for (let i = 0; i < this.slots.length; i++) {
      const v = this.slots[i];
      if (!v) continue;
      v.traySlot = i; // reserve this bay — the car returns here if still blocked
      this.disarmBay(v); // clear any leftover telegraph
      (v.container.getData("hit") as Phaser.GameObjects.Rectangle).disableInteractive();
      this.pending.push(v); // trySpawn glides it onto the ray next frames
    }
    this.batchLastProgress = this.time.now; // start the stale-timer
    this.updateGoButton();
    if (this.tutStep === 3) { this.clearTutHint(); this.tutStep = 0; }
  }

  // Synthesize a short "pop" via Web Audio (no audio asset needed).
  private playPop() {
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      if (!this.audioCtx) this.audioCtx = new Ctx();
      const ctx = this.audioCtx;
      if (ctx.state === "suspended") void ctx.resume();
      const t0 = ctx.currentTime;
      // Body: a bright bubbly "pop" that springs UPWARD in pitch (matches the car
      // hopping up out of its bay), quick attack + short decay.
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(320, t0);
      osc.frequency.exponentialRampToValueAtTime(880, t0 + 0.05);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.34, t0 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.13);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.15);
      // Sparkle: a tiny high "ting" on top for crispness.
      const ping = ctx.createOscillator();
      const pg = ctx.createGain();
      ping.type = "triangle";
      ping.frequency.setValueAtTime(1500, t0 + 0.015);
      pg.gain.setValueAtTime(0.0001, t0 + 0.015);
      pg.gain.exponentialRampToValueAtTime(0.12, t0 + 0.025);
      pg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.08);
      ping.connect(pg).connect(ctx.destination);
      ping.start(t0 + 0.015);
      ping.stop(t0 + 0.1);
    } catch {
      /* audio unavailable — ignore */
    }
  }

  // TRAY_BATCH: the whole batch (every bay car) must be able to roll out together, so the
  // ray cap rises to the bay count when the "Add" booster has grown it past 5 — otherwise a
  // 6th staged car would sit stuck in its bay waiting for a seat (looked like "the last car
  // launches much later"). Classic play keeps the hard 5-car cap.
  private onTrackCap(): number {
    return this.trayMode && TRAY_BATCH ? Math.max(MAX_ON_TRACK, this.slotCount) : MAX_ON_TRACK;
  }

  private trySpawn() {
    if (this.pending.length === 0) return;
    if (this.active.length >= this.onTrackCap()) return; // ray cap (5, or the bay count in batch mode)
    const head = this.pending[0];
    if (head.launchAt && this.time.now < head.launchAt) return; // still doing its launch hop
    const N = this.track.length;
    // SLAM: a car enters the ray at the node in line with the BAY it came from (directly
    // above its slot), not at the fixed Start — so it "rises straight up" from its slot.
    const start = (this.slamMode && !head.group && head.traySlot != null && this.slotXs[head.traySlot] != null)
      ? this.bayEntryNode(this.slotXs[head.traySlot]) : this.startIndex;

    // Linked cars roll onto the ray TOGETHER, spaced a few nodes apart, co-spawned in
    // one go (same glide duration) so none drifts ahead while a partner is still
    // gliding. The group's members sit contiguously at the front of the queue.
    let count = 1;
    if (head.group) {
      count = 0;
      for (const p of this.pending) {
        if (head.group.includes(p)) count++;
        else break;
      }
    }
    if (this.active.length + count > this.onTrackCap()) return;

    // Target node for each member: member 0 leads (furthest along); the rest trail by
    // TWIN_SPAWN_GAP each. So a group occupies startIndex .. startIndex+(count-1)*GAP.
    const posFor = (k: number) => {
      const raw = start + (count - 1 - k) * TWIN_SPAWN_GAP;
      return this.openTrack ? Math.min(raw, N - 1) : raw % N;
    };

    // Only roll on once EVERY node the group will occupy is clear of the cars already
    // circling. (Checking just the start node let a group's trailing members — 5 and 10
    // nodes back for a triple — spawn on top of a car sitting there, so linked cars
    // overlapped/hid others the moment they launched.)
    const clear = this.active.every((a) => {
      for (let k = 0; k < count; k++) {
        const d = (((a.pos - posFor(k)) % N) + N) % N;
        if (Math.min(d, N - d) < MIN_GAP) return false;
      }
      return true;
    });
    if (!clear) return;

    const members = this.pending.splice(0, count);
    if (count > 1) {
      let maxD = 0;
      members.forEach((m, k) => {
        const pos = posFor(k);
        maxD = Math.max(maxD, Phaser.Math.Distance.Between(m.container.x, m.container.y, this.lerpX(pos), this.lerpY(pos)));
      });
      const dur = Phaser.Math.Clamp(maxD * 0.8, 140, 260); // snappier group roll-on (user 2026-07-25: lên ray hơi chậm)
      members.forEach((m, k) => this.spawnCar(m, posFor(k), dur));
    } else {
      this.spawnCar(members[0], start);
    }
  }

  // SLAM: the track node closest to a bay's x-position, on the BOTTOM rail — a car
  // launched from that bay rises straight onto the ray here (and returns here).
  private bayEntryNode(slotX: number): number {
    let best = this.startIndex, bd = Infinity;
    for (let i = 0; i < this.track.length; i++) {
      const dx = this.track[i].x - slotX;
      const dy = this.track[i].y - this.beltBottom;
      const d = dx * dx + dy * dy * 4; // weight y so a bottom-edge node wins
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  // Push one car onto the ray at `pos`, gliding it there from wherever it sits (a
  // waiting bay / the lineup) and growing it back to full size — instead of a
  // teleport. It only starts DRIVING once the glide finishes (entering → false).
  private spawnCar(view: ChestView, pos: number, dur?: number) {
    view.launchAt = undefined;
    this.revealBuried(view); // safety: a booster can pull a still-buried back car onto the track
    this.tweens.killTweensOf(view.container); // stop any lingering launch hop
    view.container.clearMask(); // leaving the inventory viewport (Grab can pull a masked back car)
    const tx = this.lerpX(pos);
    const ty = this.lerpY(pos);
    const a: ActiveChest = {
      view,
      pos,
      lastNode: Math.floor(pos),
      steps: 0,
      lastShot: 0,
      approaching: true, // drive in fast until the first slime is grabbed
      entering: true, // glide onto the ray first, then start driving
    };
    this.active.push(a);
    const dist = Phaser.Math.Distance.Between(view.container.x, view.container.y, tx, ty);
    this.tweens.add({
      targets: view.container,
      x: tx,
      y: ty,
      scale: RAY_CAR_SCALE, // xe TRÊN RAY nhỏ 10%; xe ở queue/bay giữ nguyên kích thước
      alpha: 1, // back-row lineup cars are dimmed — fade back to full on the way in
      duration: dur ?? Phaser.Math.Clamp(dist * 0.8, 120, 220), // ~35% faster (user 2026-07-25: lên ray hơi chậm)
      ease: "Cubic.out", // springs out fast from the bay, then eases in — feels instant
      onComplete: () => {
        a.entering = false; // hand off to the driving system
      },
    });
  }

  // ---- Main loop ------------------------------------------------------

  update(time: number, delta: number) {
    const dt = delta / 1000;
    if (this.crumb) { this.updateCrumb(time, delta); return; } // HAMSTER: không có ray / xe chạy
    this.animateBelt(dt); // the Line belt runs continuously
    this.drawTwinLinks(); // holding-hands link between twin cars
    if (this.won || this.lost) return;
    if (this.tutPaused) return; // frozen while a tutorial is guiding the player
    const N = this.track.length;
    if (N === 0) return;

    if (AUTO_CIRCLE || this.trayMode || this.slamMode) this.computeReachableColors(); // which colours can be shot right now
    this.updateGuide(); // step-guide pointer (no-op unless the setting is ON)
    this.trySpawn();
    this.autoRelaunchBays(); // parked cars self-relaunch when their colour is reachable again
    if (this.trayMode && TRAY_BATCH) { this.endBatchStaleCheck(time); this.endBatchIfDone(); this.updateGoButton(); }
    if (this.trayMode) this.checkTrayStuck(); // one-way bays: all 5 blocked & idle → lose
    if (this.slamMode) this.updateSlotLocks(); // show 🔒 on bays whose car is out on the ray
    if (this.slamMode) this.updateIdleNudge(time); // pulse "tap me" on a waiting car after a lull

    // Live "cars on the ray" count on the start signal.
    if (this.signalCount) this.signalCount.setText(`${this.active.length}/${this.onTrackCap()}`);

    // Endgame speed-up: once the queue (zone 3) is empty, the in-play cars PICK
    // faster — a shorter cooldown PLUS grabbing every matching slime in sight each
    // tick — while their DRIVE speed stays exactly the same.
    const boost = this.queueEmpty();

    const groupStepped = new Set<ActiveChest>();
    for (const a of [...this.active]) {
      if (!this.active.includes(a)) continue; // pulled off by a group partner this frame
      if (groupStepped.has(a)) continue; // already advanced as part of a group this frame
      if (a.entering) continue; // still gliding onto the ray (tween-driven), not driving yet
      // Route done but slimes are still running to it (anywhere in the group): keep
      // DRIVING a bit further so they board on the ray (not chase it into a bay). Park
      // the moment the WHOLE group's runners are aboard.
      if (a.finishing && this.groupInFlight(a.view) <= 0) {
        this.parkChest(a);
        continue;
      }
      // Finished its route and holding-to-park: stay still until the group's last
      // runners board, THEN pull into a bay — so runners never chase it into the bay.
      if (a.parkPending) {
        if (this.groupInFlight(a.view) <= 0) this.parkChest(a);
        continue;
      }

      // Linked cars move as ONE rigid unit: every drivable member advances by the
      // SMALLEST allowed step, so spacing stays exactly constant and they travel at
      // identical speed (no catch-up wobble, no overlap). Works for 2, 3, … members.
      const mates = a.view.group
        ? this.active.filter((x) => a.view.group!.includes(x.view) && !x.parkPending && !x.entering)
        : [a];

      if (mates.length > 1) {
        let adv = Infinity;
        for (const m of mates) adv = Math.min(adv, this.freeAdvance(m, dt, boost));
        for (const m of mates) {
          if (!this.active.includes(m)) continue; // a partner parked the whole group already
          const parked = this.stepCar(m, adv, dt, boost);
          groupStepped.add(m);
          if (!parked && !m.finishing) this.tryShoot(m, time, boost);
        }
      } else {
        const parked = this.stepCar(a, this.freeAdvance(a, dt, boost), dt, boost);
        if (!parked && !a.finishing) this.tryShoot(a, time, boost); // finishing → just let last runners board
      }
    }

    this.updateRunners(dt);
  }

  // ---- HAMSTER loop ---------------------------------------------------------------------------
  // Cùng các bước gác như vòng xe (thắng/thua, tutorial đang dừng), chỉ khác phần "chạy": mỗi
  // khối trong ô chờ TỰ gửi một hamster mỗi FETCH_SEND_MS khi còn mẩu cùng màu với tới được;
  // không có thì đứng chờ trong ô (ô vẫn bị chiếm) — người chơi không phải bấm lại.
  // 230 → 340 (user 2026-11-22: "tốc độ ra của hamster ở các ô hơi nhanh quá, giảm 1 chút").
  private static readonly FETCH_SEND_MS = 340;
  private static readonly END_RUSH = 2.5;
  private endRush = 1;
  private updateCrumb(time: number, delta: number) {
    this.drawTwinLinks();
    // Thắng rồi vẫn cho đoàn đi nốt về nhà; thua thì không còn con nào ngoài đường.
    // TĂNG TỐC CUỐI VÁN (user 2026-11-24: "khi không còn ô nào ở hàng xếp, thì cho tốc độ chạy để
    // complete level nhanh hơn hẳn (làm như game cũ)"): hết khối trong hàng xếp → cả đoàn (ra ô,
    // chạy, gặm, về nhà) nhanh dần lên END_RUSH lần trong ~0.5s. Gộp với nút x2 nhưng trần 4×.
    const rushTo = !this.lost && this.queueEmpty() ? GameScene.END_RUSH : 1;
    this.endRush += (rushTo - this.endRush) * Math.min(1, delta / 250);
    const d = Math.min(delta, 50) * Math.min(this.speedMul * this.endRush, 4); // nút x2 / x1 · cuối ván
    if (this.won || this.lost) { this.fleet?.update(d); this.crumbView?.flush(); return; }
    if (this.tutPaused || this.menuOpen) return; // modal / tutorial / menu đang mở: đứng hình cả đoàn
    this.computeReachableColors();
    this.fleet?.update(d);
    for (const v of [...this.fetching]) {
      const st = this.fetchState.get(v);
      if (!st || v.left || !v.container.scene) { this.fetching.delete(v); continue; }
      if (v.chest.count - v.inFlight <= 0) continue; // mọi chỗ đã có hamster nhận, chờ nhặt
      st.timer -= d;
      if (st.timer > 0) continue;
      // Hamster nhảy ra TỪ KHỐI ở ô chờ (mép trên của khối).
      const from = { x: v.container.x, y: v.container.y - this.slotSize * 0.3 };
      // Vòng ngoài tranh chỉ khi cả bàn đứng im (xem trySend) — không thì đứng chờ trong ô.
      const r = this.fleet!.trySend(v.chest.color, v, from, this.fleet!.outbound === 0);
      if (r === "sent") {
        v.inFlight++;
        // Số trên khối = số hamster CÒN PHẢI CHO RA, giảm ngay lúc một con rời ô (user 2026-11-22:
        // "không thấy hamster chạy ra khỏi ô chờ mà số của ô chờ vẫn bị giảm" — trước đây số giảm
        // lúc gặm xong, trễ 2–7 giây sau khi con đó rời ô).
        v.countText.setText(String(Math.max(0, v.chest.count - v.inFlight)));
        st.timer = GameScene.FETCH_SEND_MS;
        st.noTargetSince = 0;
        this.crumbInFlight++;
        // NHƯ ANT (user 2026-11-22): con CUỐI của khối vừa xuất phát → khối rời ô luôn, không chờ
        // cả đoàn gặm xong. Mẩu của các con đang đi đã được giữ chỗ nên luật kẹt/thua không đổi.
        if (v.chest.count - v.inFlight <= 0) this.crumbDispatched(v);
        // (Không còn nhún khối mỗi lần một con lên đường — user 2026-11-22: "bỏ animation của ô chờ
        // khi có hamster chạy ra".)
      } else {
        // TỰ ĐỘNG (user 2026-11-22: "ở game này là tự động, người chơi không cần phải bấm"):
        // hết mẩu với tới được thì khối đứng chờ trong ô, có mẩu là tự gửi tiếp — không "quay về"
        // chờ bấm lại như xe cũ.
        st.timer = 120;
      }
    }
    this.checkTrayStuck();
    this.updateSlotLocks();
    this.updateIdleNudge(time);
    this.crumbView?.flush();
    // ĐO (chỉ bản dev): số khung có hamster đứng ngoài mặt khay — bot đọc window.__rim.
    if (import.meta.env.DEV && this.fleet && this.trayRect) {
      const t = this.trayRect, w = window as unknown as { __rim?: { frames: number; outFrames: number; maxOut: number } };
      const n = this.fleet.countOutside(t.x, t.y, t.x + t.w, Infinity); // đáy không xét: hamster nhảy ra từ các khối dưới khay
      w.__rim = w.__rim ?? { frames: 0, outFrames: 0, maxOut: 0 };
      w.__rim.frames++;
      if (n > 0) { w.__rim.outFrames++; w.__rim.maxOut = Math.max(w.__rim.maxOut, n); }
    }
  }

  /** Số hamster đang đi tới mẩu (đã xuất phát, chưa gặm xong) của MỌI khối, kể cả khối đã rời ô. */
  private crumbInFlight = 0;

  /** Khối đã cho ra hết hamster → rời ô (khối đôi/ba: khi cả nhóm đã cho ra hết). */
  private crumbDispatched(v: ChestView) {
    const mates = this.liveGroup(v);
    if (mates.some((m) => m.chest.count - m.inFlight > 0)) return;
    Audio.finish();
    for (const m of mates) { this.fetching.delete(m); this.leaveCar(m); }
  }

  /** Bấm khối ở ô chờ (hoặc tự bật sau khi lên ô chờ) → bắt đầu gửi hamster. */
  private startFetch(v: ChestView) {
    this.fetching.add(v);
    this.fetchState.set(v, { timer: 0, noTargetSince: 0 });
  }

  /** Hamster vừa nhấc mẩu k cho khối v. Đếm như một ô bị ăn ở bản xe. */
  private onCrumbPicked(k: number, v: ChestView) {
    // ĐO (chỉ bản dev, user 2026-11-22: "có case nào không có màu A mà con hamster màu A lại gặm
    // màu rồi mang về không?"): miếng phải ĐÚNG màu khối và màu con hamster; chân phải sát miếng.
    if (import.meta.env.DEV && this.crumb && this.fleet) {
      const w = window as unknown as { __pick?: { n: number; wrongColor: number; wrongHam: number; far: number; maxDist: number } };
      const st = (w.__pick = w.__pick ?? { n: 0, wrongColor: 0, wrongHam: 0, far: 0, maxDist: 0 });
      st.n++;
      if (this.crumb.patches[k].color !== v.chest.color) st.wrongColor++;
      if (this.fleet.lastPickColor !== v.chest.color) st.wrongHam++;
      const dd = this.fleet.lastPickDist;
      st.maxDist = Math.max(st.maxDist, Math.round(dd));
      if (dd > 60) st.far++;
    }
    this.crumbView?.erase(k);
    this.keysRemaining -= 1;
    this.boardSeq++;
    v.inFlight = Math.max(0, v.inFlight - 1);
    this.crumbInFlight = Math.max(0, this.crumbInFlight - 1);
    v.chest.count = Math.max(0, v.chest.count - 1);
    if (v.left) { if (this.keysRemaining <= 0) this.win(); return; } // khối đã rời ô lúc con cuối xuất phát
    v.countText.setText(String(Math.max(0, v.chest.count - v.inFlight))); // = số còn phải cho ra (xem vòng gửi)
    // (Không còn tiếng "pop" ở đây — tiếng gặm đã phát theo từng nhát, xem buildCrumbBoard.)
    if (v.chest.count <= 0) {
      Audio.finish();
      this.fetching.delete(v);
      this.finishCar(v); // khối đôi/ba: chỉ rời khi CẢ nhóm đầy (finishCar tự lo)
    }
    if (this.keysRemaining <= 0) this.win();
  }

  /** Khối/xe đang "ra đường": xe trên ray hoặc khối đang gửi hamster. */
  private isOut(v: ChestView): boolean {
    return this.fetching.has(v) || this.pending.includes(v) || this.active.some((a) => a.view === v);
  }

  /** Chữ tutorial: level hamster dùng bản "hamster" của câu (khoá …Ham trong i18n). */
  private crumbText(key: string): string {
    return this.crumb ? key + "Ham" : key;
  }

  // How far this car may advance this frame: a single uniform speed for EVERY car
  // (no "fresh car dashes in faster" — that read as jittery/uneven), clamped so it
  // never comes within MIN_GAP of another car. Same-group members are excluded — a
  // linked group's shared step is decided by the caller.
  private freeAdvance(a: ActiveChest, dt: number, boost: boolean): number {
    const N = this.track.length;
    const mates = a.view.group;
    let gapAhead = N;
    for (const b of this.active) {
      if (b === a) continue;
      if (mates && mates.includes(b.view)) continue; // group moves together, don't self-block
      const d = (((b.pos - a.pos) % N) + N) % N;
      if (d > 0 && d < gapAhead) gapAhead = d;
    }
    let adv = SPEED * (boost ? 2 : 1) * dt; // endgame (queue empty) → drive 2× faster too
    if (gapAhead - adv < MIN_GAP) adv = Math.max(0, gapAhead - MIN_GAP);
    return adv;
  }

  // Advance a car by `adv` nodes and steer its sprite. Handles reaching the end of an
  // open route / completing a ring lap → park (or hold for last runners). Returns true
  // if the car left the ray this frame (or is now holding to park) → skip its shooting.
  private stepCar(a: ActiveChest, adv: number, dt: number, boost: boolean): boolean {
    const N = this.track.length;
    if (adv <= 0) return false;
    if (this.openTrack) {
      // One-way line/U/arch: advance WITHOUT wrapping (no ring modulo) so the car
      // never teleports from the end back to the start.
      a.pos = Math.min(a.pos + adv, N - 1);
      while (a.lastNode < Math.floor(a.pos)) {
        a.lastNode++;
        a.steps++;
      }
      if (a.pos >= N - 1) {
        // Endgame (no cars left in the lineup) OR still-collectable (AUTO_CIRCLE): DON'T
        // retire to a bay — loop back to the entrance and keep hunting slimes.
        if (boost || this.canKeepCircling(a)) {
          a.pos = this.startIndex;
          a.lastNode = this.startIndex;
          a.steps = 0;
          a.view.container.setPosition(this.lerpX(a.pos), this.lerpY(a.pos));
          this.steerCar(a, dt);
          return false;
        }
        const end = this.track[N - 1];
        a.view.container.setPosition(end.x, end.y);
        this.steerCar(a, dt);
        if (this.groupInFlight(a.view) > 0) {
          a.parkPending = true;
          a.view.waiting = true; // last runners rush in
        } else this.parkChest(a);
        return true;
      }
      a.view.container.setPosition(this.lerpX(a.pos), this.lerpY(a.pos));
      this.steerCar(a, dt);
      return false;
    }
    a.pos = (a.pos + adv) % N;
    let guard = 0;
    while (a.lastNode !== Math.floor(a.pos) && guard++ < N) {
      a.lastNode = (a.lastNode + 1) % N;
      a.steps++;
      if (a.steps >= N) {
        // Completed a full loop without emptying. Endgame (lineup empty) OR still able
        // to collect more of its colour (AUTO_CIRCLE): keep looping instead of parking.
        if (boost || this.canKeepCircling(a)) {
          a.steps = 0;
          continue;
        }
        // Still have slimes running to it: DON'T stop — drive a bit further (up to one
        // more lap) so they board on the ray, then park (handled in the main loop the
        // moment inFlight hits 0). Only if that extra lap also elapses do we hold/park.
        if (this.groupInFlight(a.view) > 0 && !a.finishing) {
          a.finishing = true;
          a.view.waiting = true; // last runners rush in
          a.steps = 0;
          continue; // keep driving this frame
        }
        if (this.groupInFlight(a.view) > 0) {
          a.parkPending = true;
          a.view.waiting = true;
        } else this.parkChest(a);
        return true;
      }
    }
    a.view.container.setPosition(this.lerpX(a.pos), this.lerpY(a.pos));
    this.steerCar(a, dt);
    return false;
  }

  // Fire at same-colour targets in the car's line of sight, gated by the shot cooldown.
  private tryShoot(a: ActiveChest, time: number, boost: boolean) {
    const cooldown = boost ? SHOT_COOLDOWN / 3 : SHOT_COOLDOWN;
    if (time - a.lastShot < cooldown) return;
    let openSeats = a.view.chest.count - a.view.inFlight;
    if (openSeats <= 0) return;
    // Normal: grab up to TWO nearest slimes in sight per tick (snappier collecting, user
    // 2026-07-29). Boosted (queue empty): grab EVERY matching slime in the 3 lines of sight.
    const targets = this.findLosTargets(a);
    // ⚠ ĐỪNG HẠ SỐ NÀY ĐỂ "MỖI Ô MỘT TIA". Đã thử và nó sai tầng: bỏ bớt mục tiêu là đổi NHỊP
    // CHƠI chứ không phải đổi hiệu ứng — tốc độ ăn tụt còn một nửa (10ms cooldown nhỏ hơn một
    // khung hình, nên thực tế là 2 ô/khung ≈ 120 ô/giây → 60), và mọi level đang tune theo tốc
    // độ cũ. Muốn từng viên đạn đọc được thì GIÃN NHỊP chúng ở fireTo, đừng bắn ít đi.
    const take = boost ? targets.length : Math.min(2, targets.length);
    let fired = false;
    for (let k = 0; k < take && openSeats > 0; k++) {
      const idx = targets[k];
      if (!this.keys[idx]) continue; // already cleared this tick (e.g. same 2×2 unit)
      // In-place effects (no runner): soft rock cracks/shatters, wood pops.
      const code = this.level.board[idx];
      const kind = isObstacle(code) ? obstacleKind(code) : null;
      if (kind === "soft") this.hitSoftRock(a, idx);
      else if (kind === "wood") this.collectWood(a, idx);
      else this.fire(a, idx, k * BULLET_STAGGER_MS);
      openSeats--;
      fired = true;
    }
    if (fired) {
      a.lastShot = time;
      a.approaching = false; // first slime grabbed → back to normal drive speed
      if (this.batchRunning) this.batchLastProgress = time; // batch made progress → reset the stale-timer
    }
  }

  // True when the lineup queue (zone 3) has no cars left to launch — i.e. nothing
  // more will be pushed up. Used to speed up pickups for the in-play cars.
  private queueEmpty(): boolean {
    return !this.invColumns.some((col) => col.some((v) => v.container.scene));
  }

  // ---- Linked-car group helpers (twin = 2, triple = 3, …) -------------
  // All cars linked with `view`, in order; a solo car → just [view].
  private groupOf(view: ChestView): ChestView[] {
    return view.group ?? [view];
  }
  // Group members still in play (haven't driven off).
  private liveGroup(view: ChestView): ChestView[] {
    return this.groupOf(view).filter((m) => !m.left);
  }
  private isGrouped(view: ChestView): boolean {
    return !!view.group && view.group.length > 1;
  }
  // Total in-flight runners across the whole group — so a group never parks/leaves
  // while ANY member's critters are still running in.
  private groupInFlight(view: ChestView): number {
    return this.groupOf(view).reduce((n, m) => n + (m.left ? 0 : m.inFlight), 0);
  }

  // ---- Auto-drive helpers (AUTO_CIRCLE) -------------------------------
  // Colours that have at least one slime CURRENTLY REACHABLE — i.e. the first
  // occupied cell scanning inward from an edge (left/right/top/bottom) is a slime of
  // that colour, so a car of that colour can actually shoot it (blocked-behind slimes
  // don't count). Recomputed each frame in update(). This is the key signal: a car
  // keeps circling only while its colour is reachable, and parks (freeing the slot)
  // when it isn't — so blocked cars never hog the ray and deadlock the board.
  private reachableColors = new Set<number>();
  // Monotonic count of board changes (any slime/rock/wood removed). Pairs with
  // ChestView.futileAtSeq: a car's "my trip ate nothing" proof only holds while
  // the board is exactly as that trip toured it.
  private boardSeq = 0;
  private lastStuckProbe = 0; // throttle for the stuck-state telemetry probe
  private computeReachableColors(sample?: Map<number, number>) {
    this.reachableColors.clear();
    if (this.crumb) {
      // HAMSTER: màu có ít nhất một mẩu sát mép tranh / sát chỗ trống thông ra ngoài, chưa ai nhận.
      const B = this.crumb;
      for (let k = 0; k < B.patches.length; k++) {
        const c = B.patches[k].color;
        if (this.reachableColors.has(c) || !B.canTake(k)) continue;
        this.reachableColors.add(c);
        if (sample && !sample.has(c)) sample.set(c, B.patches[k].pix[0]);
      }
      return;
    }
    const cols = this.level.cols, rows = this.level.rows;
    const board = this.level.board;
    const addHit = (hit: { idx: number; steps: number } | null) => {
      if (!hit) return;
      if (this.hiddenSet.has(hit.idx)) return; // a "?" slime isn't collectable yet
      if (this.boxAt.has(hit.idx)) return; // dưới hộp socola còn đóng — chưa với tới được
      const code = board[hit.idx];
      if (code >= 0 && code < HARD_ROCK) {
        this.reachableColors.add(code); // exposed slime
        if (sample && !sample.has(code)) sample.set(code, hit.idx); // probe: remember ONE cell per colour
      }
    };
    // Cast the SAME 3 rays the car shoots (straight + two 45° diagonals) from every
    // lane of every edge the track actually runs along — so this matches real LOS
    // exactly (diagonals count), and edges the car never drives (e.g. a U's top) don't.
    const k = this.trackKind;
    const useBottom = k !== "arch"; // line / u / square / rect drive the bottom
    const useTop = k === "arch" || k === "square" || k === "rect";
    const useLeft = k === "u" || k === "arch" || k === "square" || k === "rect";
    const useRight = useLeft;
    for (let sc = 0; sc < cols; sc++) {
      if (useBottom) {
        addHit(this.rayHit(rows - 1, sc, -1, 0));
        addHit(this.rayHit(rows - 1, sc - 1, -1, -1));
        addHit(this.rayHit(rows - 1, sc + 1, -1, 1));
      }
      if (useTop) {
        addHit(this.rayHit(0, sc, 1, 0));
        addHit(this.rayHit(0, sc - 1, 1, -1));
        addHit(this.rayHit(0, sc + 1, 1, 1));
      }
    }
    for (let sr = 0; sr < rows; sr++) {
      if (useLeft) {
        addHit(this.rayHit(sr, 0, 0, 1));
        addHit(this.rayHit(sr - 1, 0, -1, 1));
        addHit(this.rayHit(sr + 1, 0, 1, 1));
      }
      if (useRight) {
        addHit(this.rayHit(sr, cols - 1, 0, -1));
        addHit(this.rayHit(sr - 1, cols - 1, -1, -1));
        addHit(this.rayHit(sr + 1, cols - 1, 1, -1));
      }
    }
  }

  // Can THIS one car still grab something right now: a normal colour car with an open
  // seat whose colour is currently reachable. (Obstacle cars are excluded from auto.)
  private carCanCollect(v: ChestView): boolean {
    if ((v.chest.kind ?? "color") !== "color") return false;
    if (v.chest.count - v.inFlight <= 0) return false; // no free seat to fill
    return this.reachableColors.has(v.chest.color);
  }

  // A bay car worth tapping RIGHT NOW: colour reachable AND not freshly PROVEN futile —
  // a car whose whole trip ate nothing on this exact board has no real move, whatever
  // the ray model claims (belt-and-braces against any model/route divergence; the mark
  // clears the moment anything on the board changes).
  private bayCarLive(v: ChestView): boolean {
    return this.carCanCollect(v) && v.futileAtSeq !== this.boardSeq;
  }

  // A car keeps circling (instead of parking) while it can still collect. Linked cars
  // move as ONE unit, so the whole group keeps going if ANY member can still collect.
  private canKeepCircling(a: ActiveChest): boolean {
    // TRAY_BATCH: the batch circles as ONE squad — NO member ever parks on its own at a
    // lap-end (an instantaneous "nothing reachable right now" is a transient: a teammate
    // mid-travel or a colour not yet peeled to the edge). The squad keeps looping until the
    // batch is genuinely stale (no collection by ANY member for a grace window) and then
    // ALL members park together (endBatchStaleCheck). So here: keep circling while running.
    // SLAM (user 2026-07-29/30): a car out on the ray KEEPS circling while it can still collect its
    // colour, instead of returning to its bay after one lap — only retires to the bay when nothing
    // is left to grab. Its bay stays reserved throughout (slam never auto-relaunches from bays).
    // ⚠ MUST be checked BEFORE the tray-batch branch: slam sets trayMode=true, so the old order
    // short-circuited to `batchRunning` (always false in slam) and cars never kept circling.
    if (this.slamMode) return this.liveGroup(a.view).some((m) => this.carCanCollect(m));
    if (this.trayMode && TRAY_BATCH) return this.batchRunning;
    if (!AUTO_CIRCLE) return false;
    return this.liveGroup(a.view).some((m) => this.carCanCollect(m));
  }

  // A parked bay car "wants out" when it has a seat, its colour is reachable again (an
  // outer ring was peeled), and no other active/pending car of that colour is already
  // handling it.
  private bayMemberWantsOut(c: ChestView): boolean {
    if (!this.carCanCollect(c)) return false;
    const color = c.chest.color;
    const sameColour = (x: ChestView) => x.chest.color === color && (x.chest.kind ?? "color") === "color";
    const busy =
      this.active.some((a) => sameColour(a.view) && a.view.chest.count > 0) ||
      this.pending.some((p) => sameColour(p) && p.chest.count > 0);
    return !busy;
  }

  // Mechanic 2: a parked car (or linked group) hops back onto the ray by itself when it
  // can collect again. Track cap (5) still applies — a triple needs 3 free slots, etc.
  // The car doesn't jump out instantly: it first BOBS in place for a beat (armBay) so
  // the player can SEE it's about to relaunch, then it launches (see the telegraph const).
  private autoRelaunchBays() {
    if (this.slamMode) return; // SLAM: bay cars launch ONLY when the player taps them, never auto
    if (this.trayMode && TRAY_BATCH) return; // batch tray: cars fire only via the GO button, never auto
    if (!AUTO_CIRCLE && !this.trayMode) return;
    if (this.tutStep > 0 || this.handMode || this.magnetMode) {
      this.disarmAllBays(); // tutorial/booster takes over — don't leave a car bobbing
      return;
    }

    // Pass 1: cancel the telegraph on any armed car that lost its work (e.g. another
    // car of that colour grabbed the slimes first) — it should stop bobbing.
    for (const v of this.slots) {
      if (!v || v.armAt === undefined) continue;
      if (!this.liveGroup(v).some((c) => this.bayMemberWantsOut(c))) this.disarmBay(v);
    }

    // Pass 2: arm the first eligible bay, or launch it once it's bobbed long enough.
    for (let i = 0; i < this.slots.length; i++) {
      const v = this.slots[i];
      if (!v) continue;
      // TRAY: a reserved bay still points at its car while that car is darting out on the
      // ray — don't try to re-launch a car that's already flying.
      if (this.trayMode && (this.active.some((a) => a.view === v) || this.pending.includes(v))) continue;
      if ((v.chest.kind ?? "color") !== "color") continue;
      // A linked group relaunches together. If a live member isn't also parked, leave
      // the group alone (don't split it) — let manual control handle that odd state.
      const live = this.liveGroup(v);
      if (live.some((m) => !this.slots.includes(m))) continue;
      if (this.active.length + this.pending.length + live.length > MAX_ON_TRACK) continue; // no room
      // relaunch if ANY member wants out (for a group, one member with work is enough)
      if (!live.some((c) => this.bayMemberWantsOut(c))) continue;

      if (v.armAt === undefined) {
        this.armBay(v); // start the "I'm about to hop out" bob
        return; // one bay per frame — next frames drive the timer / other bays
      }
      if (this.time.now - v.armAt < AUTO_RELAUNCH_TELEGRAPH_MS) return; // still bobbing
      this.disarmBay(v);
      this.relaunchFromSlot(i, true); // auto — handles the whole group itself
      return;
    }
  }

  // TRAY_BATCH: end the run when the squad is STALE — no member has collected anything for
  // BATCH_END_GRACE (so no more peeling is happening; the batch can't progress). Park every
  // still-circling car back to its reserved bay TOGETHER (emptied ones already drove off),
  // so a blocked car never drops out of the squad mid-run on a transient dead frame.
  private endBatchStaleCheck(time: number) {
    if (!this.batchRunning) return;
    if (this.pending.length > 0) return; // squad still rolling onto the ray
    if (this.active.length === 0) return; // endBatchIfDone will close it out
    if (this.active.some((a) => a.entering)) return; // a member still gliding on
    if (this.active.some((a) => this.groupInFlight(a.view) > 0)) return; // runners still boarding
    if (time - this.batchLastProgress < BATCH_END_GRACE) return; // collected recently → keep going
    // Batch done: return the whole squad to the bays LEFT-PACKED (adjacent, no gaps) — the
    // emptied cars already drove off, so the still-blocked ones queue up neatly from slot 0
    // for the next GO (user: "khi batch về hàng đợi thì các xe xếp cạnh nhau"). Packing here
    // also means the bays never carry mid-row gaps, so staging can't collide onto a taken bay.
    const squad = this.active.map((a) => a.view);
    for (const a of [...this.active]) { this.removeActive(a); a.view.waiting = false; }
    for (let i = 0; i < this.slots.length; i++) this.slots[i] = null; // drop stale reservations
    squad.forEach((v, i) => { v.traySlot = i; this.parkIntoSlot(v, i); });
  }

  // TRAY_BATCH: the batch is finished once every one of its cars is off the ray — the
  // blocked ones have returned to their bays and the emptied ones have driven away. Flip
  // the lock off so the player can stage more and press GO again.
  private endBatchIfDone() {
    if (!this.batchRunning) return;
    if (this.active.length > 0 || this.pending.length > 0) return; // squad still moving
    this.batchRunning = false;
    this.updateSlotWarning();
    this.updateGoButton();
  }

  // ---- STEP GUIDE (user 2026-07-30) --------------------------------------------------
  // "Lấy kết quả của con bot thắng": from the CURRENT board/queue/bay state, fork-simulate each
  // candidate move with the greedy solver — recommend the first move that opens a WINNING line.
  // Falls back to the plain greedy priority when no simulated candidate wins (bot-unwinnable spots).

  // Snapshot of the live game reduced to solver form. Cell colours come from the still-alive key
  // sprites (this.keys) so collected cells read as empty; layer2 bottoms that are still hidden
  // under a top tile are carried so the sim reveals them exactly like the game does.
  private captureSimState() {
    const cols = this.level.cols, rows = this.level.rows;
    const occ = new Array(cols * rows).fill(-1);
    let boxed = 0;
    for (let i = 0; i < cols * rows; i++) {
      const k = this.keys[i];
      if (k && k.scene) occ[i] = this.level.board[i];
      // HỘP SOCOLA: bộ giải KHÔNG mô hình hoá việc mở hộp. Cho ô dưới hộp thành mã chặn để
      // nó không ăn xuyên hộp, và đếm riêng số ô ấy vào `remaining` để nó không bao giờ tuyên
      // bố THẮNG khi hộp còn đóng. Hệ quả: trên level có hộp, gợi ý từng bước rơi về tham lam
      // thay vì đi theo một ván thắng mô phỏng — đúng hơn là đưa lời khuyên dựa trên luật sai.
      if (this.boxAt.has(i)) { occ[i] = HARD_ROCK; boxed++; }
    }
    // level.board/layer2 are mutated in place as tops are eaten (board[i] becomes the revealed
    // bottom, layer2[i] flips to -1) — so board+layer2 already ARE the current truth.
    const lay = this.level.layer2 ? this.level.layer2.map((v, i) => (v >= 0 && this.keys[i] && this.keys[i]!.scene ? v : -1)) : null;
    const queue = this.invColumns.map((col) => col.filter((v) => v.container.scene).map((v) => ({ color: v.chest.color, cap: Math.max(0, v.chest.count - v.inFlight), pid: v.chest.pairId ?? null })));
    const parked = this.slots.map((v) => (v ? { color: v.chest.color, cap: Math.max(0, v.chest.count - v.inFlight), pid: v.chest.pairId ?? null } : null));
    return { cols, rows, occ, lay, queue, parked, hid: [...this.hiddenSet], boxed };
  }

  // Greedy playout from a solver-form state; returns true if it clears the board. Mirrors the
  // Node-side solvable() priority: productive bay car → productive queue front (groups whole) →
  // dig longest column → stuck=lose. Layer2-aware. Bounded steps.
  // Randomised bay-aware ROLLOUT from a solver-form state ("lấy kết quả của con bot thắng"):
  // play to the end with light random tie-breaking; return whether it WON and the FIRST move
  // it made. computeGuideTarget runs many seeds and advises the first move of a winning line.
  // Randomised bay-aware ROLLOUT from a solver-form state. Plays to the end with light random
  // tie-breaking and records the FULL move sequence — one entry per player tap ("bay<i>" = tap the
  // parked car in slot i, "q<j>" = launch the front of queue column j). Returns win + plan + how
  // much was left uneaten (for best-effort ranking when nothing wins).
  // trip-sim v2 — mô phỏng HÀNH TRÌNH xe (verify per-trip 13/17 khớp thật, các chuyến "ăn 0"
  // đoán trúng): vào ray ngay trên Ô CHỜ, chạy CCW, ăn nearest-first theo lane đi qua (3 tia từ
  // vị trí xe, tia bắn lại sau mỗi con, ≤14 con/lượt-qua-lane), cuối vòng auto-continue nếu màu
  // còn reachable. Slam 2-hop: xe chiếm slot trống đầu NGAY khi phóng.
  private simRollout(
    s: { cols: number; rows: number; occ: number[]; lay: number[] | null; queue: { color: number; cap: number; pid: number | null }[][]; parked: ({ color: number; cap: number; pid: number | null } | null)[]; hid?: number[]; boxed?: number },
    seed: number,
    forceFirst?: string,
    natural = false, // lối NGƯỜI: gần như không phá cách, trong nhóm chọn nước ăn nhiều nhất
  ): { win: boolean; plan: string[]; left: number } {
    const { cols, rows } = s;
    let x = (seed >>> 0) || 1;
    const rng = () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 0xffffffff; };
    const occ = s.occ.slice();
    const lay = s.lay ? s.lay.slice() : null;
    const queue = s.queue.map((c) => c.map((m) => ({ ...m })));
    const slots: ({ color: number; cap: number; pid: number | null } | null)[] = s.parked.map((p) => (p ? { ...p } : null));
    const isC = (v: number) => v >= 0 && v < 90;
    // slime "?" ẨN: chặn tia + không target được tới khi 1 ô kề 4-hướng bị ăn (hiddenSet thật).
    // `h` nằm TRONG Cell state (không phải closure chung) — các ước lượng trên CLONE không được
    // làm lộ "?" của dòng chính (bug 2026-07-31).
    // `s.boxed` = ô đang nằm dưới hộp socola: đã bị che thành mã chặn trong occ, nhưng vẫn là
    // slime phải ăn, nên cộng vào đây — bộ giải không mở được hộp thì cũng không được thắng.
    let remaining = occ.reduce((a, v) => a + (isC(v) ? 1 : 0), 0) + (lay ? lay.reduce((a, v) => a + (v >= 0 ? 1 : 0), 0) : 0) + (s.boxed ?? 0);
    type Cell = { o: number[]; l: number[] | null; h: Set<number> };
    const clearCell = (st: Cell, i: number) => {
      if (st.l && st.l[i] >= 0) { st.o[i] = st.l[i]; st.l[i] = -1; } else st.o[i] = -1;
      if (st.h.size) { // lộ "?" ở 4 ô kề (revealHiddenAround)
        const r = (i / cols) | 0, c = i % cols;
        if (r > 0) st.h.delete(i - cols);
        if (r < rows - 1) st.h.delete(i + cols);
        if (c > 0) st.h.delete(i - 1);
        if (c < cols - 1) st.h.delete(i + 1);
      }
    };
    const rayHit = (o: number[], sr: number, sc: number, dr: number, dc: number): { idx: number; steps: number } | null => {
      // ĐÁ (≥90) chặn tia như GameScene.rayHit thật (tia dừng ở MỌI tile) nhưng không là target.
      const blockAt = (r: number, c: number) => { if (r < 0 || r >= rows || c < 0 || c >= cols) return false; const v = o[r * cols + c]; return isC(v) || v >= 90; };
      const diagonal = dr !== 0 && dc !== 0;
      let r = sr, c = sc, st = 0;
      while (r >= 0 && r < rows && c >= 0 && c < cols) {
        const idx = r * cols + c;
        if (o[idx] >= 90) return null;
        if (isC(o[idx])) return { idx, steps: st };
        if (diagonal && blockAt(r, c + dc) && blockAt(r + dr, c)) return null;
        r += dr; c += dc; st++;
      }
      return null;
    };
    // lane sequence CCW: bottom 0..cols-1, right rows-1..0, top cols-1..0, left 0..rows-1
    const seq: { e: string; l: number }[] = [];
    for (let sc = 0; sc < cols; sc++) seq.push({ e: "b", l: sc });
    for (let sr = rows - 1; sr >= 0; sr--) seq.push({ e: "r", l: sr });
    for (let sc = cols - 1; sc >= 0; sc--) seq.push({ e: "t", l: sc });
    for (let sr = 0; sr < rows; sr++) seq.push({ e: "l", l: sr });
    const NL = seq.length;
    const lanRays = (e: string, l: number): [number, number, number, number][] => {
      if (e === "b") return [[rows - 1, l, -1, 0], [rows - 1, l - 1, -1, -1], [rows - 1, l + 1, -1, 1]];
      if (e === "t") return [[0, l, 1, 0], [0, l - 1, 1, -1], [0, l + 1, 1, 1]];
      if (e === "l") return [[l, 0, 0, 1], [l - 1, 0, -1, 1], [l + 1, 0, 1, 1]];
      return [[l, cols - 1, 0, -1], [l - 1, cols - 1, -1, -1], [l + 1, cols - 1, 1, -1]];
    };
    const nearestTarget = (st: Cell, e: string, l: number, color: number): { idx: number; steps: number } | null => {
      let best: { idx: number; steps: number } | null = null;
      for (const [r0, c0, dr, dc] of lanRays(e, l)) {
        const h = rayHit(st.o, r0, c0, dr, dc);
        // "?" ẩn: tia dừng ở đó nhưng không target được (findLosTargets lọc hiddenSet)
        if (h && !st.h.has(h.idx) && st.o[h.idx] === color && (!best || h.steps < best.steps)) best = h;
      }
      return best;
    };
    const reachColors = (st: Cell): Set<number> => {
      const S = new Set<number>();
      for (const { e, l } of seq) {
        for (const [r0, c0, dr, dc] of lanRays(e, l)) {
          const h = rayHit(st.o, r0, c0, dr, dc);
          if (h && !st.h.has(h.idx)) S.add(st.o[h.idx]);
        }
      }
      return S;
    };
    const entryLane = (slotI: number) => Math.min(cols - 1, Math.floor(((slotI + 0.5) / 5) * cols));
    // một CHUYẾN từ entry lane — trả số đã ăn (mutate st)
    const trip = (st: Cell, car: { color: number; cap: number }, entryIdx: number, pessim = false): number => {
      // BI QUAN vét-sạch CÓ ĐIỀU KIỆN (chỉ khi ô chờ căng — caller quyết): xe định vét một màu
      // ĐÚNG BẰNG cap bị coi hụt 1 con → chiếm ô. KHÔNG áp mù: cuối ván ai cũng phải vét con
      // cuối — áp mù làm mọi ván bất khả thi + vòng tap-mãi-không-tiến (bug treo 2026-07-30).
      let pessimCap = Infinity;
      if (pessim) {
        let total = 0;
        for (const v of st.o) if (v === car.color) total++;
        if (st.l) for (const v of st.l) if (v === car.color) total++;
        if (total === car.cap && car.cap >= 2) pessimCap = car.cap - 1;
      }
      let ate = 0, pos = entryIdx % NL, steps = 0, laps = 0;
      while (car.cap > 0 && ate < pessimCap && laps < 60) {
        const { e, l } = seq[pos];
        let per = 0;
        while (car.cap > 0 && per < 14) {
          const h = nearestTarget(st, e, l, car.color);
          if (!h) break;
          clearCell(st, h.idx);
          car.cap--; ate++; per++;
        }
        pos = (pos + 1) % NL; steps++;
        if (steps >= NL) {
          laps++;
          if (car.cap <= 0) break;
          if (!reachColors(st).has(car.color)) break;
          steps = 0;
        }
      }
      return ate;
    };
    // MỘT CHUYẾN CHUNG cho NHÓM xe đôi/ba (fix 2026-07-31, ván L10 thật): khối cứng — mỗi lane
    // mọi thành viên ăn XEN KẼ màu MÌNH (≤14/lane mỗi xe); cuối vòng đi tiếp khi BẤT KỲ ai còn
    // cap>0 && màu nó reachable (canKeepCircling liveGroup.some); DỪNG CÙNG NHAU. Model cũ (từng
    // xe một hành trình riêng) chia sai số ăn → guide khuyên phóng cặp tưởng sạch mà 1 xe kẹt ô.
    const tripGroup = (st: Cell, cars: { color: number; cap: number }[], entryIdx: number, pessim = false): number => {
      const meta = new Map<{ color: number; cap: number }, { ate: number; pessimCap: number }>();
      for (const m of cars) {
        let pc = Infinity;
        if (pessim) {
          let total = 0;
          for (const v of st.o) if (v === m.color) total++;
          if (st.l) for (const v of st.l) if (v === m.color) total++;
          if (total === m.cap && m.cap >= 2) pc = m.cap - 1;
        }
        meta.set(m, { ate: 0, pessimCap: pc });
      }
      const canEat = (m: { color: number; cap: number }) => m.cap > 0 && meta.get(m)!.ate < meta.get(m)!.pessimCap;
      let pos = entryIdx % NL, steps = 0, laps = 0;
      while (cars.some(canEat) && laps < 60) {
        const { e, l } = seq[pos];
        const per = new Map<{ color: number; cap: number }, number>(cars.map((m) => [m, 0]));
        let progress = true;
        while (progress) {
          progress = false;
          for (const m of cars) {
            if (!canEat(m) || per.get(m)! >= 14) continue;
            const h = nearestTarget(st, e, l, m.color);
            if (!h) continue;
            clearCell(st, h.idx);
            m.cap--; meta.get(m)!.ate++; per.set(m, per.get(m)! + 1);
            progress = true;
          }
        }
        pos = (pos + 1) % NL; steps++;
        if (steps >= NL) {
          laps++;
          if (!cars.some(canEat)) break;
          const S = reachColors(st);
          if (!cars.some((m) => canEat(m) && S.has(m.color))) break;
          steps = 0;
        }
      }
      let total = 0;
      for (const m of cars) total += meta.get(m)!.ate;
      return total;
    };
    const live: Cell = { o: occ, l: lay, h: new Set<number>(s.hid ?? []) };
    const headGroup = (j: number): { color: number; cap: number; pid: number | null }[] | null => {
      const f = queue[j][0];
      if (!f) return null;
      if (f.pid == null) return [f];
      const members: { color: number; cap: number; pid: number | null }[] = [];
      for (let jj = 0; jj < queue.length; jj++) {
        for (let r = 0; r < queue[jj].length; r++) {
          const c = queue[jj][r];
          if (c.pid === f.pid) {
            if (queue[jj].slice(0, r).some((m) => m.pid !== f.pid)) return null;
            members.push(c);
          }
        }
      }
      return members.length >= 2 ? members : null;
    };
    const doLaunch = (j: number): boolean => {
      const grp = headGroup(j);
      if (!grp || slots.filter((p) => p === null).length < grp.length) return false;
      for (const m of grp) { for (const col of queue) { const k = col.indexOf(m); if (k >= 0) { col.splice(k, 1); break; } } }
      const pess = slots.filter((p) => p === null).length - grp.length <= 1; // sắp cạn ô → bi quan
      if (grp.length > 1) {
        // NHÓM: chiếm slot từng thành viên, đi MỘT chuyến chung từ lane 0 (startIndex)
        const taken: number[] = [];
        for (const m of grp) { const sl = slots.indexOf(null); slots[sl] = m; taken.push(sl); }
        remaining -= tripGroup(live, grp, 0, pess);
        for (const sl of taken) if (slots[sl] && slots[sl]!.cap === 0) slots[sl] = null;
      } else {
        const m = grp[0];
        const sl = slots.indexOf(null);
        slots[sl] = m;
        remaining -= trip(live, m, entryLane(sl), pess);
        if (m.cap === 0) slots[sl] = null;
      }
      return true;
    };
    const doTap = (i: number): boolean => {
      const p = slots[i];
      if (!p) return false;
      const pess = slots.filter((q) => q === null).length <= 1;
      // bấm 1 thành viên NHÓM đang đỗ → CẢ NHÓM phóng lại cùng nhau (relaunchFromSlot groupOf)
      if (p.pid != null) {
        const members: { color: number; cap: number; pid: number | null }[] = [];
        const at: number[] = [];
        slots.forEach((m, k) => { if (m && m.pid === p.pid) { members.push(m); at.push(k); } });
        if (members.length > 1) {
          remaining -= tripGroup(live, members, 0, pess);
          for (const k of at) if (slots[k] && slots[k]!.cap === 0) slots[k] = null;
          return true;
        }
      }
      remaining -= trip(live, p, entryLane(i), pess);
      if (p.cap === 0) slots[i] = null;
      return true;
    };
    const plan: string[] = [];
    if (forceFirst) {
      if (forceFirst.startsWith("bay")) {
        const i = parseInt(forceFirst.slice(3), 10);
        if (!slots[i]) return { win: false, plan, left: remaining };
        plan.push("bay" + i); doTap(i);
      } else {
        const j = parseInt(forceFirst.slice(1), 10);
        if (!doLaunch(j)) return { win: false, plan, left: remaining };
        plan.push("q" + j);
      }
    }
    let guard = 0;
    while (remaining > 0 && guard++ < 500) {
      let any = true;
      while (any && remaining > 0) {
        any = false;
        const S = reachColors(live);
        for (let i = 0; i < slots.length; i++) {
          const p = slots[i];
          if (p && p.cap > 0 && S.has(p.color)) {
            const before = remaining;
            plan.push("bay" + i); doTap(i);
            if (remaining < before) any = true; else plan.pop(); // ăn 0 (pessim chặn) → đừng lặp vô hạn
            break;
          }
        }
      }
      if (remaining === 0) break;
      const freeB = slots.filter((p) => p === null).length;
      const cands: { j: number; grp: { color: number; cap: number; pid: number | null }[] }[] = [];
      const seenPid = new Set<number>();
      for (let j = 0; j < queue.length; j++) {
        const grp = headGroup(j);
        if (!grp) continue;
        const pid = grp[0].pid;
        if (pid != null) { if (seenPid.has(pid)) continue; seenPid.add(pid); }
        if (freeB < grp.length) continue;
        cands.push({ j, grp });
      }
      if (!cands.length) break;
      // ước ăn/thừa trên CLONE (đúng trip-sim; clone cả hid — không làm lộ "?" dòng chính)
      const meta = cands.map((c) => {
        const st2: Cell = { o: occ.slice(), l: lay ? lay.slice() : null, h: new Set(live.h) };
        let eaten = 0, leftover = 0;
        if (c.grp.length > 1) {
          const g2 = c.grp.map((m) => ({ color: m.color, cap: m.cap }));
          eaten = tripGroup(st2, g2, 0);
          leftover = g2.reduce((a, m) => a + m.cap, 0);
        } else {
          const m2 = { color: c.grp[0].color, cap: c.grp[0].cap };
          const sl = slots.indexOf(null);
          if (sl >= 0) eaten = trip(st2, m2, entryLane(sl));
          leftover = m2.cap;
        }
        return { ...c, eaten, leftover };
      });
      const clean = meta.filter((m) => m.leftover === 0 && m.eaten > 0);
      const grpP = meta.filter((m) => m.grp.length > 1 && m.eaten > 0);
      const blk = freeB >= 2 ? meta.filter((m) => m.eaten > 0) : [];
      const dg = freeB >= 2 ? meta.filter((m) => m.eaten === 0) : [];
      const last = freeB === 1 ? meta : [];
      const tiers = [clean, grpP, blk, dg, last].filter((t) => t.length);
      if (!tiers.length) break;
      let ti = 0;
      const jumpP = natural ? 0.03 : 0.15;
      while (ti < tiers.length - 1 && rng() < jumpP) ti++;
      const tier = tiers[ti];
      const pick = natural
        ? tier.reduce((a, b) => (b.eaten > a.eaten ? b : a))
        : tier[Math.floor(rng() * tier.length)];
      plan.push("q" + pick.j);
      doLaunch(pick.j);
    }
    return { win: remaining === 0, plan, left: remaining };
  }

  private computeGuideTarget(): { key: string; x: number; y: number } | null {
    if (!this.slamMode) return null;
    if (this.active.length > 0 || this.pending.length > 0) return null; // chỉ mách khi board yên
    // advice hiện tại còn hợp lệ → giữ nguyên (không tính lại, không nhấp nháy)
    if (this.guidePlan && this.guidePlan.length) {
      // BÁM ĐƯỜNG ĐÃ LƯU (user 2026-07-30): bước đầu tạm kẹt (lệch nhịp vài con ở màu hiếm) thì
      // KHÔNG vứt kế hoạch — thử hoán 1 trong 3 bước kế đang khả dụng lên làm trước; chỉ khi cả
      // mấy bước đầu đều kẹt mới chịu lập kế hoạch mới.
      for (let k = 0; k < Math.min(3, this.guidePlan.length); k++) {
        const t = this.guideStepTarget(this.guidePlan[k]);
        if (t) {
          if (k > 0) { const [step] = this.guidePlan.splice(k, 1); this.guidePlan.unshift(step); }
          return t;
        }
      }
      this.guidePlan = null;
    }
    const base = this.captureSimState();
    this.guidePlanNonce++;
    // ứng viên: mọi xe Ô đang ăn được + mọi cột phóng được
    const cands: string[] = [];
    for (let i = 0; i < this.slots.length; i++) { const v = this.slots[i]; if (v && this.bayCarLive(v)) cands.push("bay" + i); }
    const seen = new Set<ChestView>();
    for (let j = 0; j < this.invColumns.length; j++) {
      const head = this.invColumns[j][0];
      if (!head || !head.container.scene || seen.has(head)) continue;
      const group = this.groupOf(head);
      group.forEach((m) => seen.add(m));
      let ok = true;
      for (const m of group) {
        const p = this.findInInventory(m);
        if (!p || !p.col.slice(0, p.r).every((c) => group.includes(c))) { ok = false; break; }
      }
      const freeSlots = this.slots.reduce((n, sl) => n + (sl ? 0 : 1), 0);
      if (!ok || freeSlots < group.length || this.active.length + this.pending.length + group.length > MAX_ON_TRACK) continue;
      cands.push("q" + j);
    }
    if (!cands.length) return null;
    // 1-ply Monte-Carlo: mỗi ứng viên chạy M ván bot BẮT ĐẦU bằng đúng nước đó → winrate;
    // chọn nước winrate cao nhất — "tối ưu theo xác suất thắng", tránh nước-bẫy kiểu phóng twin
    // nhỏ sớm rồi khoá 2 ô suốt ván (bài học ván L148 user thua dù theo guide 100%).
    // QUÉT THÍCH ỨNG: vòng nông M=9/ứng viên; level gắt (không thấy đường thắng) → quét sâu
    // thêm 21 seed/ứng viên trước khi chịu F — bám được cả level chỉ ~7% đường thắng như L148.
    const runPass = (from: number, to: number, acc: Map<string, { wins: number; left: number; winPlan: string[] | null; natPlan?: string[] | null }>) => {
      for (const key of cands) {
        const a = acc.get(key) || { wins: 0, left: 0, winPlan: null, natPlan: null };
        for (let t = from; t < to; t++) {
          const nat = t < 3; // 3 seed đầu: lối NGƯỜI — ưu tiên ván thắng tự nhiên (user: nước đi phải giống người)
          const r = this.simRollout(base, (this.levelNum * 7919 + this.guidePlanNonce * 104729 + t * 137 + key.length * 31 + key.charCodeAt(key.length - 1) * 7 + 11) >>> 0, key, nat);
          if (r.win) {
            a.wins++;
            const better = nat && !a.natPlan ? true : !a.winPlan || r.plan.length < a.winPlan.length;
            if (nat && (!a.natPlan || r.plan.length < a.natPlan.length)) a.natPlan = r.plan;
            if (better && !a.natPlan) a.winPlan = r.plan;
            if (!a.winPlan || r.plan.length < a.winPlan.length) a.winPlan = r.plan;
          }
          a.left += r.left;
        }
        acc.set(key, a);
      }
    };
    const acc = new Map<string, { wins: number; left: number; winPlan: string[] | null; natPlan?: string[] | null }>();
    runPass(0, 9, acc);
    if (![...acc.values()].some((a) => a.wins > 0)) runPass(9, 30, acc); // level gắt → quét sâu
    let best: { key: string; wins: number; left: number; winPlan: string[] | null } | null = null;
    for (const key of cands) {
      const a = acc.get(key)!;
      // màu hiếm (<12 viên cả 2 lớp) là vùng sim kém tin — nước phóng NHÓM chứa màu hiếm bị trừ
      // 2 điểm wins để chỉ được chọn khi thật sự vượt trội (bài học twin 3&2 L148).
      let adj = a.wins;
      if (key.startsWith("q")) {
        const j2 = parseInt(key.slice(1), 10);
        const head2 = this.invColumns[j2] && this.invColumns[j2][0];
        if (head2 && this.groupOf(head2).length > 1) {
          const cnt = new Map<number, number>();
          for (const v of base.occ) if (v >= 0 && v < 90) cnt.set(v, (cnt.get(v) || 0) + 1);
          if (base.lay) for (const v of base.lay) if (v >= 0) cnt.set(v, (cnt.get(v) || 0) + 1);
          if (this.groupOf(head2).some((m) => (cnt.get(m.chest.color) || 0) < 12)) adj = Math.max(0, adj - 2);
        }
      }
      const plan = a.natPlan || a.winPlan; // ưu tiên ván thắng LỐI NGƯỜI
      if (!best || adj > best.wins || (adj === best.wins && a.left < best.left)) best = { key, wins: adj, left: a.left, winPlan: plan };
    }
    if (!best) return null;
    // LƯU trọn chuỗi thắng (user 2026-07-30: "hệ thống đã lưu thứ tự đi xe thế nào thì thắng k?")
    // — phát lại từng bước, mỗi bước vẫn validate với trạng thái thật; lệch là re-plan ngay.
    this.guidePlan = best.winPlan ? best.winPlan.slice() : [best.key];
    this.guidePlanWinning = best.wins > 0;
    this.postLog({ ev: "plan", wins: String(best.wins), steps: this.guidePlan.length, plan: this.guidePlan.slice(0, 40).join(",") });
    const t0 = this.guideStepTarget(best.key);
    if (!t0) { this.guidePlan = null; return null; }
    return t0;
  }
  private guideStepTarget(step: string): { key: string; x: number; y: number } | null {
    const tag = this.guidePlanWinning ? "W" : "F";
    if (step.startsWith("bay")) {
      const i = parseInt(step.slice(3), 10);
      const v = this.slots[i];
      if (!v || !this.bayCarLive(v)) return null;
      return { key: tag + "bay" + i, x: v.container.x, y: v.container.y };
    }
    const j = parseInt(step.slice(1), 10);
    const head = this.invColumns[j] && this.invColumns[j][0];
    if (!head || !head.container.scene) return null;
    const group = this.groupOf(head);
    for (const m of group) {
      const p = this.findInInventory(m);
      if (!p || !p.col.slice(0, p.r).every((c) => group.includes(c))) return null;
    }
    const freeSlots = this.slots.reduce((n, s) => n + (s ? 0 : 1), 0);
    if (freeSlots < group.length || this.active.length + this.pending.length + group.length > MAX_ON_TRACK) return null;
    return { key: tag + "q" + j, x: head.container.x, y: head.container.y };
  }

  // Called from the tap handlers: advance the plan when the player follows it, drop it otherwise.
  private onGuideAction(action: string) {
    if (!this.guidePlan || !this.guidePlan.length) return;
    if (this.guidePlan[0] === action) this.guidePlan.shift(); // đi đúng kế hoạch → bước kế
    else this.guidePlan = null; // đi chệch → lập kế hoạch mới từ trạng thái thật
  }
  private clearGuidePointer() {
    if (this.guideHand) { this.tweens.killTweensOf(this.guideHand); this.guideHand.destroy(); this.guideHand = undefined; }
    if (this.guideRing) { this.tweens.killTweensOf(this.guideRing); this.guideRing.destroy(); this.guideRing = undefined; }
    this.guideKey = "";
  }

  private updateGuide() {
    if (!this.guideMode || !this.slamMode || this.won || this.lost || this.tutStep > 0 || this.handMode || this.magnetMode) {
      if (this.guideKey) this.clearGuidePointer();
      return;
    }
    if (this.time.now - this.guideAt < 600) return; // throttle (rollouts cost ~100-300ms worst-case)
    this.guideAt = this.time.now;
    const t = this.computeGuideTarget();
    if (!t) { if (this.guideKey) this.clearGuidePointer(); return; }
    if (t.key === this.guideKey && this.guideHand) {
      // same suggestion — just track the target's position (cars slide as the queue shifts)
      this.guideHand.setPosition(t.x, this.guideHand.y);
      if (this.guideRing) this.guideRing.setPosition(t.x, t.y);
      return;
    }
    this.clearGuidePointer();
    this.guideKey = t.key;
    this.postLog({ ev: "guide", key: t.key }); // telemetry: which move was advised (W=winning line, F=fallback)
    const D = 130; // above cars/ropes, below modals
    this.guideRing = this.add.circle(t.x, t.y, this.chestSize * 0.62).setStrokeStyle(4, 0xffe14a, 1).setDepth(D);
    this.tweens.add({ targets: this.guideRing, scale: 1.18, alpha: 0.45, duration: 620, yoyo: true, repeat: -1 });
    this.guideHand = this.add
      .text(t.x, t.y - this.chestSize * 0.95, "👇", { fontFamily: "Arial, sans-serif", fontSize: "30px" })
      .setOrigin(0.5, 1)
      .setDepth(D + 1);
    this.tweens.add({ targets: this.guideHand, y: t.y - this.chestSize * 0.7, duration: 430, yoyo: true, repeat: -1, ease: "sine.inout" });
  }

  // A queue car (or its whole linked group) that could REALLY launch right now: every member
  // sits at the front of its column (only fellow members ahead) AND the group fits in the free
  // bays AND the ray has room. Mirrors the tap handler's own checks — used by deadlock detection.
  private queueHasLaunchableMove(freeSlots: number): boolean {
    const seen = new Set<ChestView>();
    for (const col of this.invColumns) {
      const head = col[0];
      if (!head || !head.container.scene || seen.has(head)) continue;
      const group = this.groupOf(head);
      group.forEach((m) => seen.add(m));
      let ok = true;
      for (const m of group) {
        const p = this.findInInventory(m);
        if (!p || !p.col.slice(0, p.r).every((c) => group.includes(c))) { ok = false; break; }
      }
      if (!ok) continue;
      if (freeSlots >= group.length && this.active.length + this.pending.length + group.length <= MAX_ON_TRACK) return true;
    }
    return false;
  }

  // TRAY-mode lose. Batch mode: the bays are full of blocked cars, nothing is out on the
  // ray, there's nothing new to stage (no free bay / empty queue) and pressing GO would
  // collect nothing (no bay car's colour is reachable) → deadlock. Auto mode: original
  // check (no bay car reachable/armed → none will ever auto-launch).
  private checkTrayStuck() {
    if (this.won || this.lost || this.tutPaused) return;
    if (this.active.length > 0 || this.pending.length > 0) return; // cars still in motion
    // HAMSTER: còn hamster đang đi tới mẩu (nhặt xong có thể mở thêm mẩu mới) → chưa xét thua.
    for (const v of this.fetching) if (v.inFlight > 0) return;
    if (this.crumb && this.crumbInFlight > 0) return; // cả hamster của khối ĐÃ rời ô
    if (this.slamMode) {
      // DEADLOCK: nothing is out on the ray, and no bay car can collect any slime. A queue move
      // must ACTUALLY be launchable — "free bay + queue not empty" isn't enough: with 1 free bay
      // and only twin/triple groups left (need 2-3 bays), the player is stuck but the old check
      // kept the game hanging forever (user 2026-07-30) → now that counts as a loss too.
      // bayCarLive (not carCanCollect): a car whose full lap just proved it can't eat on this
      // exact board doesn't hold the lose back, even if the ray model still calls it reachable
      // (user 2026-08-01: bays full, taps ate nothing, yet the game never ended).
      const freeSlots = this.slots.reduce((n, s) => n + (s ? 0 : 1), 0);
      if (this.slots.some((v) => !!v && this.bayCarLive(v))) {
        // Bays FULL + idle, and ONLY a model-reachable colour is holding the lose back →
        // breadcrumb the exact cells the model believes in (throttled), so a "stuck but
        // not losing" report can be diagnosed from playlog.jsonl.
        if (freeSlots === 0 && this.time.now - this.lastStuckProbe > 5000) {
          this.lastStuckProbe = this.time.now;
          const smp = new Map<number, number>();
          this.computeReachableColors(smp);
          const W = this.level.cols;
          this.postLog({
            ev: "stuckProbe",
            bays: this.slots.map((s) => (s ? s.chest.color : -1)),
            counts: this.slots.map((s) => (s ? s.chest.count : 0)),
            futile: this.slots.map((s) => (s ? s.futileAtSeq === this.boardSeq : false)),
            reach: [...smp].map(([c, i]) => `${c}@r${Math.floor(i / W)}c${i % W}`),
          });
        }
        return; // a tappable move exists (or is at least still unproven)
      }
      if (freeSlots > 0 && this.queueHasLaunchableMove(freeSlots)) return; // a queue car/group fits
      if (this.slots.every((s) => s === null) && this.queueEmpty()) return; // no cars at all (pre-win frame)
      this.lose();
      return;
    }
    if (this.trayMode && TRAY_BATCH) {
      if (this.batchRunning) return; // squad still working
      // The player can still change the board by staging a fresh queue car (needs both a
      // free bay AND a car left in the queue). If so, not stuck.
      const freeBay = this.slots.some((s) => s === null);
      if (freeBay && !this.queueEmpty()) return;
      if (this.slots.every((s) => s === null)) return; // no cars at all (pre-win frame)
      // Otherwise GO is the only lever: if any bay car's colour is reachable, GO progresses.
      for (const v of this.slots) { if (v && this.carCanCollect(v)) return; }
      this.lose();
      return;
    }
    if (this.slots.some((s) => s === null)) return; // a free bay → the player can still act
    for (const v of this.slots) {
      if (!v) continue;
      if (v.armAt !== undefined) return; // one is about to hop out
      if (this.carCanCollect(v)) return; // one can still collect → it will auto-launch
    }
    this.lose();
  }

  // Start the pre-launch "tell": each parked group member springs up-and-down (a real
  // hop, not a subtle nudge) + pumps bigger, with a bouncing green ⬆ arrow above it and
  // a pulsing ring around the bay — so it's unmistakable the car is about to jump out.
  private armBay(view: ChestView) {
    for (const m of this.liveGroup(view)) {
      if (m.armAt !== undefined || !this.slots.includes(m)) continue;
      m.armAt = this.time.now;
      m.carImg.setData("baseScale", m.carImg.scale); // remember rest scale to snap back to
      const tweens: Phaser.Tweens.Tween[] = [];
      const fx: Phaser.GameObjects.GameObject[] = [];
      // 1) the car itself springs up (bigger, snappier hop than before) and pumps.
      tweens.push(
        this.tweens.add({ targets: m.carImg, y: -14, duration: 230, ease: "Quad.out", yoyo: true, repeat: -1, hold: 40 }),
      );
      tweens.push(
        this.tweens.add({ targets: m.carImg, scale: m.carImg.scale * 1.18, duration: 230, ease: "Sine.inOut", yoyo: true, repeat: -1 }),
      );
      const bx = m.container.x;
      const by = m.container.y;
      // 2) a bright up-arrow hopping above the car — the clearest "I'm coming up!" cue.
      const arrow = this.add
        .text(bx, by - this.slotSize * 0.6, "⬆", {
          fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "28px",
          color: "#3ad24a", stroke: "#0a3d12", strokeThickness: 5,
        })
        .setOrigin(0.5)
        .setDepth(60);
      fx.push(arrow);
      tweens.push(
        this.tweens.add({ targets: arrow, y: arrow.y - 12, scale: { from: 0.85, to: 1.15 }, duration: 320, ease: "Sine.inOut", yoyo: true, repeat: -1 }),
      );
      // 3) a pulsing yellow ring around the bay to pull the eye toward it.
      const ring = this.add.circle(bx, by, this.slotSize * 0.52).setStrokeStyle(3, 0xffe14a, 1).setDepth(59);
      fx.push(ring);
      tweens.push(
        this.tweens.add({ targets: ring, scale: 1.4, alpha: 0.15, duration: 620, ease: "Sine.out", yoyo: true, repeat: -1 }),
      );
      m.armTweens = tweens;
      m.armFx = fx;
    }
  }

  // Stop the telegraph, destroy its extra fx, and snap the car back to its resting pose.
  private disarmBay(view: ChestView) {
    for (const m of this.liveGroup(view)) {
      if (m.armAt === undefined) continue;
      m.armAt = undefined;
      m.armTweens?.forEach((t) => t.stop());
      m.armFx?.forEach((o) => o.destroy());
      m.armTweens = undefined;
      m.armFx = undefined;
      m.carImg.y = 0;
      const base = m.carImg.getData("baseScale");
      if (typeof base === "number") m.carImg.setScale(base);
    }
  }

  private disarmAllBays() {
    for (const v of this.slots) if (v && v.armAt !== undefined) this.disarmBay(v);
  }

  // Point the car sprite along the road, but SMOOTHLY. Two things make corners
  // read as fluid turns instead of stepped jumps:
  //  1. look-ahead — the heading aims at a point ~1.7 nodes down the track, so the
  //     car begins turning into a bend slightly before reaching it (like steering).
  //  2. exponential smoothing — the rotation eases toward that target each frame
  //     (frame-rate independent), rounding off the discrete per-segment angle steps.
  private steerCar(a: ActiveChest, dt: number) {
    const N = this.track.length;
    if (N < 2) return;
    const LOOK = 1.7; // nodes to look ahead
    const ahead = this.openTrack ? Math.min(a.pos + LOOK, N - 1) : a.pos + LOOK;
    const x0 = this.lerpX(a.pos);
    const y0 = this.lerpY(a.pos);
    const x1 = this.lerpX(ahead);
    const y1 = this.lerpY(ahead);
    const dx = x1 - x0;
    const dy = y1 - y0;
    // Degenerate span (e.g. clamped at the very end of an open track) → hold heading.
    if (dx * dx + dy * dy > 0.0004) {
      const target = Math.atan2(dy, dx);
      if (a.heading === undefined) {
        a.heading = target; // first frame: snap so the car enters facing the road
      } else {
        const s = 1 - Math.exp(-14 * dt); // higher = snappier, lower = floatier
        const diff = Phaser.Math.Angle.Wrap(target - a.heading);
        a.heading = Phaser.Math.Angle.Wrap(a.heading + diff * s);
      }
    }
    if (a.heading !== undefined) a.view.carImg.setRotation(a.heading + CAR_ART_FACING);
  }

  // The car shoots THREE rays into the grid from its belt edge: straight ahead
  // plus the two 45° diagonals. Each ray stops at the first (outermost) tile it
  // hits — a different-colour tile blocks that ray. Among the rays whose first
  // hit matches the car's colour, it grabs the NEAREST one. So a slime sitting
  // diagonally (not only straight ahead) is collectable too, while the clean
  // outside-in peeling still holds.
  // What a given car is allowed to collect from a board cell code:
  //   colour car → a slime of its own colour · hammer car → soft rock · wood car → wood.
  private chestWants(chest: Chest, code: number): boolean {
    if (chest.kind === "hammer") return isObstacle(code) && obstacleKind(code) === "soft";
    if (chest.kind === "wood") return isObstacle(code) && obstacleKind(code) === "wood";
    return code >= 0 && code < HARD_ROCK && code === chest.color; // a matching slime
  }

  private findLosTargets(a: ActiveChest): number[] {
    const chest = a.view.chest;
    const cx = a.view.container.x;
    const cy = a.view.container.y;
    const cols = this.level.cols;
    const rows = this.level.rows;
    const gx = this.gridX;
    const gy = this.gridY;
    const cell = this.cell;
    const gW = cols * cell;
    const gH = rows * cell;

    // which belt edge is the car on right now?
    const dB = Math.abs(cy - this.beltBottom);
    const dT = Math.abs(cy - this.beltTop);
    const dL = Math.abs(cx - this.beltLeft);
    const dR = Math.abs(cx - this.beltRight);
    const m = Math.min(dB, dT, dL, dR);

    // Three INDEPENDENT lines of sight from the car into the grid: straight ahead
    // plus the two 45° diagonals. Each diagonal starts one cell to the SIDE of the
    // straight line, so a slime blocking the straight-ahead cell does NOT block the
    // diagonals — a clear diagonal is always collectable on its own.
    const rays: Array<{ r: number; c: number; dr: number; dc: number }> = [];

    if (m === dB || m === dT) {
      // horizontal edge → column + diagonals; must be over the grid
      if (cx < gx || cx > gx + gW) return [];
      const sc = Math.min(cols - 1, Math.max(0, Math.floor((cx - gx) / cell)));
      const dr = m === dB ? -1 : 1; // bottom shoots up, top shoots down
      const sr = m === dB ? rows - 1 : 0;
      rays.push({ r: sr, c: sc, dr, dc: 0 }); // straight
      rays.push({ r: sr, c: sc - 1, dr, dc: -1 }); // diagonal (side start)
      rays.push({ r: sr, c: sc + 1, dr, dc: 1 }); // diagonal (side start)
    } else {
      // vertical edge → row + diagonals
      if (cy < gy || cy > gy + gH) return [];
      const sr = Math.min(rows - 1, Math.max(0, Math.floor((cy - gy) / cell)));
      const dc = m === dL ? 1 : -1; // left shoots right, right shoots left
      const sc = m === dL ? 0 : cols - 1;
      rays.push({ r: sr, c: sc, dr: 0, dc }); // straight
      rays.push({ r: sr - 1, c: sc, dr: -1, dc }); // diagonal (side start)
      rays.push({ r: sr + 1, c: sc, dr: 1, dc }); // diagonal (side start)
    }

    // Every matching slime hit by a ray, nearest first, de-duplicated. Callers take
    // just [0] normally, or all of them when the endgame pickup boost is on.
    const hits: Array<{ idx: number; steps: number }> = [];
    const seen = new Set<number>();
    for (const ray of rays) {
      const hit = this.rayHit(ray.r, ray.c, ray.dr, ray.dc);
      // A still-hidden "?" slime can never be targeted (its colour is unknown).
      // Ô dưới HỘP SOCOLA còn đóng: tia dừng ở đó (hộp chặn như thùng gỗ) nhưng không bao giờ
      // là mục tiêu — dù màu thật bên dưới có trùng màu xe.
      if (hit && !this.hiddenSet.has(hit.idx) && !this.boxAt.has(hit.idx)
          && this.chestWants(chest, this.level.board[hit.idx]) && !seen.has(hit.idx)) {
        seen.add(hit.idx);
        hits.push(hit);
      }
    }
    hits.sort((p, q) => p.steps - q.steps);
    return hits.map((h) => h.idx);
  }

  // Walk a ray across the grid from (startR,startC) stepping by (dr,dc); return
  // the first occupied cell (its board index + how many steps out it is), or null.
  private rayHit(
    startR: number,
    startC: number,
    dr: number,
    dc: number,
  ): { idx: number; steps: number } | null {
    const cols = this.level.cols;
    const rows = this.level.rows;
    const occ = (r: number, c: number) =>
      r >= 0 && r < rows && c >= 0 && c < cols && !!this.keys[r * cols + c];
    const diagonal = dr !== 0 && dc !== 0;
    let r = startR;
    let c = startC;
    let steps = 0;
    while (r >= 0 && r < rows && c >= 0 && c < cols) {
      const idx = r * cols + c;
      if (this.keys[idx]) return { idx, steps };
      // A diagonal step slips between two cells: (r,c+dc) and (r+dr,c). If BOTH
      // are occupied the diagonal is pinched shut — treat it as blocked so the
      // car can't reach a slime "through" a corner of other slimes.
      if (diagonal && occ(r, c + dc) && occ(r + dr, c)) return null;
      r += dr;
      c += dc;
      steps++;
    }
    return null;
  }

  private lerpX(pos: number) {
    const N = this.track.length;
    const i = Math.floor(pos) % N;
    const j = (i + 1) % N;
    return Phaser.Math.Linear(this.track[i].x, this.track[j].x, pos - Math.floor(pos));
  }

  private lerpY(pos: number) {
    const N = this.track.length;
    const i = Math.floor(pos) % N;
    const j = (i + 1) % N;
    return Phaser.Math.Linear(this.track[i].y, this.track[j].y, pos - Math.floor(pos));
  }

  // ---- Collect: the critter sprouts legs and runs to board its car --------

  private fire(a: ActiveChest, cellIdx: number, delay = 0) {
    this.fireTo(a.view, cellIdx, delay);
  }

  // A hammer car strikes a soft rock: crack on the first hit, shatter on the second.
  // No runner boards — it's an in-place hit that consumes one of the car's swings.
  private hitSoftRock(a: ActiveChest, idx: number) {
    const key = this.keys[idx];
    if (!key) return;
    const view = a.view;
    view.chest.count = Math.max(0, view.chest.count - 1); // one swing spent
    view.countText.setText(String(view.chest.count));

    this.aimBeam(view.container.x, view.container.y, key.x, key.y, 0xcaa06a);

    const hp = ((key.getData("hp") as number) ?? 2) - 1;
    if (hp <= 0) {
      const cells = (key.getData("cells") as number[]) ?? [idx];
      for (const ci of cells) this.keys[ci] = null; // a 2×2 soft rock clears all four
      this.keysRemaining -= 1;
      this.boardSeq++;
      this.revealHiddenAround(cells);
      this.explode(key.x, key.y, this.cell * 1.3, 12, 0xcaa06a, 6); // big rock burst
      key.destroy();
    } else {
      key.setData("hp", hp);
      const num = key.getData("hpText") as Phaser.GameObjects.Text | undefined;
      if (num) num.setText(String(hp)); // remaining hits
      const body = key.getData("body") as Phaser.GameObjects.Image;
      body.setTexture("rock-soft-cracked");
      body.setDisplaySize(key.width * 1.08, key.width * 1.08); // keep footprint after swap
      this.tweens.add({ targets: key, angle: 8, duration: 55, yoyo: true }); // shake
    }
    Audio.board();
    if (view.chest.count <= 0) this.finishCar(view); // out of swings → drive off
    if (this.keysRemaining <= 0 && this.runners.length === 0) this.win();
  }

  // A wood car grabs a wood block: it pops in place with a small burst (no runner).
  private collectWood(a: ActiveChest, idx: number) {
    const key = this.keys[idx];
    if (!key) return;
    const view = a.view;
    view.chest.count = Math.max(0, view.chest.count - 1);
    view.countText.setText(String(view.chest.count));
    this.aimBeam(view.container.x, view.container.y, key.x, key.y, 0x9a6b3f);
    const cells = (key.getData("cells") as number[]) ?? [idx];
    for (const ci of cells) this.keys[ci] = null;
    this.keysRemaining -= 1;
    this.boardSeq++;
    this.revealHiddenAround(cells);
    this.explode(key.x, key.y, this.cell * 0.95, 8, 0xb5834a, 5); // small wood burst
    key.destroy();
    Audio.board();
    if (view.chest.count <= 0) this.finishCar(view);
    if (this.keysRemaining <= 0 && this.runners.length === 0) this.win();
  }

  // A burst of chips + a flash ring where an obstacle is destroyed/collected.
  private explode(x: number, y: number, radius: number, count: number, color: number, chip: number) {
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (i % 2) * 0.5;
      const p = this.add.rectangle(x, y, chip, chip, color).setDepth(DEPTH_RUNNER + 1);
      this.tweens.add({
        targets: p,
        x: x + Math.cos(ang) * radius,
        y: y + Math.sin(ang) * radius,
        angle: 180,
        alpha: 0,
        scale: 0.3,
        duration: 340,
        ease: "Quad.out",
        onComplete: () => p.destroy(),
      });
    }
    const ring = this.add.circle(x, y, radius * 0.5, color, 0.4).setDepth(DEPTH_RUNNER);
    this.tweens.add({
      targets: ring,
      scale: 1.8,
      alpha: 0,
      duration: 260,
      ease: "Quad.out",
      onComplete: () => ring.destroy(),
    });
  }

  // Send the slime at cellIdx running to board `view` (a normal car OR the VIP
  // magnet car). Shared by the line-of-sight pickup and the Magnet booster.
  private fireTo(view: ChestView, cellIdx: number, delay = 0) {
    const key = this.keys[cellIdx]!;
    // Clear EVERY cell this tile occupies (a 2×2 wood clears all four at once), but
    // it still counts as one collected unit / one seat.
    const cells = (key.getData("cells") as number[]) ?? [cellIdx];
    for (const ci of cells) this.keys[ci] = null;
    this.keysRemaining -= 1;
    this.boardSeq++;
    this.revealHiddenAround(cells); // an opened side reveals any adjacent "?" slime
    // HỘP SOCOLA: một slime vừa rời bàn → trừ số cho mọi hộp mà nó hợp lệ (có thể làm vỡ hộp
    // ngay tại đây). Đọc board TRƯỚC đoạn 2-lớp bên dưới, vì đó mới là màu vừa bị ăn.
    this.noteChocoCollect(this.level.board[cellIdx]);
    view.inFlight += 1; // reserve a seat so the car won't over-collect while this one runs

    // Rare treat: the slime that fills this car's LAST seat (count → 0) has a
    // 1-in-100 chance to be a bigger "Nice!" slime.
    const nice = view.inFlight === view.chest.count && Math.random() < 0.02; // rare (~1 in 50) — was a leftover 0.5 test value that made slimes balloon constantly

    // Wood has no palette colour → use a wood-brown for its beam/sparkle/legs.
    const boardCode = this.level.board[cellIdx];
    const color = boardCode >= 0 && boardCode < HARD_ROCK ? COLORS[boardCode] : 0x9a6b3f;
    const s = this.cell;
    const legCol = shade(color, 0.5);

    // 2-LAYER slime: the collected top uncovers a DIFFERENT-colour bottom slime in the
    // same cell (a fresh tile pops in; keysRemaining already counted it). user 2026-07-24.
    const lay2 = this.level.layer2;
    if (lay2 && lay2[cellIdx] >= 0) {
      const bottom = lay2[cellIdx];
      lay2[cellIdx] = -1;
      this.level.board[cellIdx] = bottom;
      const cols2 = this.level.cols;
      const bx = this.gridX + ((cellIdx % cols2) + 0.5) * this.cell;
      const by = this.gridY + (Math.floor(cellIdx / cols2) + 0.5) * this.cell;
      const nk = this.makeKey(bottom, bx, by, this.cell);
      this.keys[cellIdx] = nk;
      nk.setScale(0.5);
      this.tweens.add({ targets: nk, scale: 1, duration: 170, ease: "Back.out" });
      this.sparkle(bx, by, COLORS[bottom]);
    }

    // THỬ NGHIỆM: kiểu "nhảy rồi biến mất". Đặt TRƯỚC nhánh runner-cap bên dưới để nó chi phối
    // mọi ô, kể cả lúc bàn đang bận — nếu để sau thì những đợt ăn dồn dập lại rơi về zipToCar và
    // ta không thấy được hiệu ứng ở đúng lúc đáng xem nhất.
    if (HOP_COLLECT) {
      view.inFlight -= 1; // không có gì bay về xe, nên trả lại chỗ đã giữ
      view.chest.count = Math.max(0, view.chest.count - 1);
      view.countText.setText(String(view.chest.count));
      Audio.pop();
      if (view.chest.count <= 0) {
        Audio.finish();
        this.finishCar(view);
      }
      // Ô chỉ nhảy KHI ĐẠN TỚI NƠI, không nhảy ngay lúc bắn — nếu nhảy ngay thì viên đạn còn
      // đang bay giữa đường mà đích đã biến mất. Xét thắng cũng dời vào đây vì lý do ấy: bàn
      // sạch ô nhưng vài viên còn trên đường thì màn thắng đè lên chúng.
      // Viên thứ hai của cùng một nhịp lùi lại một chút để hai viên đọc thành HAI CÚ BẮN chứ
      // không thành một loạt. Vị trí xe đọc TRONG callback vì lúc đó xe đã chạy tiếp.
      const shoot = () => this.shotBullet(view.container.x, view.container.y, key.x, key.y, () => {
        this.hopAway(key);
        if (this.keysRemaining <= 0 && this.runners.length === 0) this.win();
      });
      if (delay > 0) this.time.delayedCall(delay, shoot); else shoot();
      return;
    }

    // EATING FAST → collect INSTANTLY (no running critter, no beam) with just a light pop.
    // Kicks in only once RUNNER_CAP critters are already in flight, so normal play still shows
    // slimes running to the car; only the fast/boost bursts go light (user 2026-08-02).
    if (this.runners.length >= RUNNER_CAP) {
      view.inFlight -= 1; // undo the seat reservation — boards immediately, nothing in flight
      this.sparkle(key.x, key.y, color); // one cheap pooled burst for feedback
      view.chest.count = Math.max(0, view.chest.count - 1);
      view.countText.setText(String(view.chest.count));
      Audio.pop();
      // The seat and the count are already settled above, so the tile itself is now pure
      // decoration: fly it to the car instead of deleting it on the spot. This is the
      // moment the board is busiest, and slimes blinking out of existence was exactly
      // what made a big burst feel flat (user 2026-08-02). No legs, no dust, no per-frame
      // work in updateRunners — just one tween — so it stays far cheaper than a runner.
      this.zipToCar(key, view, color);
      if (view.chest.count <= 0) {
        Audio.finish();
        this.finishCar(view);
      }
      if (this.keysRemaining <= 0 && this.runners.length === 0) this.win();
      return;
    }

    // quick "collect beam": a line flashes from the car to the critter it's
    // grabbing, then fades as the critter sets off running.
    this.aimBeam(view.container.x, view.container.y, key.x, key.y, color);

    // little puff where it sets off
    this.sparkle(key.x, key.y, color);

    // give the tile two legs and turn it into a runner chasing the car.
    // Legs are drawn growing DOWNWARD from y=0 and placed near the bottom edge so
    // they clearly poke out below the square (otherwise they hide inside it).
    // One shared white leg texture, tinted per slime. Tint is a vertex attribute, so all
    // the legs on screen still draw in a single batch.
    const legL = this.add.image(0, 0, this.getLegTexture()).setOrigin(0.5, 0);
    const legR = this.add.image(0, 0, this.getLegTexture()).setOrigin(0.5, 0);
    for (const leg of [legL, legR]) {
      leg.setDisplaySize(s * 0.16, s * 0.3);
      leg.setTintFill(legCol);
    }
    key.addAt(legL, 0); // behind the body so only the part below the square shows
    key.addAt(legR, 0);
    // The moment a tile becomes a runner, swap its faceless keycap for the CUTE FACED slime
    // sprite (slime-<id>.png) — board tiles stay faceless per §20; faces live only on running
    // slimes + tray cars. (slime-<id> always exists: PNG, or a procedural faced fallback.)
    if (boardCode >= 0 && boardCode < COLORS.length) {
      const body = key.getData("body") as Phaser.GameObjects.Image;
      body.setTexture(`slime-${boardCode}`);
      body.setDisplaySize(s * 1.25, s * 1.25);
    }
    key.setScale(1.08); // pop out of the grid a touch (updateRunners drives size from here)
    key.setDepth(DEPTH_RUNNER); // run above the grid tiles (still below foliage)

    this.runners.push({
      node: key,
      body: key.getData("body") as Phaser.GameObjects.Image,
      car: view,
      spd: RUN_START,
      legL,
      legR,
      phase: 0,
      born: this.time.now,
      // Alternate the bow left/right per spawn (with a little jitter) so a burst fans out
      // into separate arcs instead of every slime tracing the same line.
      side: (this.runners.length % 2 ? 1 : -1) * (0.6 + Math.random() * 0.4),
      tx: view.container.x,
      ty: view.container.y,
      nice,
    });
  }

  // Move each running critter toward its car, accelerating to catch it, legs
  // shuffling. It boards ONLY on arrival: that is when the seat count drops and,
  // if the car is now full, when the car drives off. Win when all have boarded.
  private updateRunners(dt: number) {
    const s = this.cell;
    for (const r of [...this.runners]) {
      const car = r.car;
      // Orphaned slime: its car already drove off (container/countText destroyed). Don't
      // let it keep running toward a ghost and grow into a big stranded blob on the board —
      // remove it at once. (Also avoids touching the car's destroyed text when it "boards".)
      if (car.left || !car.container.scene) {
        this.runners.splice(this.runners.indexOf(r), 1);
        r.node.destroy();
        if (this.keysRemaining <= 0 && this.runners.length === 0) this.win();
        continue;
      }
      // track the car's live position while it still exists (it keeps moving / may leave)
      if (car.container.scene) {
        r.tx = car.container.x;
        r.ty = car.container.y;
      }
      const dx = r.tx - r.node.x;
      const dy = r.ty - r.node.y;
      const dist = Math.hypot(dx, dy) || 1;
      const vx = dx / dist;
      const vy = dy / dist;

      // If the car has finished its route and is holding for its last runners, those
      // runners RUSH in (much faster) so the car doesn't sit there waiting.
      const rush = car.waiting ? 3 : 1;
      // Ramp the speed limit down over the last RUN_BRAKE_RADIUS px so the slime arrives
      // eased rather than slamming in. The brake acts on the REAL speed, not on the step
      // length: the gait reads r.spd, so braking this way slows the legs to match instead
      // of leaving them pumping over a body that's decelerating. `rush` (the car has parked
      // and is holding for its last slimes) lifts the cap out of the way, so the endgame
      // sprint is untouched.
      const nearFrac = Phaser.Math.Clamp(1 - dist / RUN_BRAKE_RADIUS, 0, 1); // 0 far → 1 at the car
      const cap = (RUN_MAX_FAR + (RUN_MAX_NEAR - RUN_MAX_FAR) * nearFrac) * rush;
      r.spd = r.spd > cap
        ? Math.max(cap, r.spd - RUN_BRAKE * dt)
        : Math.min(cap, r.spd + RUN_ACCEL * rush * dt);
      // Launch beat: a quick swell that settles, so the slime pops off the board instead of
      // appearing mid-stride. It is SIZE only — an earlier version scaled the step instead,
      // which both dulled the very moment the grab needs to read and left the gait (which
      // follows r.spd) running ahead of a body that was moving slower than it claimed.
      const launch = Phaser.Math.Clamp((this.time.now - r.born) / 110, 0, 1);
      const step = r.spd * dt;
      const speedFrac = Phaser.Math.Clamp(r.spd / GAIT_REF, 0, 1); // 0..1 against the gait's reference speed
      const closing = Phaser.Math.Clamp(1 - dist / (s * 3.2), 0, 1); // 0..1 as it nears the car

      // ---- running animation --------------------------------------------
      // legs churn faster the faster it runs; stride length grows with speed
      r.phase += dt * (12 + speedFrac * 34);
      const swing = Math.sin(r.phase);
      const stride = s * (0.08 + speedFrac * 0.16);
      const legTop = s * 0.42;
      r.legL.setPosition(-s * 0.2, legTop + swing * stride);
      r.legR.setPosition(s * 0.2, legTop - swing * stride);

      // body bobs up on each footfall (head bounce)
      const bob = Math.abs(swing) * s * (0.1 + speedFrac * 0.08);
      r.body.setPosition(0, -bob);

      // lean into the run, leaning harder as it strains to catch the car
      const lean = Phaser.Math.Clamp(vx, -1, 1) * (0.12 + speedFrac * 0.18 + closing * 0.14);
      r.node.rotation = lean + swing * 0.04;

      // squash & stretch along the travel direction — a determined reach in the
      // final sprint makes it read as "straining to catch up"
      const st = 0.05 + speedFrac * 0.06 + closing * 0.16;
      // ~20% bigger overall than before; still grows as it reaches the car; a rare
      // "Nice!" slime is 120% of that. sizeComp scales the tiny in-grid tile of a BIG
      // picture board up to the 25×25 standard, so runners look the SAME size near the
      // cars on every level (on boards ≤25 stdCell==cell → sizeComp is 1, no change).
      const sizeComp = this.cell > 0 ? this.stdCell / this.cell : 1;
      const base = 1.3 * (1 + closing * 0.72) * (r.nice ? 1.2 : 1) * sizeComp * (1 + 0.22 * (1 - launch));
      if (Math.abs(vx) >= Math.abs(vy)) r.node.setScale(base * (1 + st), base * (1 - st * 0.6));
      else r.node.setScale(base * (1 - st * 0.6), base * (1 + st));

      // dust puff on each footfall while sprinting
      const sign = swing >= 0 ? 1 : -1;
      if (r.lastSwing !== undefined && sign !== r.lastSwing && speedFrac > 0.45) {
        this.footDust(r.node.x, r.node.y + s * 0.55);
      }
      r.lastSwing = sign;

      if (dist <= step + 8) {
        // reached the car → NOW it boards: seat count drops, legs gone
        this.runners.splice(this.runners.indexOf(r), 1);
        // juicy "hop aboard" pop: swell BIG (×1.7) with a bouncy overshoot as it
        // vanishes onto the car — reads as a satisfying "bụp" (user 2026-07-23).
        const n = r.node;
        this.tweens.add({
          targets: n,
          scaleX: n.scaleX * 1.7,
          scaleY: n.scaleY * 1.7,
          alpha: 0,
          duration: 140,
          ease: "Back.out",
          onComplete: () => n.destroy(),
        });
        car.inFlight = Math.max(0, car.inFlight - 1);
        car.chest.count = Math.max(0, car.chest.count - 1);
        car.countText.setText(String(car.chest.count));
        // The seat number kicks as it ticks down — the clearest read that the slime
        // actually landed. Reset to 1 first so back-to-back arrivals can't stack it.
        car.countText.setScale(1);
        this.tweens.add({ targets: car.countText, scale: 1.45, duration: 90, yoyo: true, ease: "Quad.out" });
        Audio.pop(); // soft light "munch" pop as the slime hops aboard (gentler than board())
        if (r.nice) this.niceEffect(car.container.x, car.container.y); // rare treat!
        if (car.container.scene) this.pulse(car.container);
        if (car.chest.count <= 0) {
          Audio.finish(); // little fanfare as the full car drives off
          this.finishCar(car); // full → drive off, only now
        }
        if (this.keysRemaining <= 0 && this.runners.length === 0) this.win();
      } else {
        // Curve out of the straight line and settle back onto it near the car: the sideways
        // push is strongest early and fades to nothing as `closing` goes to 1. Costs four
        // extra multiplies — the perpendicular is just the travel vector turned 90°.
        const bow = r.side * (1 - closing) * (1 - closing) * 210 * dt;
        r.node.x += vx * step - vy * bow;
        r.node.y += vy * step + vx * bow;
      }
    }
  }

  // A friendly "collect" spark when a car grabs a slime: a soft link that fades
  // fast, a happy pop-ring at the slime, and a few little stars (in the slime's
  // colour) reeled from the slime toward the car — like it's being picked up.
  private aimBeam(x0: number, y0: number, x1: number, y1: number, color: number) {
    // soft, gentle link (no harsh bolt)
    const g = this.add.graphics().setDepth(DEPTH_RUNNER + 1);
    g.lineStyle(5, color, 0.25);
    g.lineBetween(x0, y0, x1, y1);
    g.lineStyle(1.5, 0xffffff, 0.55);
    g.lineBetween(x0, y0, x1, y1);
    this.tweens.add({ targets: g, alpha: 0, duration: 200, ease: "Quad.out", onComplete: () => g.destroy() });

    // cheerful pop-ring at the slime
    const ring = this.add.circle(x1, y1, 7).setStrokeStyle(3, color, 0.9).setDepth(DEPTH_RUNNER + 2);
    this.tweens.add({ targets: ring, scale: 2.2, alpha: 0, duration: 340, ease: "Quad.out", onComplete: () => ring.destroy() });

    // little sparks pop at the slime (pooled emitter instead of 4 tweened stars)
    this.sparkColor = color;
    this.getSparkEmitter().explode(4, x1, y1);
  }

  /**
   * THỬ NGHIỆM — LUỒNG HÚT theo đúng video mẫu (user 2026-08-18: "làm hiệu ứng bắn giống video").
   *
   * Đo trên IMG_6604.MP4, phóng to bám một ô: thứ nối xe với ô KHÔNG PHẢI tia màu, mà là một
   * luồng TRẮNG dày, LOE Ở PHÍA Ô và THÓP VỀ PHÍA XE, hơi cong, sống đúng 2 khung ở 30fps
   * (~65ms) rồi tắt. Trông như ô bị hút xuống xe chứ như xe bắn lên.
   *
   * Bản trước tôi làm ngược cả ba điểm: tô theo màu ô, loe ở phía xe, và sống 130ms — nên nó
   * đọc như một tia laser chứ không như luồng hút.
   *
   * Không vẽ vòng loé ở ô: video không có, và thêm vào là ồn đúng lúc ô đang nhảy.
   */
  /**
   * THỬ NGHIỆM — VIÊN ĐẠN bay từ xe tới ô (user 2026-08-18, kèm ảnh chụp: "tia bay từ xe bay
   * đến ô vuông", "độ dài tia tỷ lệ thuận với khoảng cách").
   *
   * ⚠ Hai bản trước tôi dựng SAI BẢN CHẤT: vẽ một dải đứng yên nối xe với ô. Ảnh user gửi cho
   * thấy nó là vật thể ĐANG BAY — một con nhộng trắng nằm giữa quãng đường, đầu tròn, thân kéo
   * dài theo hướng bay. Bay chứ không phải nối, nên vẽ dải là sai ngay từ ý.
   *
   * Dài theo khoảng cách, có chặn hai đầu: bắn sát thì viên đạn vẫn phải thấy được, bắn xuyên
   * bàn thì không được dài thành một vệt vắt ngang.
   *
   * `onHit` gọi khi đạn tới nơi — ô nổ ở đó, nên cú nhảy khớp với lúc trúng chứ không xảy ra
   * trước. Mọi thứ về ĐIỂM SỐ đã chốt ở caller rồi, phần này thuần trang trí.
   */
  private shotBullet(x0: number, y0: number, x1: number, y1: number, onHit: () => void) {
    const dx = x1 - x0, dy = y1 - y0;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist, uy = dy / dist;
    const back = Math.min(this.cell * 0.45, dist * 0.35);   // ló ra khỏi đầu xe
    const sx = x0 + ux * back, sy = y0 + uy * back;
    const len = Math.max(this.cell * BULLET_LEN_MIN, Math.min(this.cell * BULLET_LEN_MAX, dist * BULLET_LEN_RATIO));
    // ⚠ DỪNG TRƯỚC Ô, và khe hở đo từ MŨI đạn chứ không phải từ tâm nó (user 2026-08-18: "vẫn
    // đến gần ô vuông quá"). Viên đạn vẽ từ -len/2 tới +len/2 quanh tâm, nên đo từ tâm thì mũi
    // nhô thêm nửa thân: đặt 1.2 mà thân dài 1.3 thì khe hở thật chỉ còn 0.55 cạnh ô — đúng một
    // nửa con số ghi trong hằng số. Cộng len/2 vào là hằng số nói đúng thứ mắt nhìn thấy.
    const stop = Math.min(this.cell * BULLET_STOP_CELLS + len / 2, dist * 0.7);
    const ex = x1 - ux * stop, ey = y1 - uy * stop;
    const travel = Math.hypot(ex - sx, ey - sy) || 1;
    const w = this.cell * 0.42;   // bề ngang chỗ phình nhất
    // ẢNH DÙNG CHUNG MỘT TEXTURE, không phải Graphics riêng từng viên. Graphics không gộp được
    // draw call: 30 viên trên màn là 30 lệnh vẽ. Cùng một texture thì Phaser gộp tất cả vào một
    // lệnh, và mỗi viên chỉ còn là một sprite được xoay + kéo giãn.
    const g = this.add.image(sx, sy, this.getBulletTexture()).setDepth(DEPTH_RUNNER + 1);
    g.setDisplaySize(len, w * 1.6);
    g.setRotation(Math.atan2(dy, dx));

    // Tốc độ CỐ ĐỊNH, không phải thời lượng cố định: thời lượng cố định thì cú bắn gần trông
    // lừ đừ còn cú bắn xa trông như dịch chuyển tức thời.
    const ms = Math.max(70, Math.min(260, travel / BULLET_SPEED));
    this.tweens.add({
      targets: g, x: ex, y: ey, duration: ms, ease: "Sine.in",
      onComplete: () => { g.destroy(); onHit(); },
    });
  }

  // A small dust puff kicked up at a running critter's feet.
  private footDust(x: number, y: number) {
    this.getDustEmitter().explode(1, x, y);
  }

  // Purely cosmetic flight for a slime collected while the field is already full of
  // runners. The game state was settled by the caller — nothing here touches counts,
  // seats or the win check — so it is safe to interrupt at any point. The path bows to
  // one side and homes on the car's LIVE position, since the car keeps driving.
  /**
   * THỬ NGHIỆM — ô tự nhấc lên rồi tan tại chỗ, không chạy về xe (xem HOP_COLLECT).
   *
   * Dựng theo video mẫu: ô bật lên kèm một chớp TRẮNG ở mép dưới — trắng chứ không phải màu ô,
   * vì trong video chớp ấy đọc như bụi bật lên, và tô theo màu ô thì nó chìm vào chính cái ô.
   *
   * Ô bị NHẤC KHỎI LƯỚI trước khi tween: nó vẫn nằm trong lưới thì cú nhảy bị các ô bên cạnh
   * che mất một nửa.
   */
  private hopAway(tile: Phaser.GameObjects.Container) {
    const s = this.cell;
    tile.setDepth(DEPTH_RUNNER);
    // KHÔNG có chớp nổ ở chân ô (user 2026-08-18: "k cần hiệu ứng nổ ở gần ô vuông"). Bản đầu
    // có một puff trắng ở mép dưới, dựng theo video mẫu — nhưng ở đây nó chồng lên đúng lúc ô
    // đang nhấc lên và làm rối cái chuyển động vốn là thứ đáng xem.
    // KHÔNG có đốm trắng trên ô (user 2026-08-18: "bỏ cái hiệu ứng màu trắng ở ô vuông khi nó
    // chuẩn bị ẩn"). Video mẫu CÓ đốm ấy — bản đồ độ sáng cho thấy một vòng tròn trắng đè kín ô
    // ở khung 14 — nhưng ở game này ô to hơn nhiều nên nó thành một mảng trắng lớn, che mất
    // chính cú nhảy. Giữ lại ghi chú để lượt sau khỏi "sửa" ngược lại theo video.
    this.tweens.add({
      targets: tile,
      y: tile.y - s * HOP_RISE,
      scale: tile.scaleX * 1.14,
      duration: HOP_UP_MS,
      ease: "Quad.out",
      onComplete: () => {
        if (!tile.scene) return;
        this.tweens.add({
          targets: tile,
          scale: 0.15,
          alpha: 0,
          duration: HOP_OUT_MS,
          ease: "Quad.in",
          onComplete: () => tile.destroy(),
        });
      },
    });
  }

  private zipToCar(tile: Phaser.GameObjects.Container, view: ChestView, color: number) {
    const sx = tile.x;
    const sy = tile.y;
    const bow = (Math.random() < 0.5 ? -1 : 1) * (18 + Math.random() * 26);
    const startScale = tile.scaleX;
    tile.setDepth(DEPTH_RUNNER + 1);
    this.tweens.addCounter({
      from: 0,
      to: 1,
      duration: 230,
      ease: "Cubic.in", // slow release, then whipped into the car
      onUpdate: (tw) => {
        if (!tile.scene) return;
        const p = tw.getValue() ?? 0;
        const tx = view.container.scene ? view.container.x : sx;
        const ty = view.container.scene ? view.container.y : sy;
        const dx = tx - sx;
        const dy = ty - sy;
        const d = Math.hypot(dx, dy) || 1;
        const arc = Math.sin(p * Math.PI) * bow; // 0 at both ends, widest mid-flight
        tile.x = sx + dx * p - (dy / d) * arc;
        tile.y = sy + dy * p + (dx / d) * arc;
        tile.setScale(startScale * (1 + 0.25 * Math.sin(p * Math.PI)) * (1 - 0.45 * p));
        tile.rotation = arc * 0.02;
      },
      onComplete: () => {
        if (tile.scene) tile.destroy();
        if (view.container.scene) {
          this.pulse(view.container); // the car reacts as the slime lands, not 200ms early
          this.sparkle(view.container.x, view.container.y, color);
        }
      },
    });
  }

  // Lazily build the shared spark emitter (+ its tiny round texture) once per scene.
  private getSparkEmitter(): Phaser.GameObjects.Particles.ParticleEmitter {
    if (this.sparkEmitter && this.sparkEmitter.scene) return this.sparkEmitter;
    if (!this.textures.exists("spark")) {
      const g = this.make.graphics({ x: 0, y: 0 }, false);
      g.fillStyle(0xffffff, 1);
      g.fillCircle(8, 8, 7);
      g.generateTexture("spark", 16, 16);
      g.destroy();
    }
    this.sparkEmitter = this.add
      .particles(0, 0, "spark", {
        lifespan: 330,
        speed: { min: 35, max: 95 },
        scale: { start: 0.45, end: 0.06 },
        alpha: { start: 1, end: 0 },
        tint: () => this.sparkColor, // per-burst colour
        emitting: false, // burst-only via explode()
      })
      .setDepth(DEPTH_RUNNER + 2);
    return this.sparkEmitter;
  }

  private sparkle(x: number, y: number, color: number) {
    this.sparkColor = color;
    this.getSparkEmitter().explode(6, x, y); // one GPU burst instead of 6 tweened circles
  }

  // White rounded-capsule used for every runner's legs. Generated once per scene and
  // scaled/tinted per slime, so all legs share one texture and batch together.
  /**
   * Viên đạn hình GIỌT NƯỚC: đầu tròn to ở phía trước, thân thon dần về đuôi (user 2026-08-18:
   * "cho hình đẹp hơn 1 chút, như ảnh tôi gửi"). Đầu phình là thứ làm mắt đọc ra hướng bay; dày
   * đều hai đầu thì nhìn như một thanh gạch trôi ngang.
   *
   * Vẽ MỘT LẦN vào texture rồi mọi viên dùng chung, nên chúng gộp được vào một draw call.
   * Dựng bằng một hình tròn ở đầu cộng một tam giác kéo về đuôi, hai lớp: quầng mờ bọc ngoài
   * cho mép mềm, thân đặc bên trong. Cùng màu nên mối nối không lộ.
   */
  private getBulletTexture(): string {
    const KEY = "bullet-drop";
    if (!this.textures.exists(KEY)) {
      const W = 128, H = 40, cy = H / 2;
      const g = this.make.graphics({ x: 0, y: 0 }, false);
      const drop = (r: number, a: number) => {
        const headX = W - r;
        g.fillStyle(0xffffff, a);
        g.fillCircle(headX, cy, r);
        g.fillPoints([{ x: 0, y: cy }, { x: headX, y: cy - r }, { x: headX, y: cy + r }], true);
      };
      drop(cy * 0.98, 0.20);   // quầng mờ
      drop(cy * 0.62, 0.95);   // thân đặc
      g.generateTexture(KEY, W, H);
      g.destroy();
    }
    return KEY;
  }

  private getLegTexture(): string {
    if (!this.textures.exists("leg")) {
      const g = this.make.graphics({ x: 0, y: 0 }, false);
      g.fillStyle(0xffffff, 1);
      g.fillRoundedRect(0, 0, 16, 30, 7);
      g.generateTexture("leg", 16, 30);
      g.destroy();
    }
    return "leg";
  }

  // Pooled puff of dust kicked up on each footfall. Was a fresh Circle + tween EVERY
  // footfall — around 25 allocations a second with a full field of runners, all of it
  // garbage. One emitter reuses its particles instead.
  private getDustEmitter(): Phaser.GameObjects.Particles.ParticleEmitter {
    if (this.dustEmitter && this.dustEmitter.scene) return this.dustEmitter;
    this.getSparkEmitter(); // makes sure the shared "spark" dot texture exists
    this.dustEmitter = this.add
      .particles(0, 0, "spark", {
        lifespan: 260,
        speedX: { min: -18, max: 18 },
        speedY: { min: -34, max: -14 }, // drifts up off the ground
        scale: { start: 0.2, end: 0.02 },
        alpha: { start: 0.5, end: 0 },
        tint: 0xffffff,
        emitting: false,
      })
      .setDepth(DEPTH_RUNNER - 1);
    return this.dustEmitter;
  }

  private pulse(c: Phaser.GameObjects.Container) {
    // Arrivals come thick and fast now that over-cap slimes fly in too, and stacking
    // yoyo tweens on one container leaves its scale stranded between beats. Let a pulse
    // finish before starting another. (A flag, not killTweensOf — that would also cancel
    // the park/relaunch tweens that move the very same container.)
    if (c.getData("pulsing")) return;
    c.setData("pulsing", true);
    // Pop TƯƠNG ĐỐI quanh kích thước xe trên ray, rồi snap về đúng RAY_CAR_SCALE khi xong —
    // trước đây tween tới scale 1.14 tuyệt đối nên xe 0.9 bị phình to lúc ăn (user 2026-08-02).
    this.tweens.add({
      targets: c,
      scale: RAY_CAR_SCALE * 1.12,
      duration: 80,
      yoyo: true,
      onComplete: () => {
        if (c.scene) { c.setScale(RAY_CAR_SCALE); c.setData("pulsing", false); }
      },
    });
  }

  // Draw the "holding hands" rope between consecutive members of each live linked
  // group (skipped when they are far apart, e.g. mid-transition, so no long line
  // stretches across screen). A triple gets two ropes, etc.
  private drawTwinLinks() {
    const g = this.twinLinkG;
    if (!g) return;
    g.clear();
    for (const group of this.carGroups) {
     for (let seg = 0; seg + 1 < group.length; seg++) {
      const a = group[seg];
      const b = group[seg + 1];
      if (a.left || b.left || !a.container.scene || !b.container.scene) continue;
      // Don't rope to a partner that's FULLY hidden below the inventory viewport (a deep back
      // queue row) — that's what made the rope stretch as a long chord to an off-screen car
      // (user 2026-07-26, L303). But a car in the PEEK row (half-visible, dimmed) must still
      // show its rope — the old centre-based check hid ropes on peeking twins, so the player
      // saw two linked cars with no rope (user 2026-07-30, L131). Clip on the car's TOP edge.
      const ropeClipY = this.invMaskBottom + this.chestSize / 2;
      const aVis = !(this.invMaskBottom > 0 && a.container.y > ropeClipY);
      const bVis = !(this.invMaskBottom > 0 && b.container.y > ropeClipY);
      if (!aVis || !bVis) {
        // One member visible, partner fully hidden (vertical pair at the viewport edge): draw a
        // short rope STUB pointing at the hidden partner so the visible car never looks unlinked
        // ("xe đôi không có dây" — user 2026-07-30); the full rope appears once both are on-screen.
        const vis = aVis ? a : bVis ? b : null;
        if (vis) {
          const hid = vis === a ? b : a;
          const vx = vis.container.x, vy = vis.container.y;
          const dx = hid.container.x - vx, dy = hid.container.y - vy;
          const dd = Math.hypot(dx, dy) || 1; const ux2 = dx / dd, uy2 = dy / dd;
          const r0 = (vis.carImg.displayWidth * (vis.container.scaleX || 1)) * 0.42;
          const sx = vx + ux2 * r0, sy = vy + uy2 * r0;
          g.lineStyle(6.5, 0xff9d5a, 0.85); g.lineBetween(sx, sy, sx + ux2 * 20, sy + uy2 * 20);
          g.lineStyle(2.2, 0xffe9cf, 0.7); g.lineBetween(sx, sy, sx + ux2 * 20, sy + uy2 * 20);
          g.fillStyle(0xfff3d0, 1); g.fillCircle(sx, sy, 5);
        }
        continue;
      }
      const ax = a.container.x, ay = a.container.y;
      const bx = b.container.x, by = b.container.y;
      const dist = Phaser.Math.Distance.Between(ax, ay, bx, by);
      // Backstop against a stray screen-spanning line (e.g. a mid-launch tween).
      if (dist < 1 || dist > GAME_W * 0.95) continue;

      // Anchor the rope on each car's EDGE facing its partner (not its centre), so the
      // rope lives in the GAP between the cars: a clean STRAIGHT link that never bows into
      // an arc and never overlaps a body / its centred seat number. Clamp each anchor to
      // its own side of the midpoint so even a snug pair still shows a short rope.
      const ux = (bx - ax) / dist, uy = (by - ay) / dist;
      const radOf = (v: ChestView) => (v.carImg.displayWidth * (v.container.scaleX || 1)) * 0.42;
      const half = dist / 2;
      const ra = Math.min(radOf(a), half - 1), rb = Math.min(radOf(b), half - 1);
      const ax2 = ax + ux * ra, ay2 = ay + uy * ra;
      const bx2 = bx - ux * rb, by2 = by - uy * rb;

      g.lineStyle(11, 0xff7a4d, 0.28); g.lineBetween(ax2, ay2, bx2, by2); // soft warm glow
      g.lineStyle(6.5, 0xff9d5a, 1);   g.lineBetween(ax2, ay2, bx2, by2); // main ribbon (warm coral-orange)
      g.lineStyle(2.2, 0xffe9cf, 0.9); g.lineBetween(ax2, ay2, bx2, by2); // bright highlight

      // rounded "hands" where the rope grips each car
      g.fillStyle(0xfff3d0, 1);
      g.fillCircle(ax2, ay2, 5);
      g.fillCircle(bx2, by2, 5);
     }
    }
  }

  // Rare celebration: a bouncy praise banner + a gold star burst at the car.
  private niceEffect(x: number, y: number) {
    const words = tr("niceWords").split("|");
    const word = words[Math.floor(Math.random() * words.length)];
    const t = this.add
      .text(x, y - 8, word, {
        fontFamily: "Arial, sans-serif",
        fontStyle: "bold italic",
        fontSize: "30px",
        color: "#fff2a8",
        stroke: "#c8560a",
        strokeThickness: 7,
      })
      .setOrigin(0.5)
      .setDepth(320)
      .setScale(0.3)
      .setAngle(-8);
    this.tweens.add({ targets: t, scale: 1.2, duration: 220, ease: "Back.out" });
    this.tweens.add({
      targets: t,
      y: y - 54,
      alpha: 0,
      delay: 420,
      duration: 620,
      ease: "Quad.out",
      onComplete: () => t.destroy(),
    });
    // gold star burst
    for (let i = 0; i < 10; i++) {
      const ang = (Math.PI * 2 * i) / 10;
      const p = this.add.star(x, y, 5, 3, 7, 0xffe066).setDepth(319);
      this.tweens.add({
        targets: p,
        x: x + Math.cos(ang) * 40,
        y: y + Math.sin(ang) * 40,
        angle: 180,
        alpha: 0,
        scale: 0.2,
        duration: 520,
        ease: "Quad.out",
        onComplete: () => p.destroy(),
      });
    }
  }

  private finishCar(view: ChestView) {
    if (view.left) return; // already leaving
    // Linked cars only leave when EVERY member is full — a finished one keeps travelling
    // (empty) alongside its group until the others fill too, then they all leave together.
    const mates = this.liveGroup(view);
    if (mates.some((m) => m.chest.count > 0)) return;
    for (const m of mates) this.leaveCar(m);
  }

  private leaveCar(view: ChestView) {
    if (view.left) return;
    { const co = (view as unknown as { _capOut?: number })._capOut; if (co !== undefined) { this.postLog({ ev: "trip", color: view.chest.color, ate: co - view.chest.count, capLeft: view.chest.count, back: "left" }); (view as unknown as { _capOut?: number })._capOut = undefined; } }
    view.left = true;
    this.disarmBay(view); // stop any telegraph bob so its child tweens don't outlive the car
    const ai = this.active.findIndex((a) => a.view === view);
    if (ai >= 0) this.active.splice(ai, 1);
    const si = this.slots.indexOf(view);
    if (si >= 0) this.slots[si] = null;
    this.tweens.add({
      targets: view.container,
      scale: 0.2,
      y: view.container.y - 26,
      alpha: 0,
      duration: 300,
      ease: "Back.in",
      onComplete: () => view.container.destroy(),
    });
  }

  private parkChest(a: ActiveChest) {
    // TRAY mode: a car that darted out returns to its RESERVED bay (never needs to find a
    // new slot, never loses here — the reservation guaranteed the space). Group members
    // return to their own reserved bays together.
    if (this.trayMode) {
      this.removeActive(a);
      a.view.waiting = false;
      const members = this.isGrouped(a.view) ? this.liveGroup(a.view) : [a.view];
      for (const m of members) {
        if (m === a.view) continue;
        const act = this.active.find((x) => x.view === m);
        if (act) { this.removeActive(act); m.waiting = false; }
      }
      // Futility proof (slam deadlock): if this trip started AND ended on the SAME board
      // (nobody ate anything, incl. itself) the lap toured every lane of exactly this board
      // and found nothing — record that so checkTrayStuck can override a phantom
      // "reachable" verdict. Any board change during the trip voids the proof.
      let sawTrip = false, tripAte = 0, seqStable = true;
      for (const m of members) {
        const co = (m as unknown as { _capOut?: number })._capOut;
        if (co !== undefined) { sawTrip = true; tripAte += co - m.chest.count; if (m.seqOut !== this.boardSeq) seqStable = false; }
      }
      if (sawTrip) {
        const futile = seqStable && tripAte <= 0;
        for (const m of members) { m.futileAtSeq = futile ? this.boardSeq : undefined; m.seqOut = undefined; }
        // Futility belongs to the COLOUR and the board, not to one car: this lap toured
        // every lane and found nothing for these colours, so no other car of the same
        // colour can find anything either until the board changes. Marking them all now
        // means a dead end is proven ONCE instead of once per identical car — the game
        // reaches the lose screen (and its Revive offer) as soon as it is really stuck,
        // without the player burning a lap on each bay to demonstrate it.
        // Colour cars only: hammer/wood cars carry a `color` field that the game ignores,
        // so letting one of those seed the set would condemn every real car that happens
        // to share its number — a false deadlock, i.e. a stolen level.
        if (futile) {
          const isColorCar = (v: ChestView) => (v.chest.kind ?? "color") === "color";
          const deadColors = new Set(members.filter(isColorCar).map((m) => m.chest.color));
          const alsoDead = (v: ChestView | null) => {
            if (v && isColorCar(v) && deadColors.has(v.chest.color)) v.futileAtSeq = this.boardSeq;
          };
          this.slots.forEach(alsoDead);
          // Queue cars too: staging one into a bay must not resurrect a colour we just
          // disproved on this very board.
          for (const col of this.invColumns) col.forEach(alsoDead);
        }
      }
      for (const m of members) {
        const co = (m as unknown as { _capOut?: number })._capOut;
        if (co !== undefined) { this.postLog({ ev: "trip", color: m.chest.color, ate: co - m.chest.count, capLeft: m.chest.count, back: "slot" }); (m as unknown as { _capOut?: number })._capOut = undefined; }
        let si = m.traySlot;
        if (si == null || this.slots[si] !== m) si = this.slots.findIndex((s) => s === null || s === m);
        if (si >= 0) { this.slots[si] = m; m.traySlot = si; this.parkIntoSlot(m, si); }
        // Tutorial slam bước 3: xe KHÔNG đầy quay VỀ ô chờ → spotlight "bấm nó chạy tiếp";
        // hoàn thành ở relaunchFromSlot (sentinel 14).
        if (this.slamMode && this.tutStep === 13 && si >= 0) {
          this.tutStep = 14;
          const si0 = si;
          this.time.delayedCall(700, () => {
            if (this.tutStep === 14 && !this.won && !this.lost) {
              this.showTutHint(this.slotXs[si0] ?? 0, this.slotY, tr("tutCameBack"), this.slotSize * 0.95);
            }
          });
        }
      }
      this.updateSlotWarning();
      return;
    }
    this.removeActive(a);
    a.view.waiting = false; // no longer waiting on runners
    this.disarmAllBays(); // bays are about to reshuffle (compactSlots) — clear any telegraph fx

    // Linked cars park TOGETHER and MUST sit side by side. Left-pack the cars already
    // waiting so the N rightmost bays are free & adjacent, then bay the group there.
    // If fewer than N bays are free the queue can't hold the group → game over.
    if (this.isGrouped(a.view)) {
      const members = this.liveGroup(a.view); // ordered, includes `a`
      const need = members.length;
      const total = this.slots.length;
      const occ = this.slots.reduce((n, s) => n + (s ? 1 : 0), 0);
      if (occ > total - need) {
        this.lose(a);
        return;
      }
      // pull any still-driving members off the ray so the whole group bays together
      for (const m of members) {
        if (m === a.view) continue;
        const act = this.active.find((x) => x.view === m);
        if (act) {
          this.removeActive(act);
          m.waiting = false;
        }
      }
      this.compactSlots(); // slide waiting cars left so bays occ..occ+need-1 are free
      members.forEach((m, k) => this.parkIntoSlot(m, occ + k));
      return;
    }

    const free = this.slots.findIndex((s) => s === null);
    if (free < 0) {
      // Waiting queue is full and yet another car needs a bay → game over.
      this.lose(a);
      return;
    }
    this.parkIntoSlot(a.view, free);
  }

  // Left-pack every parked car (order preserved) so any gaps end up on the right and
  // the free bays are contiguous. Used before parking a twin pair so it always lands
  // side by side. Moved cars slide over and have their relaunch tap rewired.
  private compactSlots() {
    const cars = this.slots.filter((s): s is ChestView => s !== null);
    for (let i = 0; i < this.slots.length; i++) this.slots[i] = null;
    cars.forEach((view, i) => {
      this.slots[i] = view;
      if (Math.abs(view.container.x - this.slotXs[i]) > 0.5) {
        this.tweens.add({
          targets: view.container,
          x: this.slotXs[i],
          y: this.slotY,
          duration: 240,
          ease: "Cubic.out",
        });
      }
      const hit = view.container.getData("hit") as Phaser.GameObjects.Rectangle;
      hit.removeAllListeners("pointerdown");
      hit.on("pointerdown", () => this.relaunchFromSlot(i));
    });
  }

  // SLAM: guarantee `need` ADJACENT free bays for a twin/triple. If a contiguous free run
  // already exists, use it as-is; otherwise pack every locked/parked car to the RIGHT so
  // the free bays collapse into one run on the LEFT. Returns that run's start index.
  // Caller must have already verified there are >= `need` free bays.
  private openAdjacentSlotsForGroup(need: number): number {
    const total = this.slots.length;
    for (let i = 0; i + need <= total; i++) {
      let ok = true;
      for (let k = 0; k < need; k++) if (this.slots[i + k]) { ok = false; break; }
      if (ok) return i; // an adjacent run already exists — no reshuffle
    }
    this.packSlotsRight();
    return 0; // free bays now occupy slots 0..(free-1)
  }

  // SLAM: right-align every occupied bay (order preserved) so free bays are contiguous on
  // the LEFT — opens adjacent room for an incoming twin/triple. A car OUT on the ray keeps
  // its reservation (only its slot index + traySlot move; the ghost redraws & it returns to
  // the new bay); a PARKED car slides across and gets its relaunch tap rewired.
  private packSlotsRight() {
    const cars = this.slots.filter((s): s is ChestView => s !== null);
    const total = this.slots.length;
    const first = total - cars.length;
    for (let i = 0; i < total; i++) this.slots[i] = null;
    cars.forEach((view, k) => {
      const idx = first + k;
      this.slots[idx] = view;
      view.traySlot = idx;
      const out = this.isOut(view);
      if (out) return; // reservation only — leave the on-ray car & its (disabled) tap alone
      if (view.container.scene && Math.abs(view.container.x - this.slotXs[idx]) > 0.5) {
        this.tweens.add({ targets: view.container, x: this.slotXs[idx], y: this.slotY, duration: 240, ease: "Cubic.out" });
      }
      const hit = view.container.getData("hit") as Phaser.GameObjects.Rectangle;
      hit.removeAllListeners("pointerdown");
      hit.on("pointerdown", () => this.relaunchFromSlot(idx));
    });
  }

  // Slide one car into a specific waiting bay and wire its relaunch tap.
  private parkIntoSlot(view: ChestView, slotIndex: number) {
    this.slots[slotIndex] = view;
    view.carImg.setRotation(0); // sit upright while parked in the waiting slot
    const dist = Phaser.Math.Distance.Between(
      view.container.x,
      view.container.y,
      this.slotXs[slotIndex],
      this.slotY,
    );
    this.tweens.add({
      targets: view.container,
      x: this.slotXs[slotIndex],
      y: this.slotY,
      scale: this.bayScale(),
      duration: Phaser.Math.Clamp(dist * 2.4, 480, 950), // slow, even pull-in
      ease: "Cubic.out",
    });
    const hit = view.container.getData("hit") as Phaser.GameObjects.Rectangle;
    hit.setInteractive({ useHandCursor: true });
    hit.removeAllListeners("pointerdown");
    hit.on("pointerdown", () => this.relaunchFromSlot(slotIndex));

    // Tutorial step 2 (CHẾ ĐỘ CŨ — slam có chuỗi sentinel 11-14 riêng): the first car to
    // park → point the hand at its bay. Wait for the slide-in tween to settle first.
    if (this.tutStep === 2 && !this.slamMode) {
      this.tutStep = 3;
      this.time.delayedCall(700, () => {
        if (this.tutStep === 3 && !this.won && !this.lost) {
          this.showTutHint(this.slotXs[slotIndex], this.slotY, tr("tutTapParked"), this.slotSize * 0.9);
        }
      });
    }

    this.updateSlotWarning(); // may now be full → flash the bays
  }

  private removeActive(a: ActiveChest) {
    const i = this.active.indexOf(a);
    if (i >= 0) this.active.splice(i, 1);
  }

  // ---- Lose -----------------------------------------------------------

  private notePeak() { const u = this.slots.filter(Boolean).length; if (u > this.peakUsed) this.peakUsed = u; }
  // Stream ONE telemetry event to the dev server IMMEDIATELY (user 2026-07-30: log every move as it
  // happens — start/launch/bayTap — so an abandoned run still leaves its trail, not just win/lose).
  private postLog(obj: Record<string, unknown>) {
    if (!this.slamMode) return;
    const t = Math.round((typeof performance !== "undefined" ? performance.now() : 0) - this.playStart);
    // Gom vào nhật ký của ván để lưu được cả khi chơi trên GitHub (không có server nhận).
    // Bỏ "plan"/"guide" — chỉ là vết chỉ dẫn, dài mà không dùng cho phát lại.
    if (typeof obj.ev === "string" && obj.ev !== "plan" && obj.ev !== "guide") {
      this.playLog.push({ ...obj, ev: obj.ev, t });
    }
    const line = JSON.stringify({ lvl: this.levelNum, t, ...obj });
    console.log("[HOPLOG] " + line);
    try { fetch("/api/hoplog", { method: "POST", headers: { "Content-Type": "application/json" }, body: line }).catch(() => { }); } catch { /* ignore */ }
  }
  private emitPlayLog(result: "win" | "lose") {
    if (!this.slamMode) return; // telemetry only for slam playtests
    this.notePeak();
    const ms = Math.round((typeof performance !== "undefined" ? performance.now() : 0) - this.playStart);
    const launches = this.playLog.filter((e) => e.ev === "launch").length;
    // `boost` bỏ hẳn khi không dùng booster nào (phần lớn ván) để dòng gửi đi khỏi phình.
    const boost = Object.keys(this.boosterUse).length ? this.boosterUse : undefined;
    const summary = {
      lvl: this.levelNum, sig: this.levelSig, result, ms, launches,
      // THỬ THÁCH HẰNG NGÀY: `daily` là BẬC trong dãy (0-based), không phải true/false — nó
      // vừa nói "ván này là thử thách" vừa nói "bậc mấy", nên lọc log không cần bảng tra.
      // KHÔNG dùng `lvl` để nhận biết: cùng một số level hoàn toàn có thể tới bằng đường chơi
      // thường, và ván đó KHÔNG phải thử thách.
      ...(dailyRunning() ? { daily: dailyIndex() } : {}),
      peakBays: this.peakUsed, bays: this.slots.length,
      run: this.runId,          // gộp các dòng của cùng một lượt (xem chú thích ở reviveCount)
      revives: this.reviveCount, // 0 = chưa revive lần nào
      ga: gaLoaded() ? 1 : 0,   // gtag.js có tới nơi không — xem chú thích ở analytics.gaLoaded
      ...(boost ? { boost } : {}),
    };
    this.postLog({ ev: "result", ...summary }); // dòng tổng kết (postLog gom nốt vào playLog)
    saveRun(this.levelNum, result, ms, this.playLog.slice() as never); // cất lại để chép ra sau
    sendRun(summary); // …và gửi về Firebase, thứ duy nhất đến được tay ta từ người chơi thật
    // GA chỉ nhận bản RÚT GỌN. Nó là nơi xem "đang có bao nhiêu người chơi, ở đâu"; còn winrate
    // thì đọc ở Realtime Database, nơi có đủ vân tay level để không trộn hai bản với nhau.
    track("level_end", { level: this.levelNum, result, seconds: Math.round(ms / 1000) });
  }

  private lose(pending?: ActiveChest) {
    if (this.won || this.lost) return;
    if (this.tutStep > 0) { this.clearTutHint(); this.tutStep = 0; } // đừng để spotlight kẹt trên màn thua
    this.lost = true;
    this.emitPlayLog("lose");
    this.failedThisAttempt = true; // a loss means a later win is worth 1 rock, not 2
    Audio.finish(); // (placeholder sfx)

    // Let the queue-full board sit for a beat so the moment registers before the
    // curtain drops — popping the lose screen instantly felt abrupt (user 2026-07-24).
    this.time.delayedCall(650, () => this.showLoseModal(pending));
  }

  private showLoseModal(pending?: ActiveChest) {
    if (this.crumb) { this.showHamsterLose(pending); return; }
    platform.gameplayStop(); // play is over — a legal ad moment for the host
    const REVIVE_COST = 300;
    const canAfford = this.gold >= REVIVE_COST;
    const cx = GAME_W / 2;
    const cy = GAME_H / 2;
    const objs: Phaser.GameObjects.GameObject[] = [];

    // Opaque cover with a soft warm-dark gradient (brown → near-black) instead of a
    // flat fill, so the popup reads on a moody backdrop.
    const cover = this.add.graphics().setDepth(399);
    cover.fillGradientStyle(0x3c2c22, 0x3c2c22, 0x140d09, 0x140d09, 1);
    cover.fillRect(cx - (GAME_W + 240) / 2, cy - (GAME_H + 240) / 2, GAME_W + 240, GAME_H + 240);
    objs.push(cover);
    const dim = this.add
      .rectangle(cx, cy, GAME_W + 240, GAME_H + 240, 0x000000, 0.001)
      .setDepth(400)
      .setInteractive();
    objs.push(dim);

    // Hero art: "OUT OF SPACE!" plus the five full bays. It carries the TITLE only — the
    // hint line underneath it comes from tr("reviveDesc"), see the preload note.
    const imgSize = Math.min(GAME_W - 56, 300);
    const heroCY = cy - 92;
    let heroBottom = heroCY;
    if (this.textures.exists("lose-hero")) {
      // HAMSTER (2026-11-22: "vẽ pop-up thua… cùng theme hamster"): THẺ KEM viền caramel ôm cả popup
      // (tiêu đề trên RUY BĂNG đỏ cam, chú hamster mệt bên hàng ô đầy, mô tả, các nút).
      const cardW = Math.min(GAME_W - 36, 350), cardTop = heroCY - 140, cardBot = heroCY + 290;
      const card = this.add.graphics().setDepth(400);
      card.fillStyle(0x8a4f1f, 1).fillRoundedRect(cx - cardW / 2, cardTop + 6, cardW, cardBot - cardTop, 26);
      card.fillStyle(0xfff3dc, 1).fillRoundedRect(cx - cardW / 2, cardTop, cardW, cardBot - cardTop, 26);
      card.lineStyle(5, 0xd08a3c, 1).strokeRoundedRect(cx - cardW / 2 + 2.5, cardTop + 2.5, cardW - 5, cardBot - cardTop - 5, 24);
      card.fillStyle(0xf6dfb6, 1).fillEllipse(cx, heroCY + 92, cardW * 0.8, 26); // bóng dưới chân hamster
      card.setScale(0.9).setAlpha(0);
      this.tweens.add({ targets: card, alpha: 1, scale: 1, duration: 260, ease: "Back.out" });
      const rib = this.drawRibbon(cx, cardTop + 4, Math.min(cardW - 40, 280), 54, 0xe8643a, 0xa63a1c).setDepth(401);
      const title = this.add.text(cx, cardTop + 2, tr("queueFull"), {
        fontFamily: '"Lilita One", Arial, sans-serif', fontSize: "30px", color: "#ffffff", stroke: "#8a2c12", strokeThickness: 7,
      }).setOrigin(0.5).setDepth(402);
      objs.push(card, rib);
      const hero = this.add.image(cx, heroCY + 6, "lose-hero").setDepth(401);
      const ts = 190 / Math.max(hero.width, hero.height);
      hero.setScale(ts * 0.4);
      this.tweens.add({ targets: hero, scaleX: ts, scaleY: ts, duration: 360, ease: "Back.out" });
      heroBottom = heroCY + 6 + (hero.height * ts) / 2;
      objs.push(title, hero);
    } else if (this.textures.exists("out-of-space")) {
      const hero = this.add.image(cx, heroCY, "out-of-space").setDepth(401);
      const ts = imgSize / hero.width;
      hero.setScale(ts * 0.4);
      this.tweens.add({ targets: hero, scaleX: ts, scaleY: ts, duration: 360, ease: "Back.out" });
      heroBottom = heroCY + (hero.height * ts) / 2;
      objs.push(hero);
    } else {
      objs.push(
        this.add
          .text(cx, heroCY, tr("queueFull"), {
            fontFamily: "Arial, sans-serif",
            fontStyle: "bold",
            fontSize: "23px",
            color: "#ffd0c4",
          })
          .setOrigin(0.5)
          .setDepth(401)
      );
      heroBottom = heroCY + 20;
    }

    // Glossy button helper (shared src/game/ui.ts) — gradient body, sheen, drop shadow,
    // tap bounce, and an optional coin price pill. `sub`/`coin` add the "PLAY ON / 900 🪙"
    // look; omit them for a plain label.
    const mkBtn = (
      bx: number,
      by: number,
      bw: number,
      bh: number,
      label: string,
      fill: number,
      stroke: number,
      onClick: () => void,
      enabled = true,
      sub?: string,
      coin?: boolean
    ) => {
      for (const o of tileButton(this, {
        x: bx, y: by, w: bw, h: bh, label, fill, dark: stroke,
        onClick, enabled, depth: 402, sub, coin,
      })) objs.push(o);
    };

    const closeAll = () => objs.forEach((o) => o.destroy());

    // REVIVE (user 2026-08-01): pay gold and ADD ONE empty waiting bay — do NOT clear the
    // whole row anymore. The fresh empty bay lets a queue car flow in (slam auto-fills bays),
    // which breaks the deadlock. No 6-bay cap here: revive is a paid escape hatch.
    const revive = () => {
      if (this.gold < REVIVE_COST) return;
      this.addGold(-REVIVE_COST);
      this.lost = false;
      this.reviveCount += 1; // lượt này chưa kết thúc — dòng kết quả sau sẽ mang số này
      closeAll();
      this.slotCount += 1;
      this.slots.push(null);
      this.layoutSlots();
      if (this.slotWarnActive) this.stopSlotWarning(); // fresh empty bay clears the "full" warning
      this.flashNewSlot(this.slotCount - 1); // call out the brand-new bay
      if (pending) this.parkChest(pending); // (classic/tray only) the overflow car goes into the new bay
      platform.gameplayStart(); // same attempt continues — play is live again
    };

    // Say what Revive does before asking for 900 Coin. It adds ONE waiting bay and leaves
    // the board untouched; a big green button on a jammed screen otherwise reads as "clear
    // the jam", and the player pays expecting a rescue they don't get (user 2026-08-08).
    objs.push(
      this.add
        .text(cx, heroBottom + 18, tr("reviveDesc"), {
          fontFamily: "Arial, sans-serif", fontSize: "13px", color: this.textures.exists("lose-hero") ? "#7a4a22" : "#e6d6c6", align: "center",
          wordWrap: { width: GAME_W - 90 },
        })
        .setOrigin(0.5)
        .setDepth(401),
    );

    // Revive button (green, big) with a coin price pill. Greyed out with a hint if the
    // player can't pay.
    const btnW = Math.min(GAME_W - 70, 280);
    const reviveY = heroBottom + 66; // was +40 — room for the line above
    mkBtn(
      cx,
      reviveY,
      btnW,
      68,
      canAfford ? "REVIVE" : trf("reviveNeed", { n: REVIVE_COST }),
      0x35b04a,
      0x1f7d33,
      revive,
      canAfford,
      canAfford ? String(REVIVE_COST) : undefined,
      canAfford
    );

    // Secondary row: replay this level | back to Home.
    const gap = 14;
    const bw = (btnW - gap) / 2;
    const by = reviveY + 70;
    // A failed attempt costs ONE heart the moment the player gives up on it — retry or
    // walk away, same price (user 2026-08-02). Revive is the paid escape and is free of
    // hearts, so the deduction lives here on the two "attempt over" buttons. Both confirm
    // first and name the price, so the charge is never a surprise (user 2026-08-02) — and
    // cancelling drops the player back on this screen with Revive still on offer.
    // THỬ THÁCH HẰNG NGÀY MIỄN TIM HOÀN TOÀN (user 2026-08-15). Kể cả thua: mỗi ngày chỉ có
    // một bàn, và bậc đã tiêu ngay lúc vào — giới hạn nằm ở NGÀY, không nằm ở tim. Nên hai nút
    // dưới đây bỏ luôn hộp xác nhận, vì hỏi "có chịu mất 1 tim không" rồi lại không trừ thì
    // còn khó hiểu hơn là đi thẳng.
    const freeRun = dailyRunning();
    mkBtn(cx - gap / 2 - bw / 2, by, bw, 46, tr("replay"), 0xd98a2b, 0xa5610f, () => {
      if (freeRun) { closeAll(); this.startLevel(this.levelNum); return; }
      this.confirmHeartCost({
        title: tr("retryTitle"),
        body: tr("attemptCostBody"),
        cancelLabel: tr("cancel"),
        confirmLabel: tr("replay"),
        onConfirm: () => {
          const left = spendLife();
          closeAll();
          // Last heart gone — unless the host opens a free-play window (canEnterLevel
          // grants it), in which case play carries straight on instead of hitting a wall.
          if (left <= 0 && !canEnterLevel()) { this.showOutOfHearts(); return; }
          this.startLevel(this.levelNum);
        },
      });
    });
    mkBtn(cx + gap / 2 + bw / 2, by, bw, 46, tr("home"), 0x6d7b8a, 0x49525d, () => {
      if (freeRun) { closeAll(); this.scene.start("select"); return; }
      this.confirmHeartCost({
        title: tr("quitTitle"),
        body: tr("attemptCostBody"),
        cancelLabel: tr("cancel"),
        confirmLabel: tr("quitLeave"),
        onConfirm: () => {
          spendLife();
          closeAll();
          this.scene.start("select");
        },
      });
    });
  }

  // ---- Win ------------------------------------------------------------

  private win() {
    if (this.won) return;
    if (this.tutStep > 0) { this.clearTutHint(); this.tutStep = 0; } // tutorial dở dang (vd xe không quay về) → dọn khi thắng
    this.won = true;
    // Phải hỏi TRƯỚC khi đóng dấu: dailyNoteWin() ghi "bậc này đã thắng", nên hỏi sau thì lần
    // nào cũng ra false và thưởng x3 không bao giờ chạy.
    const dailyFirstWin = dailyRunning() && !dailyDone();
    dailyNoteWin(); // ván thử thách thắng → chip trên huy hiệu thành ✓
    this.emitPlayLog("win");
    const next = this.levelNum + 1;
    // Gold is granted only the FIRST time a level is cleared (no replay farming).
    const firstClear = this.claimFirstClearReward(this.levelNum);
    // Mọi ván thắng +WIN_GOLD (video mẫu). KHÔNG cộng ví ngay — màn thắng bay đàn xu từ
    // "+40" lên pill ví rồi mới cộng (showWinModal.applyReward; user 2026-08-01).
    // THẮNG THỬ THÁCH ĂN GẤP 3 (user 2026-08-15). Chỉ tính LẦN THẮNG ĐẦU của bậc đó: trong
    // cùng một ngày người chơi vào lại được thoải mái (miễn tim), nên nếu lần nào thắng cũng x3
    // thì chỉ việc thắng đi thắng lại một bàn là in tiền. Thắng lại vẫn được thưởng thường.
    const reward = dailyFirstWin ? WIN_GOLD * 3 : WIN_GOLD;
    // ⚠ THẮNG THỬ THÁCH KHÔNG ĐỘNG VÀO TIẾN ĐỘ GAME CHÍNH (user 2026-08-15 hỏi đúng chỗ này).
    // Bàn thử thách là một level bình thường bị mượn — L511 chẳng hạn. Nếu vẫn chạy hai dòng
    // dưới thì thắng nó sẽ MỞ KHOÁ tới L512 và Ô LEVEL ở Home nhảy sang "LEVEL 512", tức người
    // chơi đang ở L25 tự nhiên được tặng 487 level. Thử thách là chế độ RIÊNG, tiến độ của nó
    // nằm ở pf_daily_idx.
    // Mốc neo của thanh "sắp mở khoá" ở màn thắng: CHÍNH LEVEL VỪA THẮNG → level kế.
    //
    // ⚠ ĐỪNG đổi lại sang pf_progress. Bản đầu tôi neo vào tiến độ đã lưu, và nó hỏng ở cả hai
    // đầu (user 2026-08-19 gặp lần lượt cả hai): người đang ở mốc 21 mà thắng lại L1 thì thanh
    // vẽ trạng thái của mốc 21 — đầy 5 ô kèm "MỞ Ở LEVEL SAU!"; chặn lại bằng "chỉ vẽ khi tiến
    // độ tăng" thì thắng L1 chẳng thấy thanh đâu nữa. Neo vào level đang chơi thì thắng L1 luôn
    // ra 1/5 tới mốc Add, đúng cái người chơi nhìn thấy trước mặt.
    let prog: { before: number; after: number } | null = null;
    if (!dailyRunning()) {
      this.unlockProgress(next); // record on the picker that this level is beaten
      prog = { before: this.levelNum, after: next };
      // Ô LEVEL ở Home đọc pf_current — thắng xong phải trỏ NGAY sang level kế, kẻo về Home
      // vẫn thấy level vừa thắng (pf_current chỉ được ghi lúc BẮT ĐẦU chơi; user 2026-08-03).
      try { platform.storage.setItem("pf_current", String(next)); } catch { /* storage unavailable */ }
    }

    // Lucky Clover event: award clovers + auto-grant any milestone rewards reached.
    // Unlocks after Level 10; every win from then on collects clovers (2 for a clean
    // first-try clear, else 1). isEventUnlocked() reads the progress we just saved.
    let cloverAward: ReturnType<typeof awardClovers> | undefined;
    if (this.levelNum >= EVENT_UNLOCK_LEVEL && isEventUnlocked() && !isEventComplete()) {
      cloverAward = awardClovers(cloversForWin(firstClear, this.failedThisAttempt));
      for (const m of cloverAward.granted) this.grantEventReward(m.reward);
    }
    // Hold a beat on the cleared board, then the WIN SCREEN (redesign theo video mẫu
    // IMG_6489 — hero là animation slime nhảy lên xe LẶP ngay trong màn thắng).
    this.time.delayedCall(350, () => this.showWinModal(reward, cloverAward, prog));
  }

  // ---- WIN SCREEN (redesign theo video mẫu Manythings/IMG_6489, user 2026-08-01) ----
  // Nền TỐI phủ kín board+khung; HERO = animation LẶP: slime mặt cười chạy tới, nhún lấy
  // đà, nhảy vòng cung lên nóc xe rồi chui vào (thay con ong của video); sao lấp lánh;
  // banner LEVEL COMPLETE!; XU VÀNG toả tia + "+N" (art thật: public/art/coin.png — chưa
  // có thì placeholder makeCoinTexture); khối sự kiện Cỏ May Mắn nền tím; nút CLAIM xanh.
  // Tap bất kỳ đâu (hoặc CLAIM) → vào thẳng level tiếp theo như cũ.
  /** Màu hamster cho popup: các màu khối của level (bỏ trùng), thiếu thì vài màu tươi. */
  private popupColors(): number[] {
    const cols = [...new Set(this.level.chests.map((c) => c.color).filter((c) => c >= 0 && c < COLORS.length))];
    return cols.length ? cols : [1, 0, 3, 5];
  }

  /** Hamster đội mẩu bánh đi NGANG (khung 8-11 của sheet) cho popup / chuyển cảnh. */
  private popupHamster(color: number, H: number, x: number, y: number, faceRight: boolean): Phaser.GameObjects.Container {
    const sheet = hamsterSheet(this, color);
    const ak = `${sheet}-side`;
    if (!this.anims.exists(ak)) this.anims.create({ key: ak, frames: this.anims.generateFrameNumbers(sheet, { start: 8, end: 11 }), frameRate: 11, repeat: -1 });
    const body = this.add.sprite(0, 0, sheet, 8).setOrigin(0.5, 0.92).setFlipX(!faceRight);
    body.setScale(H / body.height);
    body.play(ak);
    const crumb = this.add.image(0, -H * 0.76, "ham-crumb").setOrigin(0.5, 0.86).setTint(COLORS[color] ?? 0xffffff);
    crumb.setScale((H * 0.46) / crumb.width);
    this.tweens.add({ targets: crumb, y: -H * 0.76 - 2, duration: 140, yoyo: true, repeat: -1, ease: "Sine.inOut" });
    return this.add.container(x, y, [body, crumb]);
  }

  /** Ruy băng tiêu đề kiểu bánh: thân cam caramel, hai đuôi gấp sẫm phía sau. */
  private drawRibbon(cx: number, cy: number, w: number, h: number, fill = 0xf59b2a, dark = 0xb8600f): Phaser.GameObjects.Graphics {
    const g = this.add.graphics();
    const tw = h * 0.9, td = h * 0.32; // đuôi: rộng, tụt xuống
    for (const sgn of [-1, 1]) {
      const ex = cx + sgn * (w / 2 - 6);
      const ox = ex + sgn * tw;
      g.fillStyle(dark, 1);
      g.fillPoints([
        { x: ex, y: cy - h / 2 + td }, { x: ox, y: cy - h / 2 + td }, { x: ox - sgn * h * 0.32, y: cy + td / 2 },
        { x: ox, y: cy + h / 2 + td }, { x: ex, y: cy + h / 2 + td },
      ], true);
      g.fillStyle(0x7a3d08, 1); // nếp gấp
      g.fillTriangle(ex, cy + h / 2, ex, cy + h / 2 + td, ex - sgn * td, cy + h / 2);
    }
    g.fillStyle(dark, 1).fillRoundedRect(cx - w / 2, cy - h / 2 + 4, w, h, 12);
    g.fillStyle(fill, 1).fillRoundedRect(cx - w / 2, cy - h / 2, w, h, 12);
    g.fillStyle(0xffffff, 0.22).fillRoundedRect(cx - w / 2 + 8, cy - h / 2 + 5, w - 16, h * 0.36, 8);
    return g;
  }

  private showWinModal(
    reward: number,
    cloverAward: ReturnType<typeof awardClovers> | undefined,
    prog: { before: number; after: number } | null
  ) {
    Audio.victory(); // fanfare chúc mừng (jingle nguyên bản — an toàn bản quyền)
    // Play is over — tell the host before the modal, so this is a legal ad moment.
    platform.gameplayStop();
    platform.happytime(); // confetti on the host page; their docs say big moments only
    const cx = GAME_W / 2;
    const cy = GAME_H / 2;
    const objs: Phaser.GameObjects.GameObject[] = [];
    const timers: Phaser.Time.TimerEvent[] = [];
    let closed = false;
    const nextLevel = this.levelNum + 1;
    // Ví chỉ được cộng SAU màn bay xu (hoặc ngay khi đóng sớm) — đúng một lần.
    let goldTextObj: Phaser.GameObjects.Text | null = null;
    let walletIcon: Phaser.GameObjects.Image | null = null;
    let walletBase = 1;
    let rewardApplied = false;
    const setWallet = (n: number) => goldTextObj?.setText((walletIcon ? "" : "🪙 ") + n);
    const applyReward = () => {
      if (rewardApplied) return;
      rewardApplied = true;
      this.addGold(reward);
      setWallet(this.gold);
    };
    // FLOW (user 2026-08-14: "hiển thị lại nút Claim, luồng như cũ"): thắng → bấm CLAIM → xu
    // bay vào ví → chuyển cảnh → level kế. Bản 2026-08-13 bỏ cú bấm này và tự cộng thưởng;
    // giờ trả lại như cũ.
    // ⚠ CHỈ trả lại cú bấm CLAIM. Việc "từ L10 trở lên bị đá về Home" cũng bỏ cùng ngày hôm đó
    // nhưng user KHÔNG yêu cầu khôi phục, nên `finishAndGo` vẫn đi thẳng sang level kế.
    let claiming = false;
    const finishAndGo = () => {
      if (closed) return;
      closed = true;
      applyReward(); // bảo hiểm — bình thường xu cuối đã cộng rồi
      for (const t of timers) t.remove();
      for (const o of objs) { this.tweens.killTweensOf(o); o.destroy(); }
      // VỀ HOME sau mỗi ván thắng, kể từ khi người chơi qua L20 (user 2026-08-15) — để họ
      // nhìn thấy huy hiệu Thử Thách, vốn chỉ nằm ở Home. Ván thử thách cũng luôn về Home,
      // vì đi thẳng sang "level kế" của nó là rơi vào một bàn thường không liên quan.
      //
      // ⚠ ĐÂY LÀ ĐI NGƯỢC ed17689. Hôm đó bỏ đúng luật này (từ L10 bị đá về Home) vì "mỗi ván
      // thắng tốn một màn hình và hai cú chạm, đúng vào lúc người chơi dễ bỏ nhất". Giờ đưa
      // lại có lý do mới, nhưng CÁI GIÁ CŨ VẪN CÒN — nếu conversion tụt sau bản này thì đây là
      // chỗ nhìn đầu tiên, và cách gỡ là đưa huy hiệu vào màn thắng chứ không bắt về Home.
      const backHome = dailyRunning() || this.readProgress() > 20;
      if (!backHome && nextLevel <= LEVEL_COUNT) this.startLevel(nextLevel);
      else this.scene.start("select");
    };
    const claim = () => {
      if (closed || claiming) return;
      claiming = true;
      // xu bay xong → màn CHUYỂN CẢNH: đoàn xe chạy ngang + slime rượt theo nhảy tót lên
      // + "Loading..." (mặc định ~2s — level build đồng bộ nên có sẵn ngay) → sang màn.
      flyCoins(() => {
        const t = this.time.delayedCall(150, playTransition);
        timers.push(t);
      });
    };
    // ---- CHUYỂN CẢNH sau CLAIM (user 2026-08-01, bản 2: XE ĐỨNG GIỮA — không trôi ngang;
    // slime chạy vào từ hai mép, nhảy tót lên; Loading 3.5s rồi sang màn) ----
    const playTransition = () => {
      if (closed) return;
      // phủ tối đè lên toàn bộ modal
      const tCover = this.add
        .rectangle(cx, cy, GAME_W + 240, GAME_H + 240, 0x2a170b, 1)
        .setDepth(500)
        .setInteractive(); // nuốt tap trong lúc chuyển cảnh
      objs.push(tCover);
      const stageY = GAME_H * 0.42;
      // HAMSTER (2026-11-22): chú hamster nâng miếng bánh đứng giữa, cả đoàn đội bánh chạy ngang
      // dưới chân — thay xe + slime.
      const tGlow = this.add.ellipse(cx, stageY + 104, 260, 54, 0xf5b52a, 0.25).setDepth(501);
      objs.push(tGlow);
      this.tweens.add({ targets: tGlow, scaleX: 1.1, alpha: 0.35, duration: 900, yoyo: true, repeat: -1, ease: "Sine.inOut" });
      const heroKey = this.textures.exists("car-complete") ? "car-complete" : "ham-house";
      const tHero = this.add.image(cx, stageY, heroKey).setDepth(502);
      const th = 190 / Math.max(tHero.width, tHero.height);
      tHero.setScale(th);
      objs.push(tHero);
      this.tweens.add({ targets: tHero, y: stageY - 8, duration: 620, yoyo: true, repeat: -1, ease: "Sine.inOut" });
      const tCols = this.popupColors();
      for (let k = 0; k < 6; k++) {
        this.time.delayedCall(k * 230, () => {
          if (closed) return;
          const ham = this.popupHamster(tCols[k % tCols.length], 40, -30, stageY + 130, true).setDepth(503);
          objs.push(ham);
          this.tweens.add({ targets: ham, x: GAME_W + 40, duration: 1700, ease: "Linear", onComplete: () => ham.destroy() });
        });
      }
      // Loading... với dấu chấm nhảy
      const loadTx = this.add
        .text(cx, GAME_H - 64, tr("loading"), { fontFamily: '"Lilita One", "Arial Black", Arial, sans-serif', fontSize: "20px", color: "#e8e0c8" })
        .setOrigin(0.5)
        .setDepth(502);
      objs.push(loadTx);
      let dots = 0;
      timers.push(
        this.time.addEvent({
          delay: 320,
          loop: true,
          callback: () => { dots = (dots + 1) % 4; loadTx.setText(tr("loading") + ".".repeat(dots)); },
        })
      );
      // ~1.5s rồi sang màn (user 2026-08-02: chuyển level nhanh hơn; level build đồng bộ nên
      // đây thuần là màn ngắm slime — sau này load level nặng sẽ chạy theo tiến độ thực).
      timers.push(this.time.delayedCall(TRANSITION_MS, finishAndGo));
    };

    // nền: LEVEL đang chơi chỉ còn THẤP THOÁNG sau lớp phủ tối 97% (user 2026-08-01
    // "giảm sâu hơn nhiều nữa" — 0.92 vẫn còn rõ quá)
    // nền NÂU ẤM (theme hamster) thay nền đen xanh — level chỉ còn thấp thoáng phía sau
    const cover = this.add.graphics().setDepth(399);
    cover.fillGradientStyle(0x5a3416, 0x5a3416, 0x1e1008, 0x1e1008, 0.97);
    cover.fillRect(cx - (GAME_W + 240) / 2, cy - (GAME_H + 240) / 2, GAME_W + 240, GAME_H + 240);
    objs.push(cover);
    const dim = this.add.rectangle(cx, cy, GAME_W + 240, GAME_H + 240, 0x000000, 0.001).setDepth(400).setInteractive();
    dim.on("pointerdown", claim);
    objs.push(dim);

    // ví vàng góc trên-trái (pill trắng như video) — icon = XU SAO (star.png, user 2026-08-01)
    const goldPill = this.add.graphics().setDepth(401);
    goldPill.fillStyle(0xffffff, 0.92);
    goldPill.fillRoundedRect(16, 18, 112, 34, 17);
    objs.push(goldPill);
    if (this.textures.exists("star-icon")) {
      walletIcon = this.add.image(36, 35, "star-icon").setDepth(402);
      walletBase = 28 / Math.max(walletIcon.width, walletIcon.height);
      walletIcon.setScale(walletBase);
      objs.push(walletIcon);
      goldTextObj = this.add
        .text(52, 35, `${this.gold}`, { fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "16px", color: "#5a4a1a" })
        .setOrigin(0, 0.5)
        .setDepth(402);
      objs.push(goldTextObj);
    } else {
      goldTextObj = this.add
        .text(34, 35, `🪙 ${this.gold}`, { fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "16px", color: "#5a4a1a" })
        .setOrigin(0, 0.5)
        .setDepth(402);
      objs.push(goldTextObj);
    }

    // ---- HERO (HAMSTER — user 2026-11-22: "vẽ các pop-up khi thắng, khi thua, bỏ các xe đi; cùng
    // theme hamster nhặt bánh về"): NHÀ BÁNH MÌ giữa sân, hamster đủ màu của level đội mẩu bánh chạy
    // vào từ hai bên rồi nhảy tót vào cửa — nhà nhún mỗi lần một chú về. Thay cảnh slime nhảy lên xe.
    const heroCY = cy - 150;
    const groundY = heroCY + 70;
    const glow = this.add.ellipse(cx, groundY - 4, 330, 64, 0xf5b52a, 0.26).setDepth(401);
    objs.push(glow);
    this.tweens.add({ targets: glow, scaleX: 1.12, alpha: 0.38, duration: 900, yoyo: true, repeat: -1, ease: "Sine.inOut" });
    const house = this.add.image(cx, groundY + 6, "ham-house").setOrigin(0.5, 1).setDepth(403);
    const hs = 200 / house.width;
    house.setScale(hs * 0.3);
    this.tweens.add({ targets: house, scaleX: hs, scaleY: hs, duration: 420, ease: "Back.out" });
    objs.push(house);
    const homeCols = this.popupColors();
    // lấp lánh quanh nhà
    timers.push(
      this.time.addEvent({
        delay: 260,
        loop: true,
        callback: () => {
          if (closed) return;
          const star = this.add
            .text(cx + (Math.random() * 300 - 150), heroCY + (Math.random() * 150 - 100), "✦", { fontSize: `${10 + Math.random() * 12}px`, color: "#ffe9a0" })
            .setOrigin(0.5)
            .setDepth(402)
            .setAlpha(0);
          objs.push(star);
          this.tweens.add({ targets: star, alpha: 1, scale: 1.25, duration: 240, yoyo: true, ease: "Sine.inOut", onComplete: () => star.destroy() });
        },
      })
    );
    let heroTick = 0;
    const spawnHeroHam = () => {
      if (closed) return;
      const k = heroTick++;
      const fromLeft = k % 2 === 0;
      const ham = this.popupHamster(homeCols[k % homeCols.length], 50, fromLeft ? -40 : GAME_W + 40, groundY, fromLeft);
      ham.setDepth(404);
      objs.push(ham);
      const doorX = cx + (fromLeft ? -16 : 16);
      this.tweens.add({
        targets: ham, x: doorX, duration: 1250, ease: "Linear",
        onComplete: () => {
          if (closed) return;
          // nhảy tót vào cửa: bật lên rồi thu nhỏ biến vào trong
          this.tweens.add({ targets: ham, y: groundY - 26, duration: 150, ease: "Quad.out", yoyo: true });
          this.tweens.add({
            targets: ham, x: cx, scale: 0.25, alpha: 0, duration: 300, delay: 120, ease: "Quad.in",
            onComplete: () => {
              this.tweens.killTweensOf(ham);
              ham.destroy();
              if (closed) return;
              Audio.homeIn();
              this.tweens.add({ targets: house, scaleX: hs * 1.07, scaleY: hs * 0.94, duration: 90, yoyo: true, ease: "Quad.out" });
            },
          });
        },
      });
    };
    spawnHeroHam();
    timers.push(this.time.addEvent({ delay: 650, loop: true, callback: spawnHeroHam }));

    // ---- banner LEVEL COMPLETE! — pill VÀNG GOLD bóng như ảnh mẫu (2026-08-01):
    // nền vàng + vệt sáng nửa trên giả gloss + viền hổ phách.
    const bw = Math.min(GAME_W - 56, 330);
    const bannerY = cy - 32;
    // HAMSTER (2026-11-22): RUY BĂNG caramel hai đuôi gấp thay pill vàng.
    const banner = this.drawRibbon(cx, bannerY, bw - 50, 58).setDepth(402);
    banner.setAlpha(0);
    objs.push(banner);
    const bText = this.add
      .text(cx, bannerY - 1, tr("levelComplete"), { fontFamily: '"Lilita One", "Arial Black", Arial, sans-serif', fontSize: "28px", color: "#ffffff", stroke: "#8a4508", strokeThickness: 6 })
      .setOrigin(0.5)
      .setDepth(403)
      .setScale(0.2);
    objs.push(bText);
    this.tweens.add({ targets: banner, alpha: 1, duration: 260 });
    this.tweens.add({ targets: bText, scale: 1, duration: 380, ease: "Back.out" });

    // ---- XU VÀNG — LUÔN hiện như video; "+N" chỉ khi first-clear có thưởng.
    // Ánh sáng quanh xu làm lại (2026-08-01 user chê "chong chóng" cũ xấu): 16 NAN TIA
    // THON NHỌN (tam giác vót đầu, dài-ngắn xen kẽ, alpha nhẹ) + halo kép thở lệch pha.
    const coinY = cy + 98;
    {
      // Nan tia BỚT NHỌN (user 2026-08-01 "nhìn hơi ghê"): hình thang đầu bằng + nắp mờ
      // phía ngoài để tia TAN DẦN thay vì vót thành gai.
      const rays = this.add.graphics().setDepth(401);
      rays.setPosition(cx, coinY);
      for (let i = 0; i < 16; i++) {
        const a = (Math.PI * 2 * i) / 16;
        const inner = 72;
        const len = i % 2 === 0 ? 168 : 126; // dài-ngắn xen kẽ
        const halfW = i % 2 === 0 ? 0.085 : 0.06;
        const outW = halfW * 0.6; // đầu ngoài còn 60% bề rộng — hình thang, không nhọn
        const p = (ang: number, r: number) => [Math.cos(ang) * r, Math.sin(ang) * r] as const;
        const [x1, y1] = p(a - halfW, inner);
        const [x2, y2] = p(a + halfW, inner);
        const [x3, y3] = p(a + outW, len);
        const [x4, y4] = p(a - outW, len);
        rays.fillStyle(0xffe08a, i % 2 === 0 ? 0.13 : 0.09);
        rays.fillTriangle(x1, y1, x2, y2, x3, y3);
        rays.fillTriangle(x1, y1, x3, y3, x4, y4);
        // nắp mờ: nối tiếp một đoạn ngắn alpha thấp cho cảm giác tan dần
        const [x5, y5] = p(a + outW * 0.75, len + 26);
        const [x6, y6] = p(a - outW * 0.75, len + 26);
        rays.fillStyle(0xffe08a, 0.045);
        rays.fillTriangle(x4, y4, x3, y3, x5, y5);
        rays.fillTriangle(x4, y4, x5, y5, x6, y6);
      }
      objs.push(rays);
      this.tweens.add({ targets: rays, angle: 360, duration: 30000, repeat: -1 });
      const haloOut = this.add.circle(cx, coinY, 132, 0xf5c542, 0.11).setDepth(400);
      const haloMid = this.add.circle(cx, coinY, 100, 0xffd76a, 0.13).setDepth(400);
      const haloIn = this.add.circle(cx, coinY, 72, 0xffe090, 0.2).setDepth(401);
      objs.push(haloOut, haloMid, haloIn);
      this.tweens.add({ targets: haloOut, scale: 1.16, alpha: 0.17, duration: 1200, yoyo: true, repeat: -1, ease: "Sine.inOut" });
      this.tweens.add({ targets: haloMid, scale: 1.12, alpha: 0.2, duration: 1200, yoyo: true, repeat: -1, ease: "Sine.inOut", delay: 400 });
      this.tweens.add({ targets: haloIn, scale: 1.1, alpha: 0.3, duration: 1200, yoyo: true, repeat: -1, ease: "Sine.inOut", delay: 800 });
      const coin = this.add.image(cx, coinY, "coin-art").setDepth(402);
      const cs = 116 / Math.max(coin.width, coin.height);
      coin.setScale(cs * 0.2);
      this.tweens.add({ targets: coin, scaleX: cs, scaleY: cs, duration: 420, ease: "Back.out", delay: 160 });
      objs.push(coin);
      // "+40" LUÔN cạnh xu như ảnh mẫu (WIN_GOLD — mọi ván thắng đều nhận)
      objs.push(
        this.add
          .text(cx + 92, coinY + 46, `+${reward}`, { fontFamily: '"Lilita One", "Arial Black", Arial, sans-serif', fontSize: "40px", color: "#ffffff", stroke: "#7a5205", strokeThickness: 6 })
          .setOrigin(0.5)
          .setDepth(403)
      );
    }

    // ---- ĐÀN XU BAY (user 2026-08-01): CHỈ chạy khi bấm CLAIM — 7 xu sao bật ra từ chỗ
    // "+40" rồi bay lên pill ví; mỗi xu đáp = icon ví nảy + số đếm dần; xu cuối cộng thật
    // (applyReward) rồi gọi onDone → chờ 1s → finishAndGo.
    const flyCoins = (onDone: () => void) => {
      const NC = 13; // đàn đông hơn (user 2026-08-01)
      const fromX = cx + 92, fromY = coinY + 46;
      const oldGold = this.gold;
      if (closed || !this.textures.exists("star-icon")) { applyReward(); onDone(); return; }
      for (let k = 0; k < NC; k++) {
        const c = this.add
          .image(fromX + (Math.random() * 44 - 22), fromY + (Math.random() * 28 - 14), "star-icon")
          .setDepth(405)
          .setAlpha(0);
        const cs = 24 / Math.max(c.width, c.height);
        c.setScale(cs * 0.1);
        objs.push(c);
        this.tweens.add({
          targets: c, alpha: 1, scaleX: cs, scaleY: cs, duration: 150, delay: k * 70, ease: "Back.out",
          onComplete: () => {
            if (closed) { c.destroy(); return; }
            this.tweens.add({
              targets: c, x: 36, y: 35, scaleX: cs * 0.8, scaleY: cs * 0.8, duration: 430, ease: "Cubic.in",
              onComplete: () => {
                c.destroy();
                if (closed) return;
                Audio.coin(); // clink kim loại, cùng cao độ mọi xu
                if (walletIcon) {
                  this.tweens.killTweensOf(walletIcon);
                  walletIcon.setScale(walletBase);
                  this.tweens.add({ targets: walletIcon, scale: walletBase * 1.28, duration: 80, yoyo: true, ease: "Quad.out" });
                }
                if (k + 1 >= NC) { applyReward(); onDone(); }
                else setWallet(oldGold + Math.round((reward * (k + 1)) / NC));
              },
            });
          },
        });
      }
    };

    // ---- khối tiến độ: panel Cỏ May Mắn (tím) + thanh SẮP MỞ KHOÁ (xanh đêm) ----
    // Hai panel xếp chồng, đo chiều cao TRƯỚC rồi mới đặt, vì nút CLAIM nằm dưới cùng.
    const pw = Math.min(GAME_W - 60, 316);
    const STACK_GAP = 8;
    const un = prog ? nextUnlockAt(prog.after) : null; // null ở chế độ thử thách & khi hết mốc
    const lines: string[] = [];
    if (cloverAward) {
      lines.push(`+${cloverAward.gained} ${CLOVER_ICON}  ${EVENT_NAME}`);
      for (const m of cloverAward.granted) lines.push(`🎉 ${rewardLabel(m.reward)}`);
      const p = cloverAward.progress;
      if (!p.done && p.next) lines.push(`Còn ${p.remaining} ${CLOVER_ICON} → ${rewardLabel(p.next.reward)}`);
      else if (p.done) lines.push(`Hoàn thành sự kiện! 🏆`);
    }
    const cloverH = lines.length ? 26 + lines.length * 22 : 0;
    const unlockH = un ? 46 : 0;
    const stackH = cloverH + unlockH + (cloverH && unlockH ? STACK_GAP : 0);
    let py = cy + 186;
    // Màn 4:3 (iPad, GAME_H=768) không đủ chỗ cho CẢ hai panel: đẩy cả khối LÊN cho vừa,
    // thà chồng nhẹ lên mép dưới đồng xu còn hơn để nút CLAIM rơi khỏi màn hình.
    // ...nhưng không đẩy lên quá đồng xu (sàn coinY+64): trên màn 4:3 mà vừa trúng mốc Cỏ May
    // Mắt (panel 4 dòng) thì đằng nào cũng thiếu chỗ, thà để nút CLAIM sát mép dưới còn hơn
    // panel trèo lên che mất đồng xu.
    if (stackH) py = Math.max(coinY + 64, py - Math.max(0, py + stackH + 56 + 25 + 20 - GAME_H));
    let claimY = Math.min(stackH ? py + stackH + 56 : cy + 262, GAME_H - 32); // 2026-08-01: CLAIM hạ xuống thêm
    if (cloverH) {
      const panel = this.add.graphics().setDepth(401);
      panel.fillStyle(0x7a4a8c, 0.95); // tím mận ấm hơn
      panel.fillRoundedRect(cx - pw / 2, py, pw, cloverH, 16);
      panel.lineStyle(3, 0x8d7cc9, 1);
      panel.strokeRoundedRect(cx - pw / 2, py, pw, cloverH, 16);
      objs.push(panel);
      lines.forEach((msg, i) => {
        objs.push(
          this.add
            .text(cx, py + 22 + i * 22, msg, {
              fontFamily: "Arial, sans-serif",
              fontStyle: i === 0 ? "bold" : "normal",
              fontSize: i === 0 ? "16px" : "13px",
              color: "#ffffff",
            })
            .setOrigin(0.5)
            .setDepth(402)
        );
      });
    }

    // ---- THANH SẮP MỞ KHOÁ (game mẫu Marble Sort) ---------------------------
    // Nhãn "SẮP MỞ KHOÁ" + "còn N level" + thanh chia Ô THEO LEVEL: mỗi ô là một level phải
    // thắng. Ô mới được rót đầy ngay trước mắt người chơi — đó là toàn bộ lý do của tính năng
    // này, nên đừng vẽ tĩnh ở trạng thái cuối.
    if (un) {
      const sy = py + cloverH + (cloverH ? STACK_GAP : 0);
      const D = 401;
      const strip = this.add.graphics().setDepth(D);
      strip.fillStyle(0x6e3f1c, 0.96); // nâu bánh nướng (theme hamster) thay xanh đêm
      strip.fillRoundedRect(cx - pw / 2, sy, pw, unlockH, 15);
      strip.lineStyle(3, 0xb87a3e, 1);
      strip.strokeRoundedRect(cx - pw / 2, sy, pw, unlockH, 15);
      objs.push(strip);

      // ICON món sắp mở, KHÔNG có tên (user 2026-08-19: "k cần ghi mô tả đó là cái feature gì"
      // rồi "k có hình feature nào à để user biết là feature nào được mở"). Một cái hình đủ nhận
      // ra là booster nào / ô đá / socola mà không biến thanh thành một dòng chữ.
      // Mốc nào có caption thì icon nhỏ lại và nhích lên, chừa chỗ cho dòng chữ bên dưới.
      const capped = un.us.some((u) => u.caption);
      const icoS = capped ? 26 : 30;
      const icoY = sy + (capped ? 19 : 23);
      un.us.forEach((u, i) => {
        const ix = cx - pw / 2 + 26 + i * (icoS - 6);
        if (u.img && this.textures.exists(u.img)) {
          objs.push(this.add.image(ix, icoY, u.img).setDisplaySize(icoS, icoS).setDepth(D + 1 + i));
        } else {
          objs.push(
            this.add.text(ix, icoY, u.emoji ?? "🎁", { fontSize: `${icoS - 6}px` }).setOrigin(0.5).setDepth(D + 1 + i)
          );
        }
        if (u.caption) {
          objs.push(
            this.add
              .text(ix, sy + 37, u.caption, {
                fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "9px", color: "#ffd95e",
              })
              .setOrigin(0.5)
              .setDepth(D + 1 + i)
          );
        }
      });
      const bx = cx - pw / 2 + 26 + (un.us.length - 1) * (icoS - 6) + icoS / 2 + 8;
      const bxEnd = cx + pw / 2 - 16;
      objs.push(
        this.add
          .text(bx, sy + 15, tr(un.us.find((u) => u.labelKey)?.labelKey ?? "unlockNext"), {
            fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "9px", color: "#e8c08a",
          })
          .setOrigin(0, 0.5)
          .setLetterSpacing(0.6)
          .setDepth(D + 1)
      );
      // TỈ LỆ %, không phải "còn N level" (user 2026-08-19). Con số chạy cùng thanh trong lúc
      // tween, nên nó là cách đọc của chính thanh chứ không phải một nhãn rời.
      const pctTxt = this.add
        .text(bxEnd, sy + 15, "0%", {
          fontFamily: "Arial, sans-serif", fontStyle: "bold", fontSize: "13px", color: "#ffe2b0",
        })
        .setOrigin(1, 0.5)
        .setDepth(D + 1);
      objs.push(pctTxt);

      const bw2 = bxEnd - bx, by = sy + 30, bh = 10;
      const track = this.add.graphics().setDepth(D + 1);
      track.fillStyle(0x3a200c, 1);
      track.fillRoundedRect(bx, by, bw2, bh, bh / 2);
      objs.push(track);
      const fill = this.add.graphics().setDepth(D + 2);
      objs.push(fill);
      const drawFill = (f: number) => {
        if (closed) return; // modal đã đóng → graphics đã destroy, đụng vào là nổ
        const p = Math.round(Math.max(0, Math.min(1, f)) * 100);
        pctTxt.setText(`${p}%`).setColor(p >= 100 ? "#ffd95e" : "#b9bee6");
        fill.clear();
        if (f <= 0) return;
        const w = Math.max(bh, bw2 * Math.min(1, f));
        fill.fillStyle(0xf7b425, 1);
        fill.fillRoundedRect(bx, by, w, bh, bh / 2);
        fill.fillStyle(0xffd95e, 0.9); // gloss nửa trên, cùng tông với banner vàng
        fill.fillRoundedRect(bx + 2, by + 2, Math.max(1, w - 4), bh * 0.36, bh * 0.18);
      };
      // ⚠ Ở ĐÂY TỪNG CÓ vạch chia thanh thành từng ô = từng level. Bỏ đi cùng lúc với việc đổi
      // sang %: vạch là cách ĐẾM LEVEL, mà thanh giờ đọc bằng tỉ lệ.
      const f0 = (prog!.before - un.from) / un.span;
      const f1 = (prog!.after - un.from) / un.span;
      drawFill(f0);
      if (f1 > f0) {
        const px = { v: f0 };
        this.tweens.add({
          targets: px, v: f1, duration: 620, delay: 480, ease: "Cubic.out",
          onUpdate: () => drawFill(px.v),
          onComplete: () => {
            if (!closed && f1 >= 1) Audio.coin(); // thanh đầy = có đồ mới, đánh dấu bằng tiếng sẵn có
          },
        });
      }
    }

    // ---- nút CLAIM xanh — BÉ lại như ảnh mẫu (2026-08-01) ----
    const cbw = Math.min(GAME_W - 180, 190);
    // Nút này từng bị tạm ẩn 2026-08-13 ("user k cần claim thì tạm ẩn button Claim đi") và
    // thưởng tự cộng; user 2026-08-14 cho bật lại nguyên luồng cũ — phải bấm CLAIM mới nhận
    // xu và mới đi tiếp.
    const claimBtn = this.add.graphics().setDepth(402);
    claimBtn.fillStyle(0x35c04a, 1);
    claimBtn.fillRoundedRect(cx - cbw / 2, claimY - 25, cbw, 50, 24);
    claimBtn.fillStyle(0x5fd873, 0.8); // gloss nửa trên
    claimBtn.fillRoundedRect(cx - cbw / 2 + 4, claimY - 21, cbw - 8, 21, 10);
    claimBtn.lineStyle(3, 0x1f8a33, 1);
    claimBtn.strokeRoundedRect(cx - cbw / 2, claimY - 25, cbw, 50, 24);
    objs.push(claimBtn);
    const cText = this.add
      .text(cx, claimY, tr("claim"), { fontFamily: '"Lilita One", "Arial Black", Arial, sans-serif', fontSize: "22px", color: "#ffffff", stroke: "#187029", strokeThickness: 4 })
      .setOrigin(0.5)
      .setDepth(403);
    objs.push(cText);
    this.tweens.add({ targets: cText, scale: 1.08, duration: 620, yoyo: true, repeat: -1, ease: "Sine.inOut" });
    const hit = this.add.rectangle(cx, claimY, cbw, 50, 0xffffff, 0.001).setDepth(404).setInteractive({ useHandCursor: true });
    // Bấm CLAIM = nhận xu rồi đi tiếp: `claim` chạy đàn xu bay vào ví, xong mới sang chuyển
    // cảnh. Trong quãng 2026-08-13→14 nút này từng nối thẳng vào `finishAndGo` (bỏ qua hoạt
    // cảnh) vì thưởng đã tự cộng; giờ thưởng lại chờ cú bấm này nên phải là `claim`.
    hit.on("pointerdown", claim);
    objs.push(hit);
  }

  // Placeholder XU VÀNG (chưa có art thật public/art/coin.png): xu tròn vàng bóng, mặt
  // cười dập nổi. Khi user thả file thật vào public/art/coin.png thì create() tự dùng file.
  private makeCoinTexture() {
    const S = 128;
    const g = this.add.graphics();
    g.fillStyle(0xc8860a, 1);
    g.fillCircle(S / 2, S / 2, 60); // vành ngoài đậm
    g.fillStyle(0xffc93c, 1);
    g.fillCircle(S / 2, S / 2, 52); // thân xu
    g.fillStyle(0xffe066, 1);
    g.fillCircle(S / 2, S / 2, 40); // lòng sáng
    g.lineStyle(5, 0xd89b12, 1);
    g.strokeCircle(S / 2, S / 2, 40);
    g.fillStyle(0xa06a08, 1); // mặt cười dập nổi
    g.fillCircle(S / 2 - 13, S / 2 - 8, 5);
    g.fillCircle(S / 2 + 13, S / 2 - 8, 5);
    g.lineStyle(6, 0xa06a08, 1);
    g.beginPath();
    g.arc(S / 2, S / 2 + 4, 16, 0.25, Math.PI - 0.25);
    g.strokePath();
    g.fillStyle(0xffffff, 0.45); // vệt bóng glossy
    g.fillEllipse(S / 2 - 18, S / 2 - 26, 26, 12);
    g.generateTexture("coin-art", S, S);
    g.destroy();
  }

  // ---- Lucky Clover: grant a milestone reward -------------------------

  private grantEventReward(r: EventReward) {
    if (r.kind === "gold") this.addGold(r.amount);
    else if (r.kind === "booster") this.grantEventBooster(r.key);
    else {
      this.addGold(r.gold);
      this.grantEventBooster(r.key);
    }
  }

  // Add one of a booster to the player's stock AND unlock it (gift), so an event
  // reward is usable even before its normal unlock level is reached.
  private grantEventBooster(key: string) {
    this.boosterCounts[key] = (this.boosterCounts[key] ?? 0) + 1;
    this.saveBoosterCounts();
    try {
      const g = new Set((platform.storage.getItem("pf_boost_gifted") ?? "").split(",").filter(Boolean));
      g.add(key);
      platform.storage.setItem("pf_boost_gifted", [...g].join(","));
    } catch {
      /* storage unavailable */
    }
    this.drawBoosters();
  }
}
