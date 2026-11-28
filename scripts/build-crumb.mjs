// HAMSTER levels — dựng 40 level đầu, level N học theo level N của Ant/Colony Flow (user 2026-11-22).
//
//   node scripts/build-crumb.mjs                 # dựng cả 40 → src/levels/crumb.json (≈5 phút/level; chạy song song theo LEVELS=)
//   LEVELS=5,10 node scripts/build-crumb.mjs     # chỉ dựng lại vài level (giữ nguyên các level khác)
//   PREVIEW=<dir> …                              # kèm ảnh xem trước
//
// ẢNH: dựng lại ở 100×100 từ ảnh gốc. 10 tranh MỚI (ChatGPT vẽ, Manythings/hamster-art/levels)
// cho L1,2,3,5,9,10,11,15,16,20; 10 tranh CŨ (ảnh gốc của level cũ cùng số) giữ bảng màu cũ.
// MIẾNG: src/game/patches.js — mỗi miếng = đúng 1 ô 4×4 (dùng chung với game).
//
// HÀNG KHỐI (yêu cầu của user, 2026-11-22):
//  • L1-3 dễ: phát đúng nhịp bóc.
//  • L4-20: đảo màu một chút + "chôn nhẹ" 1-2 màu (vài khối của màu nằm sâu đưa lên sớm → ngồi
//    chiếm ô chờ trong lúc chờ màu mình lộ ra).
//  • L5/10/15/20 KHÓ: tranh có MÀU NGĂN CÁCH (vành bao quanh một khối). Quanh mốc tiến độ
//    (L5 ~20%, L10 ~30%, L15 30%+60%, L20 30%+60%) các khối màu BÊN TRONG bị kéo lên hàng
//    trước, khối màu ngăn cách bị dồn ra sau → phải đào cột tìm đúng màu ngăn cách mà không để
//    màu bên trong làm đầy ô chờ. L10 và nhất là L20 khó hơn hẳn.
//
// ĐO: bot giả lập TỨC THỜI (không có thời gian hamster chạy), 3 mức chơi, ~150 ván/nấc. Con số
// chỉ để XẾP các level với nhau — chưa phải winrate người thật (người thật còn chịu thêm thời
// gian ô chờ bị chiếm lúc hamster đi). Level nào cũng phải có NHÂN CHỨNG thắng.
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { buildPieces } from "../src/game/patches.js";

const ART = "public/art/level art/";
const NEW = "Manythings/hamster-art/levels/";
const F = 100, BLOCK = 4;
const COLORS = [0xfe4038, 0xfe8f28, 0xfed734, 0x37cb5c, 0x2ac0cc, 0x408afa, 0x9756fd, 0xfd55a5, 0xffffff,
  0xcbcbcb, 0x4a4a4a, 0x985828, 0x262630, 0x3050a0, 0xe0b888, 0x98d0f0, 0x208038, 0xf8c0c8, 0x902030];
const NAMES = ["đỏ", "cam", "vàng", "lá", "ngọc", "lam", "tím", "hồng", "trắng", "xám nhạt", "xám đậm", "nâu", "đen",
  "xanh đậm", "be", "da trời", "lá đậm", "hồng phấn", "đỏ rượu"];

// ---- cấu hình 20 level ------------------------------------------------------------------------
// src: ảnh gốc · old: bàn cũ (lấy bảng màu + màu nền) · bg: màu nền (-1 bỏ nền) · margin: lề nền
// tier: easy | normal | hard · keys: màu ngăn cách (id, tự đoán nếu bỏ trống) · at: mốc tiến độ
// target: winrate mục tiêu của BOT (thước tương đối) · cap: cỡ khối tối đa
// TARGET L4-20 (user 2026-11-22: "dễ quá… winrate X thì giảm thành X − 30%, tối thiểu 10%"). X đo trên
// bản trước (MEASURE_ONLY=1, 450 ván): L4,6,7,8,11-14,16: 100 · L9, L19: 99 · L17: 93 · L18: 91 ·
// L5: 53 · L15: 50 · L10: 21 · L20: 17.
// TRANH GAME THAM KHẢO dùng thẳng (user 2026-11-22: "hoàn toàn có thể dùng lại tranh của 3 game reference";
// "chủ đề lặp lại nhiều quá, mấy con vật dễ thương nhiều quá — làm loãng chủ đề, thay ~10 level dễ").
// MÀN KHÓ (user 2026-11-22: "các level khó nên là tranh trông đơn giản nhưng xếp khó — học Colony, đừng lấy y hệt
// tranh Colony"): tranh icon đơn giản viền tối dày (hard8/, ChatGPT), xếp như Colony L5/L25: ĐẦU CỘT là màu bị
// viền bao (at ≈ 0.03), màu viền dồn xuống ô thứ 2-3 của cột.
// "độ khó lấy lần lượt theo level 5,10,15… của Colony làm mẫu rồi vẽ lại lần lượt kiểu đó" (user 2026-11-22).
const HC = "Manythings/hamster-art/hardc/";
const H8 = "Manythings/hamster-art/hard8/";
const REFG = "Manythings/ref-games/";
const S25 = "Manythings/hamster-art/style25/";
// TRANH 2026-11-22 (user: "ảnh phải đẹp, các ảnh từ kho game cũ xấu"; "dùng các tranh ChatGPT đã vẽ cho L1,2 và
// ~13 level dàn trải, không ở level khó; còn lại ~25 level vẽ theo kiểu Bee Swarm / Sand Loop"): 15 ô
// gpt: true = tranh ChatGPT đã có; 25 ô S25 = ChatGPT vẽ MỚI, lấy level của Bee Swarm: Hive Jam / Sand Loop
// (Voodoo) làm THAM CHIẾU (chủ thể cùng loại, bố cục/chi tiết mới), gồm cả 8 màn khó (có vành/khung).
const A40 = "Manythings/hamster-art/art40/";
// 40 LEVEL (user 2026-11-22: "build luôn 40 level… độ khó giống giống game Ant"; "hình ảnh phải có 1
// chút nghệ thuật, đừng style đơn giản quá"; "dùng 1 màu viền ở chính trong ảnh"). 22 tranh MỚI vẽ
// kiểu minh hoạ có nét viền nâu đậm + nền trang trí (art40/, ChatGPT) — nét viền/vành trong tranh là
// MÀU NGĂN CÁCH; 18 tranh CŨ chọn theo độ nghệ thuật (khảm, hình học, pixel có khung). Nhịp như
// Colony Flow: cứ 5 màn một màn KHÓ, màn ngay sau dễ hơn; L1-4 hàng chờ 3 cột.
// ĐỔI CHỖ TRANH (đo 2026-11-22): ô nào Ant có màn "lén khó" (L6, L24, L27, L33, L37) nhận tranh có màu
// bao mạnh; tranh thoáng (người tuyết, nhím, cáo ngủ, cupcake, cá voi) sang ô dễ ngay cạnh.
// L27/L28/L34 giữ mục tiêu theo Ant (user 2026-11-22: "27,28,34 cứ để đấy k cần sửa").
// TRANH TRƠN ~20% (user 2026-11-22: "level 1,2,3 hơi phức tạp quá, có thể dùng tranh trơn; thi thoảng pha
// 20% tranh trơn vào cũng ok"): L1-3 + các ô dễ L4, L7, L14, L18, L36 (plain: true) — 8/40.
// KIỂU ANT (user 2026-11-22: "tranh nghệ thuật… nhìn rối mắt quá"; "kiếm thư viện có tranh sẵn hợp style
// Ant, dùng luôn"; "build lại 70% số tranh nghệ thuật, đặc biệt tranh của level khó"): 25 tranh hoạt
// hình VIỀN ĐEN từ kho của chính mình (thư mục 1/3/4/7/assessment/Level_using — KHÔNG lấy hard/ và
// easylevel/: nhiều file tải từ web, giấy phép không rõ), ~nửa tô NỀN một màu như Ant. Giữ 5 tranh
// minh hoạ ít rối nhất (hướng dương, koi, nhím, cá voi, mèo cửa sổ).
const L = {
  1: { src: NEW + "p3/lv01.png", bg: -1, pal: [0, 3, 8, 12, 14], tier: "light", target: 100, cap: 24, lanes: 3, plain: true, gpt: true }, // TRANH CHATGPT: nấm 5 màu
  2: { src: NEW + "p4/lv02.png", bg: -1, pal: [0, 2, 7, 11, 14, 15], tier: "light", target: 100, cap: 24, lanes: 3, plain: true, gpt: true }, // TRANH CHATGPT: bánh sinh nhật
  3: { antAs: 7, src: NEW + "p2/lv11.png", margin: 0, plain: true, tier: "normal", gpt: true }, // TRANH CHATGPT: dưa hấu — ĐỔI CHỖ L7↔L3 (user 2026-11-24)
  4: { src: HC + "c05.png", antAs: 5, target: 45, keepTarget: true, label: "normal", margin: 0, tier: "hard", colony: 5, plain: true }, // MÀN KHÓ = Colony L5 vẽ lại + KHUÔN XẾP Colony L5: pizza trong 2 vành — ĐỔI CHỖ L4↔L5 nguyên vẹn (2026-11-24)
  5: { src: "Manythings/hamster-art/easy4/e04.png", antAs: 4, target: 80, keepTarget: true, label: "hard", pulls: [6, 7], W: [2, 3, 4, 5], margin: 0, tier: "normal", plain: true }, // VẼ LẠI viền đậm (user: "vẽ lại level 4,6,12,18"): nhà nhỏ — ĐỔI CHỖ L4↔L5 nguyên vẹn (user 2026-11-24: "làm level 4 khó hơn… tầm 80% rồi đổi level 4 và level 5 cho nhau")
  6: { src: "Manythings/hamster-art/easy4/e06.png", margin: 0, tier: "normal", plain: true }, // VẼ LẠI viền đậm (user: "vẽ lại level 4,6,12,18"): cherry
  7: { antAs: 3, src: REFG + "sandloop/levels/sand_L15.png", margin: 0, tier: "light", lanes: 3, plain: true }, // TRANH GAME THAM KHẢO (user chọn): thuyền hoàng hôn (Sand Loop 15) — ĐỔI CHỖ L3↔L7 (user 2026-11-24)
  8: { src: REFG + "beeswarm/levels/bee_L8.png", margin: 0, tier: "normal", plain: true }, // TRANH GAME THAM KHẢO (user chọn): hoa có ong (Bee Swarm 8)
  9: { antAs: 26, src: S25 + "D/r26.png", margin: 0, tier: "normal" }, // KIỂU BEE SWARM / SAND LOOP: hamster ôm hạt hướng dương — ĐỔI CHỖ L26↔L9 (user 2026-11-24)
  10: { src: HC + "c10.png", target: 35, keepTarget: true, margin: 0, tier: "hard", colony: 10, plain: true }, // MÀN KHÓ = Colony L10 vẽ lại + KHUÔN XẾP Colony L10: lâu đài 3 tháp
  11: { src: S25 + "C/r11.png", margin: 0, tier: "normal" }, // KIỂU BEE SWARM / SAND LOOP: ba viên kẹo
  12: { src: "Manythings/hamster-art/easy4/e12.png", margin: 0, tier: "normal", plain: true }, // VẼ LẠI viền đậm (user: "vẽ lại level 4,6,12,18"): cupcake
  13: { src: S25 + "C/r13.png", margin: 0, tier: "normal" }, // KIỂU BEE SWARM / SAND LOOP: hải đăng
  14: { src: A40 + "c/n37.png", squeeze: true, forceLanes: 3, margin: 0, tier: "normal", gpt: true }, // TRANH CHATGPT: cá voi
  15: { src: HC + "c15.png", target: 30, keepTarget: true, margin: 0, tier: "hard", colony: 15, plain: true }, // MÀN KHÓ = Colony L15 vẽ lại + KHUÔN XẾP Colony L15: mèo đội mũ len
  16: { src: REFG + "beeswarm/levels/bee_L18.png", margin: 0, tier: "normal", plain: true }, // TRANH GAME THAM KHẢO (user chọn): máy hát đĩa than (Bee Swarm 18)
  17: { src: NEW + "p2/lv16.png", margin: 0, plain: true, tier: "normal", gpt: true }, // TRANH CHATGPT: thuyền buồm
  18: { src: "Manythings/hamster-art/easy4/e18.png", margin: 0, tier: "normal", plain: true }, // VẼ LẠI viền đậm (user: "vẽ lại level 4,6,12,18"): voi con
  19: { src: A40 + "a/n03.png", margin: 0, tier: "normal", gpt: true }, // TRANH CHATGPT: nhà nấm
  20: { src: A40 + "c/n38.png", antAs: 27, target: 29, keepTarget: true, margin: 0, tier: "normal", gpt: true }, // TRANH CHATGPT: mèo bên cửa sổ (đưa từ L27 lên — user: "level 27 thì thay cho level 20")
  21: { src: S25 + "D/r21.png", squeeze: true, forceLanes: 3, margin: 0, tier: "normal" }, // KIỂU BEE SWARM / SAND LOOP: cà chua bi
  22: { src: A40 + "a/n11.png", margin: 0, tier: "normal", gpt: true }, // TRANH CHATGPT: hướng dương
  23: { src: REFG + "sandloop/levels/sand_L13.png", margin: 0, tier: "normal", plain: true }, // TRANH GAME THAM KHẢO (user chọn): cây mùa thu (Sand Loop 13)
  24: { src: A40 + "b/n16.png", margin: 0, tier: "normal", gpt: true }, // TRANH CHATGPT: cá koi
  25: { src: HC + "c25.png", target: 20, keepTarget: true, margin: 0, tier: "hard", at: [0.03], plain: true }, // MÀN KHÓ = Colony L25 vẽ lại + KHUÔN XẾP Colony L25: mèo đen ôm dâu
  26: { antAs: 9, src: REFG + "sandloop/levels/sand_L3.png", margin: 0, tier: "normal", plain: true }, // TRANH GAME THAM KHẢO (user chọn): hươu hoàng hôn (Sand Loop 3) — ĐỔI CHỖ L9↔L26 (user 2026-11-24)
  27: { src: HC + "c20.png", antAs: 20, target: 25, keepTarget: true, margin: 0, tier: "hard", colony: 20, plain: true }, // = L20 CŨ chuyển xuống nguyên vẹn (user: "L27 đổi chỗ L20, giữ nguyên tất cả"): bánh dâu, khuôn Colony L20
  28: { src: S25 + "E/r36.png", target: 28, keepTarget: true, margin: 0, tier: "normal" }, // KIỂU BEE SWARM / SAND LOOP: mặt mèo hồng
  29: { src: S25 + "D/r29.png", margin: 0, tier: "normal" }, // KIỂU BEE SWARM / SAND LOOP: ô bãi biển
  30: { src: HC + "c30.png", target: 30, keepTarget: true, margin: 0, tier: "hard", colony: 30, plain: true }, // MÀN KHÓ = Colony L30 vẽ lại + KHUÔN XẾP Colony L30: nước dừa bãi biển
  31: { src: REFG + "beeswarm/levels/bee_L37.png", margin: 0, tier: "normal", plain: true }, // TRANH GAME THAM KHẢO (user chọn): đường núi (Bee Swarm 37)
  32: { src: S25 + "E/r32.png", margin: 0, tier: "normal" }, // KIỂU BEE SWARM / SAND LOOP: tên lửa
  33: { src: REFG + "colonyflow/levels/colony_L26.png", margin: 0, tier: "normal", plain: true }, // TRANH GAME THAM KHẢO (user chọn): Colony 26
  34: { src: NEW + "p1/lv09.png", target: 25, keepTarget: true, margin: 0, pal: [0, 2, 6, 11, 12, 15], plain: true, tier: "normal", gpt: true }, // TRANH CHATGPT: khinh khí cầu sọc
  35: { src: HC + "c35.png", margin: 0, tier: "hard", colony: 35, plain: true }, // MÀN KHÓ = Colony L35 vẽ lại + KHUÔN XẾP Colony L35: bó hoa cúc
  36: { src: REFG + "beeswarm/levels/bee_L48.png", margin: 0, tier: "normal", plain: true }, // TRANH GAME THAM KHẢO (user chọn): ly tráng miệng (Bee Swarm 48)
  37: { src: REFG + "sandloop/levels/sand_L46.png", margin: 0, tier: "normal", plain: true }, // TRANH GAME THAM KHẢO (user chọn): bãi biển cọ (Sand Loop 46)
  38: { src: REFG + "colonyflow/levels/colony_L5.png", margin: 0, tier: "normal", plain: true }, // TRANH GAME THAM KHẢO (user chọn): pizza nhiều vành (Colony 5)
  39: { src: S25 + "E/r39.png", margin: 0, tier: "normal" }, // KIỂU BEE SWARM / SAND LOOP: ly nước cam
  40: { src: HC + "c40.png", target: 30, keepTarget: true, margin: 0, tier: "hard", colony: 40, plain: true }, // MÀN KHÓ = Colony L40 vẽ lại + KHUÔN XẾP Colony L40: chuột lang nước với cam
};
// L41-100 (user 2026-11-24: "từ level 40 trở đi, thay xe bằng hamster… vẽ lại board. Còn độ khó chưa cần
// check. Game đến 100 level là ok"). DỰNG NHANH (fast: không đo, chỉ bảo đảm có nhân chứng thắng). Thông số
// kiểu Ant mượn của L21-40 (antAs, xoay vòng). Tranh: 12 màn khó (chia hết cho 5) vẽ MỚI kiểu Colony
// (l100/hard, nét navy dày + vành khép kín); 48 màn thường = 14 tranh mới không con vật (l100/n1, n2) + 23 tranh
// ChatGPT chưa dùng (style25, levels/p1-p2) + 11 tranh game tham khảo user để dành (Bee 7,19,23,24,25,30,35,38,50
// · Sand 55,56). Xếp xen kẽ chủ đề (mới · con vật · tham khảo · đồ ăn/đồ vật) cho đỡ lặp.
{
  const LH = "Manythings/hamster-art/l100/", BEE = REFG + "beeswarm/levels/bee_L", SAND = REFG + "sandloop/levels/sand_L";
  const pics = {
    41: LH + "n1/g01.png", 42: S25 + "A/r25.png", 43: BEE + "24.png", 44: S25 + "B/r06.png",
    46: LH + "n1/g04.png", 47: S25 + "C/r18.png", 48: SAND + "55.png", 49: LH + "n1/g02.png",
    51: S25 + "E/r37.png", 52: S25 + "A/r05.png", 53: BEE + "25.png", 54: S25 + "H/h20.png",
    56: LH + "n1/g07.png", 57: S25 + "D/r28.png", 58: BEE + "38.png", 59: LH + "n1/g05.png",
    61: S25 + "A/r10.png", 62: S25 + "C/r16.png", 63: BEE + "19.png", 64: LH + "n1/g06.png",
    66: S25 + "H/h25.png", 67: S25 + "E/r33.png", 68: BEE + "50.png", 69: LH + "n2/g08.png",
    71: S25 + "B/r35.png", 72: S25 + "D2/r23.png", 73: BEE + "23.png", 74: LH + "n2/g12.png",
    76: S25 + "H/h10.png", 77: S25 + "H/h30.png", 78: SAND + "56.png", 79: LH + "n2/g13.png",
    81: NEW + "p2/lv10.png", 82: S25 + "C/r08.png", 83: BEE + "30.png", 84: LH + "n2/g09.png",
    86: S25 + "A/r20.png", 87: S25 + "B/r30.png", 88: BEE + "35.png", 89: LH + "n1/g03.png",
    91: NEW + "p1/lv01.png", 92: S25 + "A/r15.png", 93: LH + "n2/g11.png", 94: S25 + "H/h40.png",
    96: LH + "n2/g14.png", 97: NEW + "p1/lv05.png", 98: LH + "n2/g10.png", 99: BEE + "7.png",
  };
  for (let n = 45; n <= 100; n += 5) pics[n] = LH + `hard/h${n}.png`;
  for (const [ns, src] of Object.entries(pics)) {
    const n = Number(ns), hard = n % 5 === 0;
    const plain = hard || src.startsWith(REFG) || src.startsWith(NEW); // tranh tham khảo / ChatGPT gốc / màn khó: trơn sẵn
    L[n] = { src, margin: 0, tier: hard ? "hard" : "normal", antAs: 21 + ((n - 41) % 20), fast: true, ...(plain ? { plain: true } : {}) };
  }
  Object.assign(L[57], { plain: true, pal: [0, 1, 3, 8, 11, 14, 16, 17, 18] }); // ếch đọc sách: bảng màu không có xanh lá nhạt → bóng ếch chia xanh/vàng lốm đốm; bỏ vàng, nền đất sang cam
}
// HỌC THEO TỪNG LEVEL CỦA ANT / Colony Flow (user 2026-11-22: "chờ nó chơi level nào thì học build level
// đó… các level sau nó build khác"). Số liệu GIẢI MÃ từ chính level N của Ant (Manythings/Ant_1.0.50…apk,
// agent 2026-11-22), đo bằng ĐÚNG bot của file này (5 ô, 3 mức chơi, 150 ván):
//   [cột, số súng, đạn TB/súng, cặp nối, súng "?", winrate bot %, số màu]
// Level N của mình lấy: số cột (≤4), cỡ khối ≈ đạn TB (bội số 5), số cặp đôi, số khối "?", và
// MỤC TIÊU = winrate bot của level Ant cùng số (sàn 8% để luôn có nhân chứng thắng).
const ANT = {
  1: [3, 9, 11, 0, 0, 100, 3],
  2: [3, 9, 28, 0, 0, 100, 3],
  3: [3, 12, 22, 0, 0, 99, 7],
  4: [3, 24, 27, 0, 0, 100, 8],
  5: [3, 18, 27, 0, 0, 55, 10],
  6: [4, 32, 32, 0, 0, 59, 5],
  7: [4, 28, 21, 0, 0, 100, 7],
  8: [3, 21, 25, 0, 7, 86, 9],
  9: [3, 24, 28, 0, 6, 100, 5],
  10: [3, 29, 30, 0, 10, 11, 11],
  11: [3, 24, 30, 0, 6, 100, 5],
  12: [4, 24, 29, 0, 5, 99, 8],
  13: [4, 29, 28, 0, 9, 89, 6],
  14: [3, 18, 20, 3, 0, 100, 6],
  15: [3, 19, 36, 6, 3, 60, 5],
  16: [3, 18, 34, 4, 0, 100, 4],
  17: [4, 40, 31, 9, 6, 99, 11],
  18: [4, 24, 26, 5, 4, 100, 5],
  19: [3, 33, 27, 5, 5, 100, 7],
  20: [4, 45, 29, 9, 2, 0, 9],
  21: [3, 19, 21, 5, 4, 100, 3],
  22: [3, 16, 23, 5, 2, 79, 5],
  23: [3, 36, 30, 0, 10, 100, 8],
  24: [4, 32, 32, 3, 6, 77, 8],
  25: [4, 30, 34, 4, 3, 5, 6],
  26: [3, 36, 34, 4, 0, 96, 10],
  27: [3, 21, 26, 5, 2, 29, 6],
  28: [3, 33, 31, 4, 12, 28, 8],
  29: [4, 27, 29, 1, 4, 93, 8],
  30: [3, 27, 38, 8, 0, 43, 10],
  31: [3, 22, 16, 0, 0, 91, 6],
  32: [3, 30, 32, 2, 3, 100, 6],
  33: [4, 29, 31, 1, 4, 59, 6],
  34: [4, 32, 32, 2, 0, 0, 7],
  35: [3, 40, 32, 7, 0, 96, 10],
  36: [4, 28, 28, 10, 0, 97, 3],
  37: [3, 25, 23, 1, 0, 47, 6],
  38: [5, 36, 19, 3, 0, 91, 12],
  39: [4, 29, 12, 2, 0, 75, 9],
  40: [4, 27, 33, 6, 6, 81, 6],
};
let LANES = 4; const BAYS = 5; // LANES đổi theo level (cfg.lanes)

const DESIGNED = JSON.parse(fs.readFileSync("src/levels/designed.json", "utf8"));
const OLD = DESIGNED.levels || DESIGNED;

// ---- màu --------------------------------------------------------------------------------------
function lab(rgb) {
  const f = (c) => { c /= 255; return c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92; };
  const r = f(rgb >> 16), g = f((rgb >> 8) & 255), b = f(rgb & 255);
  const x = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047, y = r * 0.2126 + g * 0.7152 + b * 0.0722,
    z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883;
  const h = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * h(y) - 16, 500 * (h(x) - h(y)), 200 * (h(y) - h(z))];
}
const LAB = COLORS.map(lab);
const DARK = new Set([10, 12, 18, 13]);
const nearest = (rgb, pal) => {
  const q = lab(rgb);
  let best = pal[0], bd = Infinity;
  for (const id of pal) { const p = LAB[id], d = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2; if (d < bd) { bd = d; best = id; } }
  return best;
};

async function loadImage(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height, bg = new Uint8Array(W * H);
  let hasAlpha = false;
  for (let i = 0; i < W * H; i++) if (data[i * 4 + 3] < 250) { hasAlpha = true; break; }
  if (hasAlpha) for (let i = 0; i < W * H; i++) bg[i] = data[i * 4 + 3] < 128 ? 1 : 0;
  else {
    const white = (i) => data[i * 4] > 232 && data[i * 4 + 1] > 232 && data[i * 4 + 2] > 232;
    const st = [];
    for (let x = 0; x < W; x++) st.push(x, (H - 1) * W + x);
    for (let y = 0; y < H; y++) st.push(y * W, y * W + W - 1);
    while (st.length) {
      const p = st.pop();
      if (bg[p] || !white(p)) continue;
      bg[p] = 1;
      const x = p % W, y = (p / W) | 0;
      if (x > 0) st.push(p - 1); if (x < W - 1) st.push(p + 1); if (y > 0) st.push(p - W); if (y < H - 1) st.push(p + W);
    }
  }
  return { data, W, H, bg };
}

/** Bảng màu cho tranh MỚI: lượng tử theo cả 19 màu rồi giữ màu phủ ≥ 0.5% vùng chủ thể. */
function autoPalette(img, maxK = 99) {
  const cnt = new Map(); let n = 0;
  for (let i = 0; i < img.W * img.H; i += 3) {
    if (img.bg[i]) continue;
    const id = nearest((img.data[i * 4] << 16) | (img.data[i * 4 + 1] << 8) | img.data[i * 4 + 2], COLORS.map((_, k) => k));
    cnt.set(id, (cnt.get(id) ?? 0) + 1); n++;
  }
  return [...cnt].filter(([, c]) => c / n >= 0.005).sort((a, b) => b[1] - a[1]).slice(0, maxK).map(([id]) => id).sort((a, b) => a - b);
}

/** Màu tối nhất của bảng (nét viền) — lọc đa số không được ăn mòn nó. */
function darkestOf(pal) {
  let best = -1, bl = 1e9;
  for (const id of pal) { const c = COLORS[id], l = 0.2126 * (c >> 16) + 0.7152 * ((c >> 8) & 255) + 0.0722 * (c & 255); if (l < bl) { bl = l; best = id; } }
  return best;
}
/** Lọc đa số 3×3 một lượt: điểm (không phải nét viền) đổi sang màu chiếm ≥5/9 ô quanh nó. */
function modeFilter(px, keep) {
  const src = Int16Array.from(px);
  for (let y = 1; y < F - 1; y++) for (let x = 1; x < F - 1; x++) {
    const i = y * F + x; if (src[i] === keep) continue;
    const cnt = new Map();
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const v = src[i + dy * F + dx]; cnt.set(v, (cnt.get(v) ?? 0) + 1); }
    let bv = src[i], bn = 0; for (const [v, n] of cnt) if (n > bn && v !== keep) { bn = n; bv = v; }
    if (bn >= 5 && bv !== src[i]) px[i] = bv;
  }
}

/** Mảng cùng màu (4 hướng) nhỏ hơn minSize px → đổi sang màu hàng xóm nhiều nhất. */
function despeckle(px, minSize) {
  const seen = new Uint8Array(F * F);
  for (let i = 0; i < F * F; i++) {
    if (seen[i] || px[i] < 0) continue;
    const c = px[i], comp = [i], nb = new Map(); seen[i] = 1;
    for (let k = 0; k < comp.length; k++) {
      const p = comp[k], x = p % F, y = (p / F) | 0;
      for (const q of [x > 0 ? p - 1 : -1, x < F - 1 ? p + 1 : -1, y > 0 ? p - F : -1, y < F - 1 ? p + F : -1]) {
        if (q < 0) continue;
        if (px[q] === c) { if (!seen[q]) { seen[q] = 1; comp.push(q); } }
        else if (px[q] >= 0) nb.set(px[q], (nb.get(px[q]) ?? 0) + 1);
      }
    }
    if (comp.length >= minSize || !nb.size) continue;
    const to = [...nb].sort((a, b) => b[1] - a[1])[0][0];
    for (const p of comp) px[p] = to;
  }
}

function rasterize(img, pal, bgId, margin) {
  const { data, W, H, bg } = img;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!bg[y * W + x]) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1, inner = F - 2 * margin, s = inner / Math.max(bw, bh);
  const ox = margin + (inner - bw * s) / 2, oy = margin + (inner - bh * s) / 2;
  const px = new Int16Array(F * F).fill(bgId);
  const votes = Array.from({ length: F * F }, () => new Map());
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const fx = Math.floor(ox + (x - x0 + 0.5) * s), fy = Math.floor(oy + (y - y0 + 0.5) * s);
    if (fx < 0 || fy < 0 || fx >= F || fy >= F) continue;
    const i = y * W + x, m = votes[fy * F + fx];
    const key = bg[i] ? -2 : nearest((data[i * 4] << 16) | (data[i * 4 + 1] << 8) | data[i * 4 + 2], pal);
    m.set(key, (m.get(key) ?? 0) + (key >= 0 && DARK.has(key) ? 1.7 : 1));
  }
  for (let i = 0; i < F * F; i++) {
    const m = votes[i];
    if (!m.size) continue;
    let best = -2, bv = -1;
    for (const [k, v] of m) if (v > bv) { bv = v; best = k; }
    if (best === -2) { const sub = [...m].filter(([k]) => k !== -2).sort((a, b) => b[1] - a[1])[0]; if (sub && sub[1] >= bv * 0.8) best = sub[0]; }
    px[i] = best === -2 ? bgId : best;
  }
  return px;
}

// ---- mô phỏng NHANH (tức thời) ------------------------------------------------------------------
// Một miếng "lộ" khi có điểm ảnh ở mép tranh hoặc kề điểm trống thông ra ngoài (luật 4 cạnh của
// game). Giữ tập miếng đang lộ theo màu, cập nhật cục bộ mỗi lần một miếng bị nhặt.
function makeWorld(px, pieces, pid) {
  const N = F * F, P = pieces.length;
  // hàng xóm của từng miếng (để chọn miếng BÓC RA được nhiều miếng phía sau — xem reserve)
  const nb = Array.from({ length: P }, () => new Set());
  for (let i = 0; i < N; i++) { const a = pid[i]; if (a < 0) continue; const x = i % F; for (const q of [x < F - 1 ? i + 1 : -1, i + F < N ? i + F : -1]) { if (q < 0) continue; const b = pid[q]; if (b >= 0 && b !== a) { nb[a].add(b); nb[b].add(a); } } }
  const cy = pieces.map((P0) => P0.pix.reduce((a, p) => a + ((p / F) | 0), 0) / P0.pix.length);
  const cx = pieces.map((P0) => P0.pix.reduce((a, p) => a + (p % F), 0) / P0.pix.length);
  // quãng đường xấp xỉ (đơn vị = bề rộng miếng ≈ 4.7 px): hamster lên mép dưới, men mép khay, rẽ vào điểm mép gần nhất
  const cost = pieces.map((_, k) => (Math.min(cx[k], cy[k], F - cx[k], F - cy[k]) + 0.5 * (F - cy[k])) / 4.7);
  return function fresh() {
    const empty = new Uint8Array(N), open = new Uint8Array(N), alive = new Uint8Array(P).fill(1);
    for (let i = 0; i < N; i++) empty[i] = px[i] < 0 ? 1 : 0;
    const exposed = new Map(); // màu → Set miếng lộ
    const isExp = new Uint8Array(P);
    const markExp = (k) => { if (!alive[k] || isExp[k]) return; isExp[k] = 1; const c = pieces[k].color; if (!exposed.has(c)) exposed.set(c, new Set()); exposed.get(c).add(k); };
    const touch = (p) => { // điểm p vừa thông ra ngoài → miếng kề nó lộ
      const x = p % F, y = (p / F) | 0;
      for (const q of [x > 0 ? p - 1 : -1, x < F - 1 ? p + 1 : -1, y > 0 ? p - F : -1, y < F - 1 ? p + F : -1]) if (q >= 0 && pid[q] >= 0) markExp(pid[q]);
    };
    const flood = (seeds) => {
      const st = seeds.slice();
      while (st.length) {
        const p = st.pop();
        if (open[p] || !empty[p]) continue;
        open[p] = 1; touch(p);
        const x = p % F, y = (p / F) | 0;
        if (x > 0) st.push(p - 1); if (x < F - 1) st.push(p + 1); if (y > 0) st.push(p - F); if (y < F - 1) st.push(p + F);
      }
    };
    const border = [];
    for (let x = 0; x < F; x++) border.push(x, (F - 1) * F + x);
    for (let y = 0; y < F; y++) border.push(y * F, y * F + F - 1);
    for (const p of border) if (pid[p] >= 0) markExp(pid[p]);
    flood(border);
    let left = P;
    return {
      exposedCount: (c) => exposed.get(c)?.size ?? 0,
      take(c) {
        const k = this.reserve(c);
        if (k < 0) return false;
        this.commit(k);
        return true;
      },
      /** Giữ chỗ một miếng lộ màu c (hamster vừa xuất phát): rời tập "lộ", chưa trống. -1 nếu không có. */
      reserve(c) {
        // NHƯ HAMSTER (user 2026-11-22: "cố gắng ăn gần nhất và cố gắng để bóc được lớp khác ra"): miếng
        // mở ra nhiều miếng CHƯA LỘ nhất; hoà thì miếng thấp hơn (gần đáy — phía hamster đi lên).
        const s = exposed.get(c);
        if (!s || !s.size) return -1;
        // ĐÚNG CÔNG THỨC GAME (hamsterFleet.trySend, phiên c2 2026-11-22): điểm = quãng đường − 3 × số miếng
        // bóc ra (PEEL_PX 48 px ≈ 3 bề rộng miếng); thấp nhất thắng, hoà thì miếng gần hơn.
        let k = -1, bs = Infinity, bc = Infinity;
        for (const j of s) {
          let g = 0; for (const t of nb[j]) if (alive[t] && !isExp[t]) g++;
          const sc = cost[j] - 3 * g;
          if (sc < bs || (sc === bs && cost[j] < bc)) { bs = sc; bc = cost[j]; k = j; }
        }
        s.delete(k);
        return k;
      },
      /** Hamster gặm xong miếng k: trống ra, mở lối cho miếng phía sau. */
      commit(k) {
        alive[k] = 0; left--;
        for (const p of pieces[k].pix) empty[p] = 1;
        flood(pieces[k].pix.filter((p) => { const x = p % F, y = (p / F) | 0; return x === 0 || y === 0 || x === F - 1 || y === F - 1 || open[p - 1] || open[p + 1] || open[p - F] || open[p + F]; }));
      },
      get left() { return left; },
    };
  };
}

/** Lớp bóc: mỗi vòng ăn MỌI miếng đang lộ. Trả về [lớp][màu → số miếng]. */
function peel(fresh, colors) {
  const w = fresh(), layers = [];
  while (w.left > 0) {
    const counts = new Map();
    for (const c of colors) counts.set(c, w.exposedCount(c));
    if ([...counts.values()].every((v) => v === 0)) throw new Error("bóc kẹt");
    layers.push(counts);
    for (const [c, n] of counts) for (let i = 0; i < n; i++) w.take(c);
  }
  return layers;
}

/**
 * Một ván. policy: tau (nhiệt độ chọn; 0 = luôn chọn khối ăn được nhiều nhất).
 * Khối đôi (pairId) phải cùng ở đầu cột (hoặc chồng nhau trong một cột) và cần đủ ô.
 * Trả về { win, at } — at = tỉ lệ miếng đã nhặt lúc kết thúc.
 */
function play(fresh, chests, tau, rng) {
  const w = fresh(), total = w.left;
  const cols = Array.from({ length: LANES }, () => []);
  chests.forEach((c, i) => cols[(c.lane ?? i) % LANES].push({ ...c, i })); // lane: cột đặt tay (trang design)
  let slots = [];
  for (let guard = 0; guard < 5000; guard++) {
    let moved = true;
    while (moved) {
      moved = false;
      for (const s of slots) while (s.count > 0 && w.take(s.color)) { s.count--; moved = true; }
    }
    // khối xong rời ô; khối đôi chỉ rời khi cả nhóm xong
    const doneGroup = (s) => s.count <= 0 && (s.pairId == null || slots.every((o) => o.pairId !== s.pairId || o.count <= 0));
    slots = slots.filter((s) => !doneGroup(s));
    if (w.left === 0) return { win: true, at: 1 };
    const free = BAYS - slots.length;
    // nước đi: nhóm ở đầu cột
    const moves = [];
    const seen = new Set();
    for (let ci = 0; ci < LANES; ci++) {
      const head = cols[ci][0];
      if (!head || seen.has(head.i)) continue;
      let group = [head];
      if (head.pairId != null) {
        group = [];
        for (let cj = 0; cj < LANES; cj++) for (let r = 0; r < cols[cj].length; r++) if (cols[cj][r].pairId === head.pairId) group.push(cols[cj][r]);
        const ok = group.every((g) => { const col = cols.find((c) => c.includes(g)); const r = col.indexOf(g); return col.slice(0, r).every((x) => group.includes(x)); });
        if (!ok) continue;
      }
      group.forEach((g) => seen.add(g.i));
      if (group.length > free) continue;
      const score = group.reduce((a, g) => a + Math.min(g.count, w.exposedCount(g.color)) / g.count, 0) / group.length;
      moves.push({ group, score });
    }
    if (!moves.length) return { win: false, at: 1 - w.left / total };
    let pick;
    if (tau <= 0) pick = moves.reduce((a, b) => (b.score > a.score ? b : a));
    else {
      const ws = moves.map((m) => Math.exp(m.score / tau)), sum = ws.reduce((a, b) => a + b, 0);
      let r = rng() * sum; pick = moves[moves.length - 1];
      for (let j = 0; j < moves.length; j++) { r -= ws[j]; if (r <= 0) { pick = moves[j]; break; } }
    }
    for (const g of pick.group) { const col = cols.find((c) => c.includes(g)); col.splice(col.indexOf(g), 1); slots.push(g); }
  }
  return { win: false, at: 0 };
}

/**
 * MÔ HÌNH THỜI GIAN ("B cho hamster" — học mô hình B simcore2 của game cũ: sim ĐỒNG THỜI theo nhịp, vì
 * mô hình "đi trọn từng chuyến" lệch ván thật). Nhịp = 1 lần gửi (FETCH_SEND_MS = 340 ms):
 *  • mỗi khối trong ô gửi 1 hamster/nhịp tới một miếng LỘ cùng màu (giữ chỗ); TRAVEL nhịp sau miếng mới trống;
 *  • khối rời ô khi con CUỐI xuất phát (luật như Ant); khối nối dây rời khi cả nhóm đã cho ra hết;
 *  • người chơi cân nhắc mỗi DECIDE nhịp (~1 s): bấm khối đầu cột điểm cao nhất (điểm = phần khối lấp được
 *    bằng miếng đang lộ); nếu chẳng khối nào ăn được mà còn hamster ngoài đường thì người giỏi CHỜ,
 *    người kém có xác suất vẫn bấm;
 *  • thua: ô chờ không nhận thêm được, không hamster nào ngoài đường, không khối nào gửi được.
 */
const TRAVEL = 7, DECIDE = 3;
function playTimed(fresh, chests, tau, rng) {
  const w = fresh(), total = w.left;
  const cols = Array.from({ length: LANES }, () => []);
  chests.forEach((c, i) => cols[(c.lane ?? i) % LANES].push({ ...c, sent: 0, i }));
  let slots = [];
  const due = []; // [tick, k]
  for (let t = 0; t < 20000; t++) {
    while (due.length && due[0][0] <= t) w.commit(due.shift()[1]);
    for (const b of slots) if (b.sent < b.count) { const k = w.reserve(b.color); if (k >= 0) { b.sent++; due.push([t + TRAVEL, k]); } }
    const doneGroup = (b) => b.sent >= b.count && (b.pairId == null || slots.every((o) => o.pairId !== b.pairId || o.sent >= o.count));
    slots = slots.filter((b) => !doneGroup(b));
    if (w.left === 0) return { win: true, at: 1 };
    if (t % DECIDE !== 0) continue;
    const free = BAYS - slots.length, moves = [], seen = new Set();
    for (let ci = 0; ci < LANES; ci++) {
      const head = cols[ci][0];
      if (!head || seen.has(head.i)) continue;
      let group = [head];
      if (head.pairId != null) {
        group = []; for (const col of cols) for (const g of col) if (g.pairId === head.pairId) group.push(g);
        const ok = group.every((g) => { const col = cols.find((c) => c.includes(g)); return col.slice(0, col.indexOf(g)).every((x) => group.includes(x)); });
        if (!ok) continue;
      }
      group.forEach((g) => seen.add(g.i));
      if (group.length > free) continue;
      moves.push({ group, score: group.reduce((a, g) => a + Math.min(g.count, w.exposedCount(g.color)) / g.count, 0) / group.length });
    }
    const busy = due.length > 0 || slots.some((b) => b.sent < b.count && w.exposedCount(b.color) > 0);
    if (!moves.length) { if (!busy) return { win: false, at: 1 - w.left / total }; continue; }
    const bestScore = Math.max(...moves.map((m) => m.score));
    if (bestScore <= 0 && busy && rng() > tau * 1.2) continue; // chờ bàn mở ra
    let pick;
    if (tau <= 0) pick = moves.reduce((a, b) => (b.score > a.score ? b : a));
    else { const ws = moves.map((m) => Math.exp(m.score / tau)), sum = ws.reduce((a, b) => a + b, 0); let r = rng() * sum; pick = moves[moves.length - 1]; for (let j = 0; j < moves.length; j++) { r -= ws[j]; if (r <= 0) { pick = moves[j]; break; } } }
    for (const g of pick.group) { const col = cols.find((c) => c.includes(g)); col.splice(col.indexOf(g), 1); slots.push(g); }
  }
  return { win: false, at: 0 };
}

const SKILLS = [0.08, 0.25, 0.6]; // giỏi · khá · chơi tuỳ hứng
function measure(fresh, chests, n, seed) {
  let s = seed >>> 0;
  const rng = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  let wins = 0, games = 0; const at = [];
  for (const tau of SKILLS) for (let i = 0; i < n; i++) {
    const r = play(fresh, chests, tau, rng); games++;
    if (r.win) wins++; else at.push(r.at);
  }
  at.sort((a, b) => a - b);
  return { win: Math.round((wins / games) * 100), lossAt: at.length ? Math.round(at[at.length >> 1] * 100) : null };
}
function measureTimed(fresh, chests, n, seed) {
  let s = seed >>> 0;
  const rng = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  let wins = 0, games = 0;
  for (const tau of SKILLS) for (let i = 0; i < n; i++) { games++; if (playTimed(fresh, chests, tau, rng).win) wins++; }
  return Math.round((wins / games) * 100);
}
function witness(fresh, chests, seed) {
  if (play(fresh, chests, 0, Math.random).win) return true;
  let s = seed;
  const rng = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let t = 0; t < 400; t++) if (play(fresh, chests, 0.1 + (t % 5) * 0.12, rng).win) return true;
  return false;
}

// ---- hàng khối ---------------------------------------------------------------------------------
/** Hàng gốc: gộp `wave` lớp bóc thành một đợt, mỗi màu trong đợt thành khối ≤ cap. */
function baseQueue(layers, wave, cap, minSize = 8) {
  const out = [];
  for (let i = 0; i < layers.length; i += wave) {
    const cnt = new Map(), first = new Map();
    layers.slice(i, i + wave).forEach((Lr, li) => { for (const [c, n] of Lr) if (n) { cnt.set(c, (cnt.get(c) ?? 0) + n); if (!first.has(c)) first.set(c, li); } });
    // VÒNG NGOÀI TRƯỚC (như Ant — GetColorPriorityFromOuterRings): màu lộ ở lớp ngoài hơn đứng trước,
    // cùng lớp thì màu nhiều mẩu trước. (Bản cũ chỉ xếp theo số mẩu → L33 cả 4 đầu cột là màu bên
    // trong, bot thua ngay khi chưa ăn được gì.)
    for (const [c, n] of [...cnt].sort((a, b) => first.get(a[0]) - first.get(b[0]) || b[1] - a[1])) {
      let left = n;
      const k = Math.ceil(n / cap); let size = Math.ceil(n / k);
      if (size >= 10) size = Math.max(5, Math.round(size / 5) * 5); // bội số 5 như Ant
      while (left > 0) { const t = left - size < Math.max(4, size * 0.4) ? left : Math.min(size, left); out.push({ color: c, count: t, layer: i }); left -= t; }
    }
  }
  for (let i = 0; i < out.length; i++) { // khối vụn nhập vào khối cùng màu phía sau (vô hại)
    if (out[i].count >= minSize) continue;
    let j = out.findIndex((o, k) => k > i && o.color === out[i].color);
    if (j < 0) j = out.findLastIndex((o, k) => k < i && o.color === out[i].color);
    if (j < 0) continue;
    out[j].count += out[i].count; out.splice(i, 1); i--;
  }
  return out;
}

function rngFrom(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }

/** Đảo màu một chút: hoán đổi vài cặp khối kề nhau khác màu. */
function jitter(q, swaps, rng) {
  const out = q.map((c) => ({ ...c }));
  for (let t = 0; t < swaps; t++) {
    const i = 1 + Math.floor(rng() * (out.length - 2));
    if (out[i].color !== out[i + 1].color) [out[i], out[i + 1]] = [out[i + 1], out[i]];
  }
  return out;
}

/**
 * CHÔN: ở mốc `at` (tỉ lệ hàng khối), kéo `pull` khối của các màu BÊN TRONG (màu chỉ lộ ra sau
 * mốc) lên ngay mốc đó, và đẩy các khối màu NGĂN CÁCH quanh mốc ra sau `push` vị trí.
 */
function bury(q, at, pull, push, keys, rng) {
  const out = q.map((c) => ({ ...c }));
  const pos = Math.round(at * out.length);
  const keySet = new Set(keys);
  const later = [];
  for (let i = pos + 1; i < out.length; i++) if (!keySet.has(out[i].color)) later.push(i);
  // ưu tiên khối ở xa (màu thật sự nằm sâu)
  later.sort((a, b) => b - a);
  const take = later.slice(0, pull).sort((a, b) => b - a).map((i) => out.splice(i, 1)[0]);
  out.splice(pos, 0, ...take.reverse());
  if (push > 0) {
    for (let i = pos + take.length + 3; i >= Math.max(0, pos - 2); i--) {
      if (!out[i] || !keySet.has(out[i].color)) continue;
      const [b] = out.splice(i, 1);
      out.splice(Math.min(out.length, i + push + Math.floor(rng() * 2)), 0, b);
    }
  }
  return out;
}

/** Mốc LỘ ĐẦU của từng màu: tỉ lệ miếng đã bóc (theo lớp bóc) trước lớp đầu tiên màu đó có miếng lộ. */
function firstExposure(layers) {
  const total = layers.reduce((a, Lr) => a + [...Lr.values()].reduce((x, y) => x + y, 0), 0);
  const fe = new Map(); let acc = 0;
  for (const Lr of layers) {
    for (const [c, n] of Lr) if (n > 0 && !fe.has(c)) fe.set(c, acc / total);
    acc += [...Lr.values()].reduce((x, y) => x + y, 0);
  }
  return fe;
}

/**
 * CHÔN SÂU (đòn bẩy thật của game cũ: "thứ tự khối theo độ sâu"): ở mốc `at` của hàng, kéo `pull`
 * khối có màu CHƯA LỘ ở tiến độ đó (mốc lộ đầu > tiến độ + 8%) lên ngay mốc — vào ô chờ là phải
 * ngồi đó tới khi màu của nó lộ ra. Ưu tiên màu sâu nhất. Không có màu nào chưa lộ → giữ nguyên.
 */
function buryDeep(q, at, pull, fe) {
  const out = q.map((c) => ({ ...c }));
  const total = out.reduce((a, c) => a + c.count, 0);
  const pos = Math.round(at * out.length);
  let acc = 0; for (let i = 0; i < pos; i++) acc += out[i].count;
  const p = acc / total;
  const idx = [];
  for (let i = pos; i < out.length; i++) if ((fe.get(out[i].color) ?? 0) > p + 0.08) idx.push(i);
  idx.sort((a, b) => (fe.get(out[b].color) - fe.get(out[a].color)) || a - b);
  const take = idx.slice(0, pull).sort((a, b) => b - a).map((i) => out.splice(i, 1)[0]);
  out.splice(pos, 0, ...take.reverse());
  return out;
}

/** ĐẢO THEO CỬA SỔ: mỗi khối có thể lên trước tối đa ~W khối (khoá = vị trí + rng·W). */
function shuffleWindow(q, W, rng) {
  if (!W) return q.map((c) => ({ ...c }));
  return q.map((c, i) => ({ c: { ...c }, k: i + rng() * W })).sort((a, b) => a.k - b.k).map((o) => o.c);
}

/**
 * CHÔN SÂU THEO MỐC LỘ: d lần, lấy màu lộ muộn (mốc lộ đầu ≥ 10%, sâu nhất trước, xoay vòng),
 * đưa khối SỚM NHẤT của màu đó lên chỗ tiến độ ≈ mốc lộ × frac — khối vào ô chờ rồi phải ngồi
 * chờ (1 − frac)·mốc lộ của bàn.
 */
function buryByExposure(q, d, fe, frac) {
  const out = q.map((c) => ({ ...c }));
  const deep = [...fe].filter(([, v]) => v >= 0.1).sort((a, b) => b[1] - a[1]).map(([c]) => c);
  if (!deep.length) return out;
  const total = out.reduce((a, c) => a + c.count, 0);
  const moved = new Set();
  for (let k = 0; k < d; k++) {
    const c = deep[k % deep.length];
    const i = out.findIndex((o, j) => o.color === c && !moved.has(o));
    if (i < 0) continue;
    const [b] = out.splice(i, 1);
    const goal = fe.get(c) * frac * total;
    let acc = 0, pos = 0;
    while (pos < out.length && acc + out[pos].count <= goal) acc += out[pos++].count;
    out.splice(Math.min(pos, i), 0, b);
    moved.add(b);
  }
  return out;
}

/**
 * NGĂN CÁCH: ở mốc `at`, kéo `pull` khối của màu BỊ NHỐT sau màu ngăn cách (xa nhất trước) lên ngay
 * mốc, và dồn khối màu ngăn cách quanh mốc ra sau `push`.
 */
function buryKey(q, at, pull, push, keys, isInner, rng) {
  let out = q.map((c) => ({ ...c }));
  const total = out.reduce((a, c) => a + c.count, 0);
  const pos = Math.round(at * out.length);
  let acc = 0; for (let i = 0; i < pos; i++) acc += out[i].count;
  const p = acc / total, keySet = new Set(keys);
  const idx = [];
  for (let i = pos; i < out.length; i++) if (!keySet.has(out[i].color) && isInner(out[i].color)) idx.push(i);
  idx.sort((a, b) => b - a);
  const take = idx.slice(0, pull).sort((a, b) => b - a).map((i) => out.splice(i, 1)[0]);
  out.splice(pos, 0, ...take.reverse());
  if (push > 0) for (let i = pos + take.length + 3; i >= Math.max(0, pos - 2); i--) {
    if (!out[i] || !keySet.has(out[i].color)) continue;
    const [b] = out.splice(i, 1);
    out.splice(Math.min(out.length, i + push + Math.floor(rng() * 2)), 0, b);
  }
  return out;
}

/**
 * MÀU NGĂN CÁCH Ở CHÍNH TRONG TRANH (user 2026-11-22: "đừng dùng viền ngoài nhiều, nên dùng 1 màu viền
 * ở chính trong ảnh của nó"): nếu không ai ăn các màu `keys`, ăn hết mọi thứ khác ăn được — mỗi màu
 * còn lại bao nhiêu miếng bị NHỐT. Màu nhốt được nhiều nhất = màu ngăn cách thật của tranh.
 */
function lockedBy(fresh, colors, keys, pieceCount) {
  const w = fresh(), taken = new Map(), ks = new Set(keys);
  let moved = true;
  while (moved) {
    moved = false;
    for (const c of colors) { if (ks.has(c)) continue; while (w.take(c)) { taken.set(c, (taken.get(c) ?? 0) + 1); moved = true; } }
  }
  const locked = new Map();
  for (const c of colors) if (!ks.has(c)) locked.set(c, pieceCount.get(c) - (taken.get(c) ?? 0));
  return locked;
}

/**
 * KHUÔN XẾP COLONY (user 2026-11-22: "độ khó lấy lần lượt theo level 5,10,15… của Colony làm mẫu"): đọc level
 * N của Colony Flow (Manythings/ref-games/colonyflow/levels_json), xếp màu của họ theo ĐỘ SÂU (vòng bóc lộ đầu),
 * xếp màu của mình cũng vậy, ghép màu cùng HẠNG độ sâu; giữ nguyên thứ tự súng từng cột, tỉ lệ cỡ, cặp nối
 * cùng cột. Màu của mình không ghép được với súng nào thì đi chung ô của màu Colony gần hạng nhất.
 */
function colonyTemplate(n, colors, fe, pieceCount) {
  const file = `Manythings/ref-games/colonyflow/levels_json/Level_${n}.json`;
  if (!fs.existsSync(file)) return null;
  const j = JSON.parse(fs.readFileSync(file, "utf8"));
  const W = j.SizeY, H = j.SizeX, N = W * H, g = new Int16Array(N).fill(-1);
  for (const cd of j.ColorData) for (const id of cd.CubeDataIds) g[id] = cd.ColorIndex;
  // bóc theo vòng trên lưới của họ
  const round = new Int32Array(N).fill(-1), alive = Uint8Array.from(g, (v) => (v >= 0 ? 1 : 0)), open = new Uint8Array(N);
  const nbr = (p) => { const x = p % W, y = (p / W) | 0, r = []; if (x > 0) r.push(p - 1); if (x < W - 1) r.push(p + 1); if (y > 0) r.push(p - W); if (y < H - 1) r.push(p + W); return r; };
  const flood = (seeds) => { const st = seeds.slice(); while (st.length) { const p = st.pop(); if (open[p] || alive[p]) continue; open[p] = 1; st.push(...nbr(p)); } };
  const border = []; for (let x = 0; x < W; x++) border.push(x, (H - 1) * W + x); for (let y = 0; y < H; y++) border.push(y * W, y * W + W - 1);
  flood(border);
  for (let r = 0; r < 500; r++) {
    const ex = []; for (let p = 0; p < N; p++) if (alive[p] && (border.includes(p) || nbr(p).some((q) => open[q]))) ex.push(p);
    if (!ex.length) break;
    for (const p of ex) { alive[p] = 0; round[p] = r; } flood(ex);
  }
  const cDepth = new Map(); for (let p = 0; p < N; p++) if (g[p] >= 0) cDepth.set(g[p], Math.min(cDepth.get(g[p]) ?? 1e9, round[p]));
  const theirs = [...cDepth].sort((a, b) => a[1] - b[1]).map(([c]) => c), ours = [...colors].sort((a, b) => (fe.get(a) ?? 0) - (fe.get(b) ?? 0));
  const rk = (arr, i) => (arr.length > 1 ? i / (arr.length - 1) : 0);
  const map = new Map(); theirs.forEach((tc, i) => { let best = ours[0], bd = 9; ours.forEach((oc, k) => { const d = Math.abs(rk(theirs, i) - rk(ours, k)); if (d < bd) { bd = d; best = oc; } }); map.set(tc, [best]); });
  for (const [k, oc] of ours.entries()) if (![...map.values()].some((v) => v.includes(oc))) {
    let bt = theirs[0], bd = 9; theirs.forEach((tc, i) => { const d = Math.abs(rk(theirs, i) - rk(ours, k)); if (d < bd) { bd = d; bt = tc; } }); map.get(bt).push(oc);
  }
  // cột (≤ 4): gộp cột dư vào cột cuối
  let lanes = j.MapElevatorData.map((e, li) => e.GunDatas.map((gd, gi) => ({ tc: gd.ColorIndex, b: gd.BulletCount, li, gi })));
  while (lanes.length > 4) { const extra = lanes.pop(); lanes[lanes.length - 1].push(...extra); }
  const link = new Map(); (j.LinkedGuns || []).forEach((grp, k) => { const ids = grp.Ids; if (ids.length === 2 && ids[0].ElevatorId === ids[1].ElevatorId && Math.abs(ids[0].GunId - ids[1].GunId) === 1) for (const r of ids) link.set(r.ElevatorId + ":" + r.GunId, k); });
  // tổng đạn mỗi màu Colony → chia miếng của màu mình theo tỉ lệ đạn
  const slotsOf = new Map(); for (const L of lanes) for (const gun of L) for (const oc of map.get(gun.tc)) { if (!slotsOf.has(oc)) slotsOf.set(oc, []); slotsOf.get(oc).push(gun); }
  const sizeOf = new Map();
  for (const [oc, gs] of slotsOf) {
    const tot = gs.reduce((a, x) => a + x.b, 0), want = pieceCount.get(oc) ?? 0; let left = want;
    gs.forEach((gun, i) => { let v = i === gs.length - 1 ? left : Math.max(1, Math.round((gun.b / tot) * want)); v = Math.min(v, left - (gs.length - 1 - i)); sizeOf.set(gun.li + ":" + gun.gi + ":" + oc, v); left -= v; });
  }
  const per = lanes.map((L) => { const out = []; for (const gun of L) for (const oc of map.get(gun.tc)) { const v = sizeOf.get(gun.li + ":" + gun.gi + ":" + oc); if (v > 0) out.push({ color: oc, count: v, pid: link.get(gun.li + ":" + gun.gi) }); } return out; });
  // cân cột để chia xen kẽ i % LANES vẫn đúng thứ tự từng cột
  for (let guard = 0; guard < 200; guard++) { const lens = per.map((L) => L.length), mx = Math.max(...lens), mn = Math.min(...lens); if (mx - mn <= 1) break; per[lens.indexOf(mn)].push(per[lens.indexOf(mx)].pop()); }
  const q = []; const mx = Math.max(...per.map((L) => L.length));
  for (let r = 0; r < mx; r++) for (const L of per) if (L[r]) q.push(L[r]);
  // cặp nối: chỉ giữ cặp liền nhau cùng cột, khác màu
  let next = 0; const pidMap = new Map();
  for (let i = 0; i < q.length; i++) { const a = q[i]; if (a.pid == null) continue; const b = q[i + per.length]; if (b && b.pid === a.pid && b.color !== a.color && !pidMap.has(a.pid)) { pidMap.set(a.pid, next); a.pairId = next; b.pairId = next; next++; } }
  for (const c of q) delete c.pid;
  return { q, lanes: per.length };
}

/**
 * GỠ CỤM MÀU (user 2026-11-22: "đừng để 1 hàng có 3 màu giống nhau nhiều quá, đặc biệt là hàng đầu" — KHÔNG
 * cần cấm hai khối cùng màu cạnh nhau): trong mỗi HÀNG (các khối cùng độ sâu ở các cột) không màu nào được
 * xuất hiện ≥3 lần. Khối thừa đổi chỗ với khối gần nhất cùng cột ở các hàng sau (≤3 hàng) có màu chưa đủ 2 ở
 * hàng này. Không đụng khối nối dây. Làm từ hàng đầu xuống.
 */
function declump(q, lanes) {
  const out = q.map((c) => ({ ...c }));
  const rows = Math.ceil(out.length / lanes);
  for (let r = 0; r < rows; r++) {
    for (let guard = 0; guard < 8; guard++) {
      const idx = []; for (let l = 0; l < lanes; l++) { const i = r * lanes + l; if (out[i]) idx.push(i); }
      const cnt = new Map(); for (const i of idx) cnt.set(out[i].color, (cnt.get(out[i].color) ?? 0) + 1);
      const over = [...cnt].find(([, v]) => v >= 3);
      if (!over) break;
      const i = idx.filter((k) => out[k].color === over[0] && out[k].pairId == null).pop();
      if (i == null) break;
      let done = false;
      for (let d = 1; d <= 3 && !done; d++) {
        const j = i + d * lanes;
        if (!out[j] || out[j].pairId != null || (cnt.get(out[j].color) ?? 0) >= 2) continue;
        const t = out[i]; out[i] = out[j]; out[j] = t; done = true;
      }
      if (!done) break;
    }
  }
  return out;
}

/** Màu ngăn cách tự đoán: màu có nhiều miếng lộ nhất ở lớp bóc quanh mốc `at` (theo miếng đã ăn). */
function guessKeys(layers, at) {
  const total = layers.reduce((a, Lr) => a + [...Lr.values()].reduce((x, y) => x + y, 0), 0);
  let acc = 0;
  for (const Lr of layers) {
    const n = [...Lr.values()].reduce((x, y) => x + y, 0);
    if (acc + n >= at * total) return [[...Lr].sort((a, b) => b[1] - a[1])[0][0]];
    acc += n;
  }
  return [];
}

/**
 * Nhóm liên kết (như "xe đôi / xe ba" của game cũ): `tw` cặp đôi + `tri` bộ ba, mỗi nhóm là các
 * khối DỌC cùng một cột (i, i+LANES, i+2·LANES — không bao giờ giãn dây, LEVEL-DESIGN §1.3), khác
 * màu nhau, mỗi khối ≥ 8, đặt quanh hồi thắt (25–70% hàng).
 */
function addGroups(q, tw, tri, rng) {
  const out = q.map((c) => ({ ...c }));
  let pid = 0;
  const lo = Math.floor(out.length * 0.25), hi = Math.floor(out.length * 0.7);
  const want = [...Array(tri).fill(3), ...Array(tw).fill(2)];
  for (const size of want) {
    for (let tries = 0; tries < 80; tries++) {
      const i = lo + Math.floor(rng() * Math.max(1, hi - lo));
      const idx = Array.from({ length: size }, (_, k) => i + k * LANES);
      const ms = idx.map((k) => out[k]);
      if (ms.some((m) => !m || m.pairId != null || m.count < 8)) continue;
      if (new Set(ms.map((m) => m.color)).size < size) continue;
      for (const m of ms) m.pairId = pid;
      pid++;
      break;
    }
  }
  return out;
}

// ---- chạy ---------------------------------------------------------------------------------------
const only = process.env.LEVELS ? new Set(process.env.LEVELS.split(",").map(Number)) : null;
const outFile = "src/levels/crumb.json";
const writeFile = process.env.OUT || outFile; // OUT=… để thử mà không đụng bản game đang chạy
const result = only && fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, "utf8")) : {};
const PREVIEW = process.env.PREVIEW;
const N_MEASURE = Number(process.env.N || 50);

for (const [ns, cfg] of Object.entries(L)) {
  const n = Number(ns);
  if (only && !only.has(n)) continue;
  const ant = ANT[cfg.antAs ?? n]; // antAs: level đưa từ chỗ khác sang giữ thông số Ant của chỗ cũ
  if (ant) {
    cfg.lanes = cfg.forceLanes ?? Math.min(4, ant[0]);
    // số màu ≈ Ant + 2 cho tranh đẹp (L1-3: 6/7/8)
    cfg.maxColors = Math.max(5, Math.min(cfg.tier === "hard" ? 9 : 7, ant[6] + 1)); // bớt rối: 5-7 màu (khó ≤9)
    if (cfg.colors) cfg.maxColors = cfg.colors; // đặt tay số màu cho tranh bị nhoè khi ép ít màu
    if (cfg.src.startsWith(REFG)) cfg.maxColors = 99; // tranh game tham khảo đã gọn sẵn — giới hạn màu làm lệch màu (túi xách cá hồi → nâu)
    cfg.links = ant[3]; cfg.hiddenN = ant[4];
    // user 2026-11-22: "độ khó sàn 25% nghĩa là vài level khó, khó nhất là 25% (các level chia hết cho 5).
    // Còn các level khác vẫn dễ từ 50-100%".
    // TĂNG ĐỘ KHÓ (user 2026-11-22: "chơi nhiều level thấy dễ quá, cần tăng độ khó lên"), đo trên THƯỚC GỘP:
    // L1-3 dễ; màn thường ~70 (màn ngay sau màn khó ~80); màn khó (chia hết cho 5) ~30, sàn 25.
    if (!cfg.keepTarget) cfg.target = n <= 3 ? 100 : n % 5 === 0 ? Math.max(25, Math.min(45, ant[5])) : n % 5 === 1 ? 80 : 70; // màn khó: theo level Colony cùng số, kẹp 25-45
  }
  LANES = cfg.lanes ?? 4;
  const img = await loadImage(cfg.src);
  let pal, bgId;
  if (cfg.old != null) {
    const o = OLD[cfg.old];
    pal = [...new Set(o.board.filter((v) => v >= 0 && v < 90))].sort((a, b) => a - b);
    // màu nền cũ = màu hay gặp nhất trên viền bàn cũ (bỏ ô trống)
    const W = o.cols, H = o.rows, cnt = new Map(); let empty = 0;
    for (let i = 0; i < W * H; i++) { const x = i % W, y = (i / W) | 0; if (x && y && x < W - 1 && y < H - 1 && x > 2 && y > 2 && x < W - 3 && y < H - 3) continue; const v = o.board[i]; if (v < 0) empty++; else cnt.set(v, (cnt.get(v) ?? 0) + 1); }
    const top = [...cnt].sort((a, b) => b[1] - a[1])[0];
    bgId = cfg.bg ?? (!top || empty > top[1] ? -1 : top[0]);
  } else {
    pal = cfg.pal ?? autoPalette(img, cfg.maxColors ?? 99);
    bgId = cfg.bg ?? -1;
  }
  const px = rasterize(img, pal, cfg.sky || cfg.outline != null ? -1 : bgId, cfg.margin ?? 3);
  if (cfg.outline != null && !cfg.sky && bgId >= 0) cfg.sky = [bgId, bgId, 1]; // nền cũ có màu: vẽ viền trước rồi mới phủ nền
  // THÊM MÀU cho tranh cũ ít màu (user 2026-11-22: "cách điều chỉnh là thêm màu…"):
  //  sky: [màu trời, màu đất, mốc] — nền trống phủ 2 dải (trên/dưới mốc theo chiều cao).
  //  frame: { w, map } — điểm ảnh cách mép < w đổi màu theo map (viền khác màu bên trong).
  //  outline: id — VIỀN STICKER quanh hình (điểm nền cách hình ≤ outlineW px). Viền bao kín hình nên
  //  là MÀU NGĂN CÁCH tự nhiên: màu bên trong chưa lộ cho tới khi viền bị phá (đo 2026-11-22: tranh
  //  không có màu bao quanh thì sau ~20% màu nào cũng lộ, bot thắng 92-100% dù chôn/đảo kiểu gì).
  if (cfg.outline != null) {
    const ow = cfg.outlineW ?? 3, src = Int16Array.from(px);
    for (let i = 0; i < F * F; i++) {
      const isBg = (v) => v < 0 || v === cfg.outlineBg; // outlineBg: màu nền vẽ sẵn trong ảnh (tranh mới nền liền)
      if (!isBg(src[i])) continue;
      const x = i % F, y = (i / F) | 0; let hit = false;
      for (let dy = -ow; dy <= ow && !hit; dy++) for (let dx = -ow; dx <= ow && !hit; dx++) {
        if (dx * dx + dy * dy > ow * ow + 1) continue;
        const xx = x + dx, yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < F && yy < F && !isBg(src[yy * F + xx])) hit = true;
      }
      if (hit) px[i] = cfg.outline;
    }
  }
  if (cfg.sky) { const [top, low, at] = cfg.sky; for (let i = 0; i < F * F; i++) if (px[i] < 0) px[i] = ((i / F) | 0) < at * F ? top : low; }
  if (cfg.frame) for (let i = 0; i < F * F; i++) {
    const x = i % F, y = (i / F) | 0;
    if (Math.min(x, y, F - 1 - x, F - 1 - y) < cfg.frame.w && cfg.frame.map[px[i]] != null) px[i] = cfg.frame.map[px[i]];
  }
  if (cfg.sky || cfg.frame || cfg.outline != null) pal = [...new Set([...pal, ...(cfg.sky ?? []).slice(0, 2), ...Object.values(cfg.frame?.map ?? {}), ...(cfg.outline != null ? [cfg.outline] : [])])].sort((x, y) => x - y);
  // BỚT RỐI MẮT (user 2026-11-22: "tranh nghệ thuật hiện tại… nhìn rối mắt quá"): tranh không trơn được
  // lọc đa số 3×3 (giữ nguyên NÉT VIỀN tối nhất) rồi xoá mảng < 14 px (chấm bi, hoa văn nền li ti).
  if (!cfg.plain) { modeFilter(px, darkestOf(pal)); despeckle(px, 14); }
  else despeckle(px, 5); // chấm lẻ < 5 px nhập vào màu xung quanh
  const { pieces, pid } = buildPieces(px, F, F, BLOCK);
  // SỐ KHỐI ≈ số súng của level Ant cùng số → cỡ khối = số mẩu / số súng (bội số 5).
  if (ant) cfg.cap = Math.max(15, Math.min(60, Math.round((pieces.length / ant[1]) * 1.15 / 5) * 5));
  const colors = [...new Set(pieces.map((p) => p.color))];
  const fresh = makeWorld(px, pieces, pid);
  const layers = peel(fresh, colors);
  const rng = rngFrom(n * 7919);
  if (process.env.MEASURE_ONLY) { // đo hàng khối ĐANG có trong crumb.json (cùng tranh) rồi bỏ qua
    const cur = JSON.parse(fs.readFileSync(outFile, "utf8"))[n];
    const enc0 = Array.from(px, (v) => (v < 0 ? "." : String.fromCharCode(97 + v))).join("");
    if (!cur || cur.px !== enc0) { console.log(`L${n}: tranh khác bản đang có — bỏ qua`); continue; }
    const m = measure(fresh, cur.chests, N_MEASURE * 3, n * 4243);
    LANES = cur.lanes ?? 4;
    const mt = measureTimed(fresh, cur.chests, N_MEASURE, n * 4243);
    console.log(`L${n} hiện tại: ${pieces.length} miếng, ${cur.chests.length} khối, ${colors.length} màu, đôi ${new Set(cur.chests.filter((c) => c.pairId != null).map((c) => c.pairId)).size} — tức thời ${m.win}% · thời gian ${mt}% · TB ${Math.round((m.win + mt) / 2)}%, thua ở ${m.lossAt ?? "-"}%`);
    continue;
  }

  // Thang nấc (user 2026-11-22: "dễ quá… X − 30%, tối thiểu 10%; cách điều chỉnh là thêm màu hoặc
  // thêm khối (chia nhỏ khối), chôn màu, thêm màu đôi… như game cũ"). Các trục:
  //   wave (gộp mấy lớp bóc một đợt) × CỠ KHỐI (cap, 0.7cap, 0.5cap — chia nhỏ = nhiều khối hơn)
  //   × ĐẢO màu (15%/30% số khối) × CHÔN SÂU (buryDeep: kéo khối có màu CHƯA LỘ lên sớm — chôn
  //   kiểu cũ kéo khối màu đã lộ ở chỗ khác nên đo ra vẫn 92-100%) × KHỐI ĐÔI / KHỐI BA.
  // Lọc nhanh mọi nấc (16 ván/mức chơi), đo kỹ 8 nấc gần mục tiêu nhất, chọn nấc gần nhất có
  // nhân chứng thắng.
  const cands = [];
  const light = cfg.tier === "light", hard = cfg.tier === "hard";
  const waves = light ? [3, 2] : [3, 2, 1];
  // squeeze: tranh không có màu bao (bot 100% dù chôn kiểu gì) → khối TO hơn (chiếm ô lâu hơn — mô hình thời gian thấy) + 3 cột
  const caps = light ? [cfg.cap, Math.round(cfg.cap * 0.75)] : cfg.squeeze ? [Math.round(cfg.cap * 1.6), Math.round(cfg.cap * 1.3), cfg.cap] : [cfg.cap, Math.round(cfg.cap * 0.7)];
  // nhóm liên kết: [số cặp đôi, số bộ ba]. Khối đôi từ L4, khối ba từ L12 (như game cũ: tính năng mở dần).
  // Cặp đôi như Ant: đúng ~số cặp của level Ant cùng số (±1), chỉ CẶP (Ant 94% là cặp), từ L14.
  const kL = Math.min(5, cfg.links ?? 0);
  const groups = light || !kL ? [[0, 0]] : [...new Set([Math.max(1, kL - 1), kL, kL + 1])].map((k) => [k, 0]);
  const fe = firstExposure(layers);
  // MỌI tier dùng cơ chế "màu ngăn cách" của level khó (đo 2026-11-22: đảo/chôn kiểu khác — kể cả
  // đảo gần như ngẫu nhiên — vẫn để bot thắng 92-100%, vì luôn còn màu lộ): ở mốc at, khối màu
  // BÊN TRONG kéo lên (pull), khối màu NGĂN CÁCH (keys; tự đoán = màu lộ nhiều nhất quanh mốc)
  // dồn ra sau (push), thêm chôn sâu theo mốc lộ. Thường/nhẹ dùng thang nhẹ hơn.
  // Màu ngăn cách: màu (không phải NỀN) mà giữ nó lại thì nhốt nhiều miếng nhất. Nền = màu chiếm > 30%
  // mép tranh hoặc dải trời/đất thêm vào. Level khó có keys đặt tay thì giữ.
  const pieceCount = new Map(); for (const P of pieces) pieceCount.set(P.color, (pieceCount.get(P.color) ?? 0) + 1);
  const edge = new Map(); let edgeN = 0;
  for (let i = 0; i < F * F; i++) { const x = i % F, y = (i / F) | 0; if (x && y && x < F - 1 && y < F - 1) continue; edgeN++; if (px[i] >= 0) edge.set(px[i], (edge.get(px[i]) ?? 0) + 1); }
  const isBgCol = (c) => (edge.get(c) ?? 0) > 0.3 * edgeN || (cfg.sky ?? []).slice(0, 2).includes(c);
  const lockScore = colors.filter((c) => !isBgCol(c)).map((c) => ({ c, n: [...lockedBy(fresh, colors, [c], pieceCount).values()].reduce((a, b) => a + b, 0) })).sort((a, b) => b.n - a.n);
  const nKeys = (cfg.at ?? [0]).length;
  let keysAll = cfg.keys ?? lockScore.slice(0, nKeys).filter((k) => k.n > 0).map((k) => k.c);
  if (!cfg.keys && (lockScore[0]?.n ?? 0) < 0.15 * pieces.length) {
    // Không màu nào BÊN TRONG nhốt được ≥15% bàn → dùng MÀU NỀN làm cổng ngoài như Ant (nền liền một màu).
    const bgC = colors.filter((c) => isBgCol(c) && !(cfg.sky ?? []).slice(0, 2).includes(c)).map((c) => ({ c, n: [...lockedBy(fresh, colors, [c], pieceCount).values()].reduce((x, y) => x + y, 0) })).sort((x, y) => y.n - x.n)[0];
    if (bgC && bgC.n > (lockScore[0]?.n ?? 0)) keysAll = [bgC.c, ...keysAll].slice(0, nKeys);
  }
  if (!cfg.keys && [...lockedBy(fresh, colors, keysAll, pieceCount).values()].reduce((a, b) => a + b, 0) < 0.15 * pieces.length) {
    // CẶP MÀU làm cổng (vd. nền 2 mảng trời/đất bao kín chủ thể) khi không màu đơn nào nhốt đủ 15%.
    let bestPair = null, bestN = -1;
    for (let i = 0; i < colors.length; i++) for (let j = i + 1; j < colors.length; j++) {
      const nL = [...lockedBy(fresh, colors, [colors[i], colors[j]], pieceCount).values()].reduce((a, b) => a + b, 0);
      if (nL > bestN) { bestN = nL; bestPair = [colors[i], colors[j]]; }
    }
    if (bestPair && bestN >= 0.15 * pieces.length) keysAll = bestPair;
  }
  cfg.keysUsed = keysAll;
  const lockedNow = lockedBy(fresh, colors, keysAll, pieceCount);
  const inner = new Set([...lockedNow].filter(([c, n]) => n >= 0.5 * pieceCount.get(c)).map(([c]) => c));
  cfg.lockedPct = Math.round((100 * [...lockedNow.values()].reduce((a, b) => a + b, 0)) / pieces.length);
  const keyFe = Math.min(...keysAll.map((k) => fe.get(k) ?? 0.3));
  const ats = cfg.at ?? [Math.min(0.6, Math.max(0.15, keyFe + 0.05))];
  const low = cfg.target <= 40;
  const front = hard && Math.min(...ats) < 0.1; // kiểu Colony: thắt ngay đầu hàng
  const P = hard ? { pulls: front ? [2, 3, 4, 6, 8] : cfg.wide || low ? [4, 6, 8, 10, 12] : [2, 4, 6, 8], pushes: front ? [2, 4, 6, 8] : low ? [0, 4, 8, 12] : [0, 4], deep: low ? [0, 2, 4] : [0, 2], W: [4] }
    : light ? { pulls: [0, 1, 2, 3], pushes: [0, 2], deep: [0, 1], W: [3] }
    : { pulls: cfg.pulls ?? (low ? [2, 4, 6, 8, 10] : [0, 2, 4, 6, 8, 10]), pushes: [0, 3, 6], deep: [0, 2], W: cfg.W ?? [3] }; // rộng hơn: bot chọn miếng như hamster (bóc lớp) nên dễ hơn trước
  for (const wave of light ? [3, 2] : !hard ? [3] : waves) for (const cap of caps) {
    const base = baseQueue(layers, wave, cap, Math.min(8, Math.floor(cap / 2)));
    for (const W of P.W) {
      const j = shuffleWindow(base, W, rng);
      const tag0 = `w${wave} cỡ${cap} đảo${W}`;
      const ladder = [];
      for (const pull of P.pulls) for (const push of P.pushes) for (const d of P.deep) {
        if (!pull && push) continue;
        let q = j;
        if (pull) for (const at of ats) q = hard ? bury(q, at, pull, push, keysAll, rng) : buryKey(q, at, pull, push, keysAll, (c) => inner.has(c), rng);
        if (d) q = buryByExposure(q, d, fe, 0.4);
        ladder.push({ q, tag: `${tag0} kéo${pull} đẩy${push} sâu${d}` });
      }
      for (const c of ladder) for (const [tw, tri] of groups) {
        if (!tw && !tri) { cands.push(c); continue; }
        const q = addGroups(c.q, tw, tri, rngFrom(n * 31 + c.tag.length * 7 + tw * 3 + tri));
        cands.push({ q, tag: `${c.tag} đôi${tw}${tri ? ` ba${tri}` : ""}` });
      }
    }
  }
  // thua NGAY ĐẦU ván (giữa các ván thua < 8% bàn) là thiết kế hỏng — phạt nặng hơn thua sớm thường.
  // màn khó kiểu Colony thắt ngay đầu hàng nên thua SỚM là đúng ý — chỉ phạt thua NGAY (<4% bàn).
  if (cfg.colony) {
    const T = colonyTemplate(cfg.colony, colors, fe, pieceCount);
    if (T) {
      LANES = T.lanes; cfg.lanes = T.lanes;
      cands.length = 0; // CHỈ dùng khuôn Colony (+ vài biến thể đảo nhẹ) — đúng ý "lấy level Colony làm mẫu"
      // biến thể: đổi chỗ k cặp khối KHÔNG nối dây liền nhau trong cùng một cột (giữ nguyên cặp nối)
      for (const k of [0, 1, 2, 3, 5]) {
        const q = T.q.map((c) => ({ ...c })), r = rngFrom(n * 13 + k);
        for (let t = 0, done = 0; t < 200 && done < k; t++) { const i = Math.floor(r() * (q.length - LANES)); const a = q[i], b = q[i + LANES]; if (!b || a.pairId != null || b.pairId != null || a.color === b.color) continue; q[i] = b; q[i + LANES] = a; done++; }
        cands.push({ q, tag: `khuôn Colony L${cfg.colony} đổi${k}` });
      }
      // khuôn Colony + THẮT THÊM (kéo màu bị bao lên đầu, dồn màu viền xuống) — cặp nối bỏ để khỏi gãy dây
      for (const pull of [2, 4, 6, 8, 10, 12]) for (const push of [0, 3, 6, 9]) {
        let q = T.q.map(({ pairId, ...c }) => ({ ...c }));
        q = buryKey(q, 0.03, pull, push, keysAll, (c) => inner.has(c), rngFrom(n * 17 + pull * 7 + push));
        cands.push({ q, tag: `khuôn Colony L${cfg.colony} + kéo${pull} đẩy${push}` });
      }
    }
  }
  if (!hard && n >= 2) for (const c of cands) c.q = declump(c.q, LANES);
  const distOf = (m, q) => Math.abs(m.win - cfg.target) + (front ? (m.lossAt != null && m.lossAt < 4 ? 60 : 0) : (m.lossAt != null && m.lossAt < 15 ? 25 : 0) + (m.lossAt != null && m.lossAt < 8 ? 60 : 0)) + q.length * 0.15;
  // DỰNG NHANH (user 2026-11-24, L41-100: "độ khó chưa cần check"): KHÔNG đo — lấy nấc giữa thang (thường:
  // kéo4 đẩy3, khó: kéo6 đẩy4, cỡ khối chuẩn, số cặp nối như Ant) có NHÂN CHỨNG THẮNG (vẫn bảo đảm giải được).
  const FASTM = !!(process.env.FAST || cfg.fast);
  const quick = FASTM ? [] : cands.map((c) => { const m = measure(fresh, c.q, 16, n * 101); return { ...c, m, dist: distOf(m, c.q) }; });
  quick.sort((a, b) => a.dist - b.dist);
  if (process.env.DUMP) for (const c of quick) console.log(`  ${c.m.win}% thua@${c.m.lossAt ?? "-"} dist${Math.round(c.dist)} ${c.tag}`);
  let best = null;
  if (FASTM) {
    const want = hard ? "kéo6 đẩy4 sâu0" : "kéo4 đẩy3 sâu0", score = (c) => (c.tag.includes(want) ? 4 : 0) + (c.tag.includes(`cỡ${cfg.cap} `) ? 2 : 0) + (!kL || c.tag.includes(`đôi${kL}`) ? 1 : 0);
    for (const c of [...cands].sort((a, b) => score(b) - score(a))) if (witness(fresh, c.q, n * 977)) { best = { q: c.q, m: null, dist: 0, tag: c.tag + " (NHANH, chưa đo)" }; break; }
  }
  for (const c of quick.slice(0, Number(process.env.TOP || 8))) { // TOP=… đo kỹ nhiều nấc hơn
    const m0 = measure(fresh, c.q, N_MEASURE, n * 211);
    // THƯỚC GỘP (user 2026-11-22: "game cũ có cách tính winrate — thử dùng cách cũ"): (tức thời + thời gian)/2,
    // như (B+D)/2 của game cũ; B ở đây = playTimed (mô phỏng đồng thời theo nhịp, học simcore2).
    const mt = measureTimed(fresh, c.q, Math.ceil(N_MEASURE / 2), n * 223);
    const m = { ...m0, win: Math.round((m0.win + mt) / 2), inst: m0.win, timed: mt };
    const dist = distOf(m, c.q);
    if (best && dist >= best.dist) continue;
    if (!witness(fresh, c.q, n * 977)) continue;
    best = { q: c.q, m, dist, tag: c.tag };
  }
  if (!best) throw new Error(`L${n}: không nấc nào có nhân chứng thắng`);
  // Đo lại kỹ nấc đã chọn.
  const m2i = FASTM ? null : measure(fresh, best.q, N_MEASURE * 3, n * 4243), m2t = FASTM ? null : measureTimed(fresh, best.q, N_MEASURE, n * 4243);
  const m2 = FASTM ? { win: "?", inst: "?", timed: "?", lossAt: null } : { ...m2i, win: Math.round((m2i.win + m2t) / 2), inst: m2i.win, timed: m2t };
  // Khối "?" (chỉ hiện từ L10 — luật của game) cho level 10+ : 2 khối ở hồi thắt, thuần tâm lý.
  const chests = best.q.map(({ color, count, pairId }) => (pairId != null ? { color, count, pairId } : { color, count }));
  // Khối "?" như Ant: đúng số súng ẩn của level Ant cùng số, rải đều 15-85% hàng (thuần tâm lý).
  const hN = Math.min(cfg.hiddenN ?? 0, Math.floor(chests.length / 3));
  for (let h = 0; h < hN; h++) { let i = Math.round(chests.length * (0.15 + (0.7 * (h + 0.5)) / hN)); while (chests[i] && (chests[i].pairId != null || chests[i].buried)) i++; if (chests[i]) chests[i].buried = true; }

  // Bất biến ghế = miếng.
  const need = new Map(); for (const P of pieces) need.set(P.color, (need.get(P.color) ?? 0) + 1);
  const have = new Map(); for (const c of chests) have.set(c.color, (have.get(c.color) ?? 0) + c.count);
  for (const [c, v] of need) if (have.get(c) !== v) throw new Error(`L${n} màu ${c}: ${have.get(c)} ghế / ${v} miếng`);

  const enc = Array.from(px, (v) => (v < 0 ? "." : String.fromCharCode(97 + v))).join("");
  result[n] = { w: F, h: F, block: BLOCK, px: enc, chests, lanes: LANES, bays: BAYS, ...(cfg.label ? { tier: cfg.label } : {}) }; // label: nhãn HARD/SUPER HARD đi theo bàn
  const keyTxt = cfg.keysUsed ? ` · màu ngăn cách: ${cfg.keysUsed.map((k) => NAMES[k]).join("+") || "không có"} (nhốt ${cfg.lockedPct}% bàn)` : "";
  console.log(`L${n} [${cfg.tier}] ${pieces.length} miếng, ${chests.length} khối, màu: ${pal.map((k) => NAMES[k]).join("/")}${keyTxt} — nấc ${best.tag}: bot ${m2.win}% [tức thời ${m2.inst} · thời gian ${m2.timed}] (mục tiêu ${cfg.target}), thua ở ${m2.lossAt ?? "-"}% bàn · màu lộ muộn: ${[...firstExposure(layers)].filter(([, v]) => v > 0.05).map(([c, v]) => NAMES[c] + "@" + Math.round(v * 100) + "%").join(" ") || "không"}`);

  if (PREVIEW) {
    const S = 3, buf = Buffer.alloc(F * S * F * S * 3);
    for (let y = 0; y < F * S; y++) for (let x = 0; x < F * S; x++) {
      const v = px[((y / S) | 0) * F + ((x / S) | 0)], c = v < 0 ? 0xf3e4c8 : COLORS[v], o = (y * F * S + x) * 3;
      buf[o] = c >> 16; buf[o + 1] = (c >> 8) & 255; buf[o + 2] = c & 255;
    }
    await sharp(buf, { raw: { width: F * S, height: F * S, channels: 3 } }).png().toFile(path.join(PREVIEW, `L${String(n).padStart(2, "0")}.png`));
  }
}
// HÀNG KHỐI USER SỬA TAY (trang /editor = tools/crumb-editor.html → src/levels/crumb-manual.json): dựng lại
// level KHÔNG được xoá bản sửa tay. Tranh còn y nguyên (chữ ký FNV-1a như vite.config.ts) → áp lại chests/lanes/bays
// của user. Cố ý thay hàng tay bằng hàng mới: IGNORE_MANUAL=7,9 (hoặc =1 cho mọi level).
{
  const manFile = process.env.MANUAL || path.join(path.dirname(outFile), "crumb-manual.json"); // MANUAL=… chỉ để thử
  const man = fs.existsSync(manFile) ? JSON.parse(fs.readFileSync(manFile, "utf8")) : {};
  const ign = process.env.IGNORE_MANUAL === "1" ? null : new Set((process.env.IGNORE_MANUAL ?? "").split(",").filter(Boolean).map(Number));
  const sig = (s) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16); };
  for (const [k, m] of Object.entries(man)) {
    const L = result[k]; if (!L) continue;
    const n = Number(k), rebuilt = !only || only.has(n);
    if (ign === null || ign.has(n)) { if (rebuilt) console.log(`⚠ L${n}: BỎ hàng khối user sửa tay (${m.savedAt}) theo IGNORE_MANUAL`); continue; }
    if (sig(L.px) !== m.pxSig) { if (rebuilt) console.log(`⚠ L${n}: tranh đã đổi → hàng khối user sửa tay (${m.savedAt}) không áp được, dùng hàng mới dựng`); continue; }
    if (rebuilt && JSON.stringify([L.chests, L.lanes, L.bays]) !== JSON.stringify([m.chests, m.lanes, m.bays])) console.log(`⚠ L${n}: GIỮ hàng khối user sửa tay (${m.savedAt}) thay cho hàng vừa dựng — muốn dùng hàng mới: IGNORE_MANUAL=${n}`);
    Object.assign(L, { chests: m.chests, lanes: m.lanes, bays: m.bays });
  }
}
if (!process.env.MEASURE_ONLY) fs.writeFileSync(writeFile, JSON.stringify(result));
console.log("→", writeFile, Object.keys(result).length, "level");
