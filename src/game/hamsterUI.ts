// BỘ GIAO DIỆN THEO THEME HAMSTER (user 2026-11-24: "design cả menu lại cho đẹp với hợp với theme
// hơn", "design lại pop-up khi thua (Revive) cho đẹp", daily login). Một chỗ vẽ chung cho menu cài
// đặt (trong màn + Home), pop-up thua và pop-up quà đăng nhập để chúng cùng một kiểu:
//   • thẻ: viền socola sẫm → khung gỗ mật ong → mặt kem, bóng đổ ấm;
//   • tiêu đề trên TẤM BIỂN GỖ (ảnh ChatGPT vẽ, thiếu ảnh thì vẽ tay);
//   • nút bóng, viền nâu, chữ Lilita One, có biểu tượng bên trái;
//   • nút đóng tròn đỏ góc trên phải.
// Ảnh nằm ở public/art/hamster/ui/ (ChatGPT qua Codex vẽ, cùng nét với booster/coin/mascot). Mọi
// hàm đều có đường vẽ tay dự phòng, nên thiếu ảnh nào game vẫn chạy.
import Phaser from "phaser";

/** Khoá texture → đường dẫn. Gọi preloadHamsterUI trong preload() của scene nào dùng bộ này. */
export const UI_ART: Record<string, string> = {
  "ui-gear": "art/hamster/ui/btn-gear.png",
  "ui-close": "art/hamster/ui/btn-close.png",
  "ui-restart": "art/hamster/ui/icon-restart.png",
  "ui-plank": "art/hamster/ui/plank-title.png",
  "ui-plaque": "art/hamster/ui/plaque-pill.png",
  "ui-sound": "art/hamster/ui/icon-sound.png",
  "ui-sound-off": "art/hamster/ui/icon-sound-off.png",
  "ui-privacy": "art/hamster/ui/icon-privacy.png",
  "ui-gift-s": "art/hamster/ui/gift-small.png",
  "ui-gift-b": "art/hamster/ui/gift-big.png",
  "ui-house": "art/hamster/house.png",
  "ui-calendar": "art/hamster/ui/daily.png",
  "ui-coin": "art/hamster/ui/coin.png",
};
export function preloadHamsterUI(scene: Phaser.Scene) {
  for (const [k, p] of Object.entries(UI_ART)) if (!scene.textures.exists(k)) scene.load.image(k, p);
}

export const FONT = '"Lilita One", Arial, sans-serif';
export const PAL = {
  outline: 0x5a3418, // socola sẫm — viền mọi thứ, như nét viền của ảnh hamster
  wood: 0xd08a3c, // khung gỗ mật ong
  woodLight: 0xeaa95a,
  cream: 0xfff4dc, // mặt thẻ
  creamDeep: 0xf3dcb2,
  ink: "#6b3f17", // chữ nâu trên nền kem
};

type BtnStyle = "green" | "honey" | "red" | "cream" | "grey";
const STYLE: Record<BtnStyle, { body: number; dark: number; gloss: number; text: string; stroke: string }> = {
  green: { body: 0x4cbf4f, dark: 0x2a8a33, gloss: 0xb6f2a6, text: "#ffffff", stroke: "#246b2a" },
  honey: { body: 0xf6a93b, dark: 0xc06f14, gloss: 0xffe2a6, text: "#ffffff", stroke: "#9a5310" },
  red: { body: 0xec6a4c, dark: 0xb03a22, gloss: 0xffc4b0, text: "#ffffff", stroke: "#8f2c16" },
  cream: { body: 0xfff0d2, dark: 0xd9b67e, gloss: 0xffffff, text: "#6b3f17", stroke: "#fff0d2" },
  grey: { body: 0xb9a99a, dark: 0x857565, gloss: 0xe6dcd2, text: "#ffffff", stroke: "#6a5a4c" },
};

/** Ảnh vừa khung vuông `size` (giữ tỉ lệ). */
export function fit<T extends Phaser.GameObjects.Image>(img: T, size: number): T {
  img.setScale(size / Math.max(img.width, img.height));
  return img;
}

/** Màn tối phủ kín + nuốt mọi cú chạm phía dưới. */
export function dimmer(scene: Phaser.Scene, W: number, H: number, depth: number, alpha = 0.6): Phaser.GameObjects.Rectangle {
  return scene.add.rectangle(W / 2, H / 2, W + 400, H + 400, 0x1c0f06, alpha).setDepth(depth).setInteractive();
}

export interface Card {
  root: Phaser.GameObjects.Container;
  /** Toạ độ (trong root) mép trên / dưới của mặt kem — để xếp nội dung. */
  top: number;
  bottom: number;
  w: number;
  destroy(): void;
}

/**
 * THẺ THEME: root là Container đặt ở (cx, cy) — mọi thứ con xếp theo toạ độ TƯƠNG ĐỐI với tâm thẻ,
 * nên cả thẻ phóng/thu một lần. `title` vẽ trên tấm biển gỗ vắt qua mép trên. `onClose` có thì có nút
 * đóng tròn đỏ ở góc trên phải.
 */
export function themedCard(
  scene: Phaser.Scene,
  o: { cx: number; cy: number; w: number; h: number; depth: number; title?: string; titleSize?: number; onClose?: () => void },
): Card {
  const { w, h } = o;
  const root = scene.add.container(o.cx, o.cy).setDepth(o.depth);
  const g = scene.add.graphics();
  const x0 = -w / 2, y0 = -h / 2, R = 28;
  g.fillStyle(0x2a1508, 0.35).fillRoundedRect(x0 + 4, y0 + 10, w, h, R); // bóng đổ
  g.fillStyle(PAL.outline, 1).fillRoundedRect(x0, y0, w, h, R);
  g.fillStyle(PAL.wood, 1).fillRoundedRect(x0 + 4, y0 + 4, w - 8, h - 8, R - 4);
  g.fillStyle(PAL.woodLight, 1).fillRoundedRect(x0 + 8, y0 + 6, w - 16, 10, 5); // vệt sáng mép trên khung
  g.fillStyle(0xa8642a, 1).fillRoundedRect(x0 + 13, y0 + 15, w - 26, h - 28, R - 12); // rãnh trong khung
  g.fillStyle(PAL.cream, 1).fillRoundedRect(x0 + 14, y0 + 14, w - 28, h - 30, R - 12);
  // chấm hạt hướng dương mờ trên mặt kem cho đỡ trơn
  g.fillStyle(PAL.creamDeep, 0.55);
  for (let yy = y0 + 40; yy < y0 + h - 40; yy += 34)
    for (let xx = x0 + 34 + (((yy - y0) / 34) % 2) * 17; xx < x0 + w - 30; xx += 34) g.fillEllipse(xx, yy, 7, 4);
  root.add(g);
  const top = y0 + 14, bottom = y0 + h - 16;
  if (o.title) {
    const pw = Math.min(w - 10, 320), ph = pw * 0.33;
    if (scene.textures.exists("ui-plank")) {
      const pl = scene.add.image(0, y0 + 2, "ui-plank");
      pl.setScale(pw / pl.width);
      root.add(pl);
    } else {
      const pg = scene.add.graphics();
      pg.fillStyle(PAL.outline, 1).fillRoundedRect(-pw / 2, y0 + 2 - ph / 2, pw, ph * 0.8, 16);
      pg.fillStyle(0xe39a46, 1).fillRoundedRect(-pw / 2 + 4, y0 + 2 - ph / 2 + 4, pw - 8, ph * 0.8 - 8, 13);
      root.add(pg);
    }
    const t = scene.add.text(0, y0 - 1, o.title, {
      fontFamily: FONT, fontSize: `${o.titleSize ?? 28}px`, color: "#ffffff", stroke: "#6b3410", strokeThickness: 7,
    }).setOrigin(0.5);
    if (t.width > pw - 50) t.setScale((pw - 50) / t.width);
    root.add(t);
  }
  if (o.onClose) {
    const cxB = w / 2 - 12, cyB = y0 + 12;
    let btn: Phaser.GameObjects.GameObject;
    if (scene.textures.exists("ui-close")) btn = fit(scene.add.image(cxB, cyB, "ui-close"), 50);
    else {
      const c = scene.add.container(cxB, cyB);
      c.add(scene.add.circle(0, 2, 21, 0x8f2c16));
      c.add(scene.add.circle(0, 0, 21, 0xec6a4c).setStrokeStyle(3, PAL.outline));
      c.add(scene.add.text(0, -1, "✕", { fontFamily: FONT, fontSize: "22px", color: "#fff4dc" }).setOrigin(0.5));
      btn = c;
    }
    root.add(btn);
    const hit = scene.add.rectangle(cxB, cyB, 60, 60, 0xffffff, 0.001).setInteractive({ useHandCursor: true });
    hit.on("pointerdown", () => {
      scene.tweens.add({ targets: btn, scale: (btn as Phaser.GameObjects.Image).scale * 0.86, duration: 70, yoyo: true, onComplete: () => o.onClose!() });
    });
    root.add(hit);
  }
  root.setScale(0.86).setAlpha(0);
  scene.tweens.add({ targets: root, scale: 1, alpha: 1, duration: 240, ease: "Back.out" });
  return { root, top, bottom, w, destroy: () => root.destroy() };
}

export interface Btn {
  root: Phaser.GameObjects.Container;
  setLabel(s: string): void;
  setEnabled(on: boolean): void;
}

/**
 * NÚT THEME (thêm vào `parent`, toạ độ tương đối): thân bóng + đế sẫm lộ ở đáy (khối), viền socola,
 * biểu tượng bên trái (texture), nhãn Lilita One. `price` có thì thêm viên giá có đồng xu bên phải.
 */
export function themedButton(
  scene: Phaser.Scene,
  parent: Phaser.GameObjects.Container,
  o: { x: number; y: number; w: number; h: number; label: string; style?: BtnStyle; icon?: string; iconSize?: number; fontSize?: number; price?: number; onTap: () => void },
): Btn {
  const st = STYLE[o.style ?? "green"];
  const { w, h } = o;
  const root = scene.add.container(o.x, o.y);
  const g = scene.add.graphics();
  const r = Math.min(18, h / 2);
  const draw = (s: typeof st) => {
    g.clear();
    g.fillStyle(PAL.outline, 1).fillRoundedRect(-w / 2, -h / 2, w, h + 5, r);
    g.fillStyle(s.dark, 1).fillRoundedRect(-w / 2 + 3, -h / 2 + 3, w - 6, h - 1, r - 3);
    g.fillStyle(s.body, 1).fillRoundedRect(-w / 2 + 3, -h / 2 + 3, w - 6, h - 7, r - 3);
    g.fillStyle(s.gloss, 0.55).fillRoundedRect(-w / 2 + 9, -h / 2 + 6, w - 18, Math.max(5, h * 0.2), 5);
  };
  draw(st);
  root.add(g);
  let textX = 0;
  if (o.icon && scene.textures.exists(o.icon)) {
    const isz = o.iconSize ?? h * 0.86;
    const ic = fit(scene.add.image(-w / 2 + 10 + isz / 2, -2, o.icon), isz);
    root.add(ic);
    textX = (isz + 10) / 2;
  }
  let priceW = 0;
  if (o.price !== undefined) {
    const pt = scene.add.text(0, 0, String(o.price), { fontFamily: FONT, fontSize: "20px", color: "#ffffff", stroke: "#5a3418", strokeThickness: 4 }).setOrigin(0, 0.5);
    const cs = 24;
    priceW = pt.width + cs + 22;
    const px1 = w / 2 - 10, px0 = px1 - priceW;
    const pg = scene.add.graphics();
    pg.fillStyle(0x000000, 0.22).fillRoundedRect(px0, -15 - 2, priceW, 30, 15);
    root.add(pg);
    if (scene.textures.exists("ui-coin")) root.add(fit(scene.add.image(px0 + 8 + cs / 2, -2, "ui-coin"), cs));
    else root.add(scene.add.circle(px0 + 8 + cs / 2, -2, cs / 2, 0xf9c22e).setStrokeStyle(2, 0xb07a10));
    pt.setPosition(px0 + 12 + cs, -2);
    root.add(pt);
    textX -= priceW / 2;
  }
  const t = scene.add.text(textX, -2, o.label, {
    fontFamily: FONT, fontSize: `${o.fontSize ?? 22}px`, color: st.text, stroke: st.stroke, strokeThickness: o.style === "cream" ? 0 : 5,
  }).setOrigin(0.5);
  const maxT = w - 24 - Math.abs(textX) * 2 - priceW;
  if (t.width > maxT) t.setScale(maxT / t.width);
  root.add(t);
  const hit = scene.add.rectangle(0, 0, w, h + 6, 0xffffff, 0.001).setInteractive({ useHandCursor: true });
  let enabled = true;
  hit.on("pointerdown", () => {
    if (!enabled) return;
    scene.tweens.add({ targets: root, scale: 0.94, duration: 70, yoyo: true });
    o.onTap();
  });
  root.add(hit);
  parent.add(root);
  return {
    root,
    setLabel: (s: string) => { t.setText(s); t.setScale(1); if (t.width > maxT) t.setScale(maxT / t.width); },
    setEnabled: (on: boolean) => {
      enabled = on;
      const s2 = on ? st : STYLE.grey;
      draw(s2);
      if (o.style !== "cream") t.setStroke(s2.stroke, 5);
      root.setAlpha(on ? 1 : 0.9);
    },
  };
}

/** HÀNG BẬT/TẮT: mặt kem, biểu tượng trái, nhãn, công tắc bên phải. */
export function themedToggle(
  scene: Phaser.Scene,
  parent: Phaser.GameObjects.Container,
  o: { x: number; y: number; w: number; h: number; label: string; iconOn?: string; iconOff?: string; get: () => boolean; set: (v: boolean) => void },
) {
  const { w, h } = o;
  const root = scene.add.container(o.x, o.y);
  const bg = scene.add.graphics();
  bg.fillStyle(PAL.outline, 1).fillRoundedRect(-w / 2, -h / 2, w, h + 4, 16);
  bg.fillStyle(0xfffaf0, 1).fillRoundedRect(-w / 2 + 3, -h / 2 + 3, w - 6, h - 4, 13);
  root.add(bg);
  const isz = h * 0.82;
  let icon: Phaser.GameObjects.Image | null = null;
  if (o.iconOn && scene.textures.exists(o.iconOn)) { icon = fit(scene.add.image(-w / 2 + 10 + isz / 2, 0, o.iconOn), isz); root.add(icon); }
  root.add(scene.add.text(-w / 2 + (icon ? 18 + isz : 18), 0, o.label, { fontFamily: FONT, fontSize: "21px", color: PAL.ink }).setOrigin(0, 0.5));
  const sw = 62, sh = 32, sx = w / 2 - 14 - sw / 2;
  const sg = scene.add.graphics();
  const knob = scene.add.circle(0, 0, sh / 2 - 4, 0xffffff).setStrokeStyle(2.5, PAL.outline);
  root.add([sg, knob]);
  const draw = () => {
    const on = o.get();
    sg.clear();
    sg.fillStyle(PAL.outline, 1).fillRoundedRect(sx - sw / 2, -sh / 2, sw, sh, sh / 2);
    sg.fillStyle(on ? 0x4cbf4f : 0xc9b8a6, 1).fillRoundedRect(sx - sw / 2 + 3, -sh / 2 + 3, sw - 6, sh - 6, sh / 2 - 3);
    knob.setPosition(sx + (on ? sw / 2 - sh / 2 : -sw / 2 + sh / 2), 0);
    if (icon && o.iconOff && scene.textures.exists(o.iconOff)) icon.setTexture(on ? o.iconOn! : o.iconOff), fit(icon, isz);
  };
  draw();
  const hit = scene.add.rectangle(0, 0, w, h, 0xffffff, 0.001).setInteractive({ useHandCursor: true });
  hit.on("pointerdown", () => { o.set(!o.get()); draw(); scene.tweens.add({ targets: knob, scale: 1.15, duration: 80, yoyo: true }); });
  root.add(hit);
  parent.add(root);
  return root;
}
