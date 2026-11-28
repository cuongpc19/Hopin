// Tiny i18n for Hamster Feast — English (default) + Vietnamese.
// Usage: t("key") → current-language string; tf("key", {n: 5}) fills {n} templates.
// The choice persists in localStorage("pf_lang"); switch via the Settings modal.

import { platform } from "../platform";

export type Lang = "vi" | "en";

// Default language, in priority order:
//   0. a language the HOST locks the build to — nothing overrides it, not even a saved
//      choice (CrazyGames is English-only, user 2026-08-08)
//   1. what the player explicitly chose before (pf_lang)
//   2. what the host suggests, from the SDK locale or the browser
//   3. English (user 2026-08-08). Was Vietnamese from 2026-08-02 until then; flipped
//      because the audience is now global. Vietnamese is still complete and still wins
//      whenever the player picks it — this only decides the FIRST launch.
let lang: Lang = platform.forcedLang ?? platform.preferredLang() ?? "en";
if (!platform.forcedLang) {
  try {
    const saved = platform.storage.getItem("pf_lang");
    if (saved === "en" || saved === "vi") lang = saved;
  } catch {
    /* storage unavailable — stay on the default */
  }
  // ?lang=en|vi — ĐỔI VÀ GHI NHỚ. Hàng đổi ngôn ngữ trong Settings đang bị comment ("hidden for
  // submission"), nên không còn đường nào đổi từ trong game: máy nào trình duyệt tiếng Việt là
  // preferredLang() trả "vi" và người chơi kẹt luôn ở đó (user 2026-08-14 hỏi đúng chuyện này).
  // Cùng cái bẫy của cờ chỉ-dẫn và cờ tutorial — ẩn UI thì phải chừa một lối thoát.
  // Vẫn dưới forcedLang: bản CrazyGames khoá tiếng Anh, không tham số nào được phép cãi.
  try {
    const q = typeof location !== "undefined" ? new URLSearchParams(location.search).get("lang") : null;
    if (q === "en" || q === "vi") {
      lang = q;
      platform.storage.setItem("pf_lang", q);
    }
  } catch {
    /* no location / no storage — giữ nguyên */
  }
}

export function getLang(): Lang {
  return lang;
}

/**
 * The host learned the player's language after boot — CrazyGames' SDK init is
 * asynchronous, so its locale arrives later than this module's first evaluation.
 *
 * Only applies when the player has never chosen for themselves; an explicit pick
 * saved in pf_lang always wins. Text already drawn is not re-rendered, so call this
 * before building a screen (SplashScene does, while Home is still 3 seconds away).
 */
export function applyHostLang(l: Lang) {
  if (platform.forcedLang) return; // build is locked to one language
  try {
    if (platform.storage.getItem("pf_lang")) return; // player chose — leave them alone
  } catch {
    /* no storage — treat as "never chose" */
  }
  lang = l;
}

/** True when the build is locked to one language — the switcher hides itself. */
export function langLocked(): boolean {
  return platform.forcedLang != null;
}

export function setLang(l: Lang) {
  if (platform.forcedLang) return; // locked build — ignore, and don't persist a choice
  lang = l;
  try {
    platform.storage.setItem("pf_lang", l);
  } catch {
    /* ignore */
  }
}

// One entry per player-facing string. \n inside a value is a real line break
// (multi-line tutorial bubbles). Keep BOTH languages the same rough length so
// buttons/panels laid out for one fit the other.
const S: Record<string, { vi: string; en: string }> = {
  // ---- generic buttons ----
  cancel: { vi: "HUỶ", en: "CANCEL" },
  use: { vi: "DÙNG", en: "USE" },
  buy: { vi: "MUA", en: "BUY" },
  close: { vi: "Đóng", en: "Close" },
  closeCaps: { vi: "ĐÓNG", en: "CLOSE" },
  gotIt: { vi: "HIỂU RỒI!", en: "GOT IT!" },
  showMe: { vi: "XEM NGAY!", en: "SHOW ME!" },
  on: { vi: "BẬT", en: "ON" },
  off: { vi: "TẮT", en: "OFF" },
  home: { vi: "Home", en: "Home" },
  // Shown in Settings and opened in a new tab. CrazyGames require a game that collects
  // anything beyond their SDK events to say so IN GAME, not only on the submission form —
  // and this game sends level results to Firebase, so it qualifies.
  privacyBtn: { vi: "Chính sách bảo mật", en: "Privacy Policy" },
  replay: { vi: "Chơi lại", en: "Replay" },
  loading: { vi: "Loading", en: "Loading" },

  // ---- toasts ----
  needGold: { vi: "Cần {n} Coin", en: "Need {n} Coin" },
  purchased: { vi: "Đã mua {name}! Bấm để dùng.", en: "{name} purchased! Tap to use." },
  tapToBuy: { vi: "Bấm {name} để mua ({n} 🪙)", en: "Tap {name} to buy one ({n} 🪙)" },
  max6: { vi: "Tối đa 6 ô chờ", en: "Max 6 bays" },
  plusBay: { vi: "+1 ô chờ!", en: "+1 waiting bay!" },
  queueEmptyT: { vi: "Hàng khối trống rồi", en: "Queue is empty" },
  grabHint: { vi: "Bốc khối bất kỳ — nên chọn khối hàng dưới!", en: "Grab any block — a back-row one is best!" },
  grabPickTitle: { vi: "Chọn khối để bốc", en: "Pick a block to grab" },
  grabPickHint: { vi: "Xem được 5 hàng — bấm khối bạn cần", en: "All 5 rows — tap the block you need" },
  twinGrabAll: {
    vi: "Khối nối dây: cả nhóm phải ở 2 hàng đầu mới bốc cùng được",
    en: "Linked blocks: all must be in the first 2 rows to grab them together",
  },
  carSent: { vi: "Hamster xuất phát!", en: "Hamsters on the way!" },
  cancelled: { vi: "Đã huỷ", en: "Cancelled" },
  // Shuffle only REORDERS the queue now (it used to repaint the cars, which broke the
  // seats-per-colour invariant — see boosterRefresh). Wording follows the behaviour.
  reshuffled: { vi: "Đã xếp lại hàng khối!", en: "Queue reshuffled!" },
  noSlimes: { vi: "Hết bánh rồi", en: "No crumbs left" },
  waitCars: { vi: "Chờ các bạn hamster nhặt xong đã nhé!", en: "Wait for the hamsters to finish!" },
  slimesGone: { vi: "Mảng bánh đó không còn nữa", en: "Those crumbs are gone" },
  noColorSlimes: { vi: "Không còn mẩu bánh màu đó", en: "No crumbs of that color" },
  vipIncoming: { vi: "Hamster VIP đang tới!", en: "VIP hamster incoming!" },
  slotsLocked: { vi: "Các ô chờ đều đang khoá!", en: "All waiting slots are locked!" },

  // ---- magnet picker ----
  magnetTitle: { vi: "Magnet: chọn một mảng bánh", en: "Magnet: tap a crumb patch" },
  magnetHint: { vi: "Bấm một mẩu bánh trên tranh phóng to", en: "Tap any crumb on the zoomed picture" },
  magnetCount: { vi: "{n} mẩu bánh sẽ được hút về", en: "{n} crumb(s) will be pulled in" },

  // ---- booster buy modal ----
  buyTitle: { vi: "Mua {name}?", en: "Buy {name}?" },

  // ---- boosters (name / tutorial title / tutorial body) ----
  boost_add_label: { vi: "Add", en: "Add" },
  boost_hand_label: { vi: "Grab", en: "Grab" },
  boost_refresh_label: { vi: "Shuffle", en: "Shuffle" },
  boost_magnet_label: { vi: "Magnet", en: "Magnet" },
  boost_add_title: { vi: "Booster mới: Add!", en: "New Booster: Add!" },
  boost_hand_title: { vi: "Booster mới: Grab!", en: "New Booster: Grab!" },
  boost_refresh_title: { vi: "Booster mới: Shuffle!", en: "New Booster: Shuffle!" },
  boost_magnet_title: { vi: "Booster mới: Magnet!", en: "New Booster: Magnet!" },
  boost_add_desc: {
    vi: "Thêm 1 ô chờ — thêm 1 đội hamster đi nhặt cùng lúc.",
    en: "Adds an extra waiting bay, so one more hamster team can fetch at a time.",
  },
  boost_hand_desc: {
    vi: "Lấy NGAY một khối bất kỳ trong hàng — khỏi cần chờ tới lượt.",
    en: "Instantly bring up ANY block from the queue — skip the front-only rule.",
  },
  boost_refresh_desc: {
    vi: "Xếp lại thứ tự các khối trong hàng — dễ ra màu bạn đang cần.",
    en: "Reorders the queued blocks, bringing up a color you need.",
  },
  boost_magnet_desc: {
    vi: "Chạm một mẩu bánh, cả mảng liền cùng màu đó được hút về ngay.",
    en: "Tap a crumb and the whole connected patch of that color is pulled in.",
  },
  giftFree: { vi: "🎁 Tặng bạn {n} cái miễn phí!", en: "🎁 You got {n} free!" },
  // ---- quà đăng nhập hằng ngày (user 2026-11-24) ----
  loginTitle: { vi: "QUÀ MỖI NGÀY", en: "DAILY GIFT" },
  loginSub: { vi: "Mỗi ngày quay lại nhận quà — quà càng lúc càng to!", en: "Come back every day — the gifts keep growing!" },
  loginDay: { vi: "Ngày {n}", en: "Day {n}" },
  loginClaim: { vi: "NHẬN QUÀ", en: "CLAIM" },
  loginTomorrow2x: { vi: "Mai quay lại nhận GẤP ĐÔI nhé!", en: "Come back tomorrow for DOUBLE!" },
  loginTomorrow: { vi: "Mai quay lại nhận quà to hơn nhé!", en: "Come back tomorrow for a bigger gift!" },

  // ---- tutorials ----
  tutTapCarSlam: { vi: "Bấm khối — nó vào 1 Ô CHỜ\nrồi hamster ra nhặt bánh!", en: "Tap the block — it takes a\nwaiting slot & hamsters fetch crumbs!" },
  tutTapCar: { vi: "Bấm khối để\nhamster ra nhặt bánh!", en: "Tap a block to\nsend the hamsters!" },
  tutBayLocked: { vi: "Ô này bị KHOÁ khi\nđội hamster đang đi nhặt!", en: "This bay stays LOCKED\nwhile its team is out!" },
  tutCameBack: {
    vi: "Hết bánh nhặt được nên nó dừng!\nBấm để đi tiếp. KHÔNG chú nào\nnhặt được nữa là thua đó!",
    en: "Nothing left to reach, so it stopped!\nTap it to go again. If NO hamster\ncan move, you lose!",
  },
  tutTapParked: { vi: "Bấm khối đang chờ\nđể hamster đi tiếp!", en: "Tap the waiting block\nto send its hamsters again!" },
  tutTwinLaunch: { vi: "Bấm để cả nhóm khối\ncùng lên ô chờ!", en: "Tap to bring the whole\nlinked group up together!" },
  tutBooster: { vi: "Bấm booster này\nđể dùng thử!", en: "Tap this booster\nto use it!" },

  // ---- twin intro ----
  twinTitle: { vi: "Khối Nối Dây!", en: "Linked Blocks!" },
  twinDesc: {
    vi: "Các khối nối dây luôn đi CÙNG NHAU — cùng vào ô chờ, cùng rời đi. Bấm một khối là cả nhóm cùng lên, nên cần đủ ô chờ trống cho cả nhóm!",
    en: "Linked blocks always move TOGETHER — they take waiting slots and leave as one. Tap one and the whole group comes up, so keep enough free slots!",
  },

  // ---- daily challenge ----
  // Giữ NGUYÊN tiếng Anh ở cả hai ngôn ngữ, cùng nhóm với Level/Home/Revive/Coin — mấy chữ
  // game phổ thông người Việt vẫn đọc thẳng, dịch ra nghe lạ hơn là giữ.
  dailyTitle: { vi: "DAILY CHALLENGE", en: "DAILY CHALLENGE" },

  rockTitle: { vi: "Đá Cứng!", en: "Hard Rock!" },
  rockDesc: {
    vi: "Mấy tảng đá này KHÔNG nhặt được — hamster nào tới cũng phải chịu. Chúng còn CHẶN lối đi, nên mẩu bánh nào nấp sau đá thì phải dọn lối khác mà tới. Nhìn kỹ trước khi bấm nhé!",
    en: "These rocks can NEVER be collected — no hamster can take them. They also BLOCK the way in, so anything hiding behind one has to be reached another way. Look before you tap!",
  },

  // ---- choco intro (3 bước, bấm từng bước) ----
  chocoTitle: { vi: "Hộp Socola!", en: "Chocolate Box!" },
  chocoStep1: {
    vi: "Tấm socola này đang ĐÈ LÊN mấy mẩu bánh nằm dưới. Đập vỡ nó thì mới nhặt được.",
    en: "This chocolate slab is SITTING ON the crumbs underneath. Break it and they pop free.",
  },
  chocoStep2: {
    vi: "Con số trên mặt hộp là số mẩu bánh bạn còn phải nhặt. Nhặt được một mẩu hợp lệ thì số tụt một — về 0 là hộp vỡ ngay.",
    en: "The number on the box counts the crumbs you still owe it. Each one that counts knocks it down by one — at zero the box bursts.",
  },
  chocoStep3: {
    vi: "Dải ruy băng cho biết màu nào được tính: chỉ mẩu bánh ĐÚNG MÀU ruy băng mới trừ số. Nhặt màu khác thì hộp đứng yên.",
    en: "The ribbon says which colour counts: only crumbs MATCHING the ribbon knock the number down. Collect another colour and the box does not budge.",
  },
  chocoStep3Rainbow: {
    vi: "Dải ruy băng CẦU VỒNG nghĩa là màu nào cũng được tính — nhặt mẩu nào cũng trừ số.",
    en: "A RAINBOW ribbon means every colour counts — any crumb you collect knocks the number down.",
  },
  chocoNext: { vi: "TIẾP →", en: "NEXT →" },

  // ---- tier banner + Home tags ----
  hardLevel: { vi: "🔥 HARD LEVEL", en: "🔥 HARD LEVEL" },
  superHardLevel: { vi: "💀 SUPER HARD", en: "💀 SUPER HARD" },
  tagHard: { vi: "🔥 HARD", en: "🔥 HARD" },
  tagSuper: { vi: "💀 SUPER HARD", en: "💀 SUPER HARD" },

  // ---- board obstacle labels ----
  hardRockTile: { vi: "ĐÁ\nCỨNG", en: "HARD\nROCK" },
  woodTile: { vi: "GỖ", en: "WOOD" },

  // ---- win / lose ----
  levelComplete: { vi: "LEVEL COMPLETE!", en: "LEVEL COMPLETE!" },
  claim: { vi: "CLAIM", en: "CLAIM" },
  // Thanh "sắp mở khoá" ở màn thắng. Tên booster (Add/Grab/Shuffle/Magnet) và
  // "Lucky Clover" giữ TIẾNG ANH ở cả hai thứ tiếng như mọi chỗ khác trong game.
  unlockNext: { vi: "TÍNH NĂNG MỚI SẮP MỞ", en: "NEW FEATURE COMING UP" },
  unlockNextHard: { vi: "SẮP TỚI SUPER HARD", en: "SUPER HARD LEVEL" },
  queueFull: { vi: "HẾT CHỖ RỒI! 😵", en: "QUEUE FULL! 😵" },
  reviveBtn: { vi: "REVIVE   {n} 🪙", en: "REVIVE   {n} 🪙" },
  reviveNeed: { vi: "Cần {n} 🪙 để Revive", en: "Need {n} 🪙 to revive" },
  // What Revive ACTUALLY does — one extra bay, nothing is cleared. Without this line a big
  // green button on a jammed board reads as "undo the jam", and the player pays 300 Coin
  // expecting a rescue (user 2026-08-08).
  reviveDesc: { vi: "Thêm 1 ô chờ — bàn giữ nguyên", en: "Adds 1 more bay — board stays as it is" },
  // "|"-joined praise words for the rare big slime — split before use.
  niceWords: { vi: "Nice!|Great!|Wow!|Cool!", en: "Nice!|Great!|Wow!|Cool!" },
  // ---- confirm before walking out of a live level (costs a heart) ----
  quitTitle: { vi: "Về Home?", en: "Go Home?" },
  quitBody: { vi: "Bỏ dở level này sẽ mất 1", en: "Quitting this level costs 1" },
  quitStay: { vi: "Ở LẠI", en: "STAY" },
  quitLeave: { vi: "Về Home", en: "Leave" },
  retryTitle: { vi: "Chơi lại?", en: "Play again?" },
  // Shown on the lose screen, where the heart pays for the attempt just failed.
  attemptCostBody: { vi: "Ván thua này sẽ tính 1", en: "This failed attempt costs 1" },

  // ---- hearts (lives) ----
  heartsTitle: { vi: 'Tim của bạn', en: 'Your Hearts' },
  heartsOut: { vi: 'Hết tim rồi!', en: 'Out of Hearts!' },
  heartsFull: { vi: 'Tim đã đầy — chơi thoải mái!', en: 'Hearts are full — play on!' },
  heartsNext: { vi: 'Tim tiếp theo sau {t}', en: 'Next heart in {t}' },
  heartsFree: { vi: 'Chơi thả ga — còn {t}', en: 'Free play — {t} left' },
  heartsBuy1: { vi: 'Mua 1 tim — {n} Coin', en: 'Buy 1 heart — {n} Coin' },
  heartsBuyFull: { vi: 'Đầy 5 tim — {n} Coin', en: 'Refill 5 hearts — {n} Coin' },

  // ---- nhật ký chơi (chép log) ----
  logBtn: { vi: '📋 Nhật ký chơi', en: '📋 Play log' },
  logTitle: { vi: 'NHẬT KÝ CHƠI', en: 'PLAY LOG' },
  logDevice: { vi: 'Thiết bị này: {d}', en: 'This device: {d}' },
  logRuns: { vi: '{n} ván · thắng {w}', en: '{n} games · {w} won' },
  logNone: { vi: 'Chưa có ván nào được ghi.', en: 'No games recorded yet.' },
  logCopyAll: { vi: 'Chép tất cả', en: 'Copy all' },
  logAll: { vi: 'tất cả', en: 'all' },
  logClear: { vi: 'Xoá log', en: 'Clear log' },
  logClearConfirm: { vi: 'Bấm lần nữa để xoá hết', en: 'Tap again to erase' },
  logCleared: { vi: 'Đã xoá nhật ký.', en: 'Log cleared.' },
  logCopied: { vi: 'Đã chép {n} dòng ({what})', en: 'Copied {n} lines ({what})' },
  logCopyFail: { vi: 'Không chép được — thử trình duyệt khác', en: 'Copy failed — try another browser' },
  logEmpty: { vi: 'Không có dữ liệu để chép', en: 'Nothing to copy' },

  // ---- in-game settings ----
  settings: { vi: "CÀI ĐẶT", en: "SETTINGS" },
  sfx: { vi: "🔊 Âm thanh", en: "🔊 Sound FX" },
  guide: { vi: "🧭 Chỉ dẫn từng bước", en: "🧭 Step-by-step guide" },
  resetBtn: { vi: "🔄 Chơi lại từ đầu", en: "🔄 Restart from Level 1" },
  resetConfirm: { vi: "⚠ Xoá tiến trình? Bấm lần nữa", en: "⚠ Erase progress? Tap again" },
  levelsBtn: { vi: "🏠 Home", en: "🏠 Home" },
  language: { vi: "🌐 Ngôn ngữ: Tiếng Việt", en: "🌐 Language: English" },

  // ---- Home (level select) ----
  selSettings: { vi: "Cài đặt", en: "Settings" },
  selMode: { vi: "Chọn Level", en: "Level Select" },
  selModeSub: { vi: "Cách chọn Level để chơi", en: "How you choose which level to play" },
  seqTitle: { vi: "Tuần tự", en: "Sequential" },
  seqSub: { vi: "Theo thứ tự", en: "In order" },
  anyTitle: { vi: "Tuỳ chọn", en: "Any Level" },
  anySub: { vi: "Level bất kỳ", en: "Free pick" },
  jump: { vi: "Nhảy tới Level", en: "Jump to Level" },
  jumpSub: { vi: "Gõ số Level (1–{n}) để vào thẳng", en: "Type a number (1–{n}) to start there" },
  jumpPrompt: { vi: "Vào Level số mấy? (1–{n})", en: "Start at which level? (1–{n})" },
  jumpRange: { vi: "Nhập số từ 1 đến {n}", en: "Enter a number from 1 to {n}" },
  nextReward: { vi: "Tiếp: {r}", en: "Next: {r}" },
  enterLevel: { vi: "✏  Nhập số Level", en: "✏  Enter Level Number" },

  // ---- HAMSTER mode (GameScene, level có ảnh mịn; 2026-11-22) ----
  // Bản "hamster" của các câu tutorial slam — GameScene.crumbText(key) thêm hậu tố "Ham".
  tutTapCarSlamHam: { vi: "Bấm khối — nó vào 1 Ô CHỜ\nrồi hamster ra nhặt bánh!", en: "Tap the block — it takes a\nwaiting slot & hamsters fetch crumbs!" },
  tutBayLockedHam: { vi: "Ô này bị KHOÁ khi\nđội hamster đang đi nhặt!", en: "This bay stays LOCKED\nwhile its team is out!" },
  tutCameBackHam: {
    vi: "Hết bánh nhặt được nên nó dừng!\nBấm để đi tiếp. KHÔNG chú nào\nnhặt được nữa là thua đó!",
    en: "Nothing left to reach, so it stopped!\nTap it to go again. If NO hamster\ncan move, you lose!",
  },
  hmMagnetSoon: { vi: "Magnet sắp có — chờ chút nhé!", en: "Magnet is coming soon!" },
  twinTitleHam: { vi: "Khối Nối Dây!", en: "Linked Blocks!" },
  twinDescHam: {
    vi: "Các khối nối dây luôn đi CÙNG NHAU — cùng vào ô chờ, cùng rời đi. Bấm một khối là cả nhóm cùng lên, nên cần đủ ô chờ trống cho cả nhóm!",
    en: "Linked blocks always move TOGETHER — they take waiting slots and leave as one. Tap one and the whole group comes up, so keep enough free slots!",
  },
  // ---- hết level (sau L100; user 2026-11-24) ----
  allDoneTile: { vi: "HẾT LEVEL", en: "ALL DONE!" },
  allDoneTitle: { vi: "Hết level rồi!", en: "All levels done!" },
  allDoneBody: {
    vi: "Bạn đã chơi hết 100 level. Level mới đang được cập nhật — quay lại sau nhé!",
    en: "You've beaten all 100 levels. New levels are being added — check back soon!",
  },
  // Khối nối dây chưa lên đủ đầu hàng (GameScene.launchFromInventory).
  twinWaitAll: { vi: "Chờ cả nhóm khối nối dây lên đầu hàng đã!", en: "Wait for all linked blocks to reach the front!" },
  twinWaitBoth: { vi: "Chờ cả hai khối nối dây lên đầu hàng đã!", en: "Wait for both linked blocks to reach the front!" },
  tutTwinLaunchHam: { vi: "Bấm để cả nhóm khối\ncùng lên ô chờ!", en: "Tap to bring the whole\nlinked group up together!" },

  // ---- Lucky Clover overlay ----
  cloverTitle: { vi: "LUCKY CLOVER", en: "LUCKY CLOVER" },
  claimed: { vi: "Đã nhận", en: "Claimed" },
  done: { vi: "XONG", en: "DONE" },
  allClaimed: { vi: "Đã nhận hết quà!", en: "All rewards claimed!" },
};

// Current-language string for `key`. Unknown keys return the key itself so a
// missing entry is visible in play, never a crash.
export function t(key: string): string {
  const e = S[key];
  return e ? e[lang] : key;
}

// t() + {placeholder} filling: tf("needGold", { n: 450 }) → "Cần 450 vàng".
export function tf(key: string, vars: Record<string, string | number>): string {
  return t(key).replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name] ?? ""));
}
