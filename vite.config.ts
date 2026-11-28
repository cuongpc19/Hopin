import { defineConfig, type Plugin } from "vite";
import { readFileSync, writeFileSync, existsSync, appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";

const root = fileURLToPath(new URL(".", import.meta.url));
const LEVELS = root + "src/levels/designed.json";
const PLAYLOG = root + "playlog.jsonl"; // slam playtest telemetry (one JSON summary per line)

// Auto build version shown on the start screen. Derived from git so it increases by
// itself every commit/deploy (no manual bump): version = 0.0.<commit count>, plus the
// short commit hash as a guaranteed-unique build stamp. Falls back to package.json if
// git isn't available (e.g. a stripped tarball build).
function buildVersion(): { version: string; build: string } {
  try {
    const count = execSync("git rev-list --count HEAD", { cwd: root }).toString().trim();
    const hash = execSync("git rev-parse --short HEAD", { cwd: root }).toString().trim();
    return { version: `0.0.${count}`, build: hash };
  } catch {
    try {
      const pkg = JSON.parse(readFileSync(root + "package.json", "utf8"));
      return { version: String(pkg.version ?? "0.0.0"), build: "local" };
    } catch {
      return { version: "0.0.0", build: "local" };
    }
  }
}
const VERSION = buildVersion();

// Which host we are building for. ONE codebase, one flag — never a second folder
// (see CLAUDE.md "ONE version, ONE folder, ONE branch").
//   web     — self-hosted / GitHub Pages, no ads          (default)
//   crazy   — CrazyGames: their SDK only, English default, no third-party ads
//   android — Capacitor APK/AAB
// Anything unrecognised falls back to "web" rather than silently shipping the
// wrong host's code.
const TARGETS = ["web", "crazy", "android"] as const;
const rawTarget = process.env.VITE_TARGET ?? "web";
const TARGET = (TARGETS as readonly string[]).includes(rawTarget) ? rawTarget : "web";
if (rawTarget !== TARGET) console.warn(`[build] VITE_TARGET="${rawTarget}" không hợp lệ → dùng "web"`);
console.log(`[build] target = ${TARGET}`);

const EDITOR = root + "tools/level-editor.html"; // trang design cũ (level xe) → /editor-xe
// Trang design level HAMSTER (2026-11-24): tranh chỉ xem, sửa hàng chờ khối → /editor.
const CRUMB_EDITOR = root + "tools/crumb-editor.html";
const CRUMB = root + "src/levels/crumb.json";
// Bản sao mọi hàng chờ đã sửa tay ở /editor. scripts/build-crumb.mjs dựng lại crumb.json từ đầu sẽ
// ĐÈ mất các sửa tay đó — file này giữ lại để bộ dựng (hoặc người) áp lại.
const CRUMB_MANUAL = root + "src/levels/crumb-manual.json";
// Chữ ký tranh (FNV-1a) — trang design gửi kèm; khác thì tranh đã bị dựng lại → từ chối ghi.
function pxSig(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16);
}

// Dev-only bridge so tools/level-editor.html (opened at /editor) can save levels
// straight into designed.json — no copy-paste. Inactive in production builds.
function levelEditorApi(): Plugin {
  const readLevels = () => (existsSync(LEVELS) ? JSON.parse(readFileSync(LEVELS, "utf8")) : {});
  const send = (res: any, code: number, obj: unknown) => {
    res.statusCode = code;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(obj));
  };
  const readBody = (req: any) =>
    new Promise<string>((resolve) => {
      let b = "";
      req.on("data", (c: Buffer) => (b += c));
      req.on("end", () => resolve(b));
    });

  return {
    name: "level-editor-api",
    apply: "serve",
    // A JSON data change doesn't reliably hot-swap through the import graph, so force
    // a full page reload of every open game tab whenever a level is saved.
    handleHotUpdate({ file, server }) {
      if (file.replace(/\\/g, "/").endsWith("src/levels/designed.json")) {
        server.ws.send({ type: "full-reload" });
        return [];
      }
    },
    configureServer(server) {
      const serveHtml = (file: string) => (req: any, res: any, next: any) => {
        if (req.method !== "GET") return next();
        try {
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.setHeader("Cache-Control", "no-store, must-revalidate"); // always serve the latest editor
          res.end(readFileSync(file));
        } catch {
          next();
        }
      };
      server.middlewares.use("/editor-xe", serveHtml(EDITOR)); // trang cũ (level xe, designed.json)
      server.middlewares.use("/editor", serveHtml(CRUMB_EDITOR)); // trang hamster (crumb.json)

      // ---- level HAMSTER: đọc crumb.json, ghi lại CHỈ hàng chờ (chests/lanes/bays) của một level ----
      server.middlewares.use("/api/crumb-save", async (req, res, next) => {
        if (req.method !== "POST") return next();
        try {
          const { number, lanes, bays, chests, pxSig: sig } = JSON.parse(await readBody(req));
          const n = String(parseInt(number, 10));
          const data = JSON.parse(readFileSync(CRUMB, "utf8")); // đọc MỚI — bộ dựng có thể vừa ghi
          const lv = data[n];
          if (!lv) throw new Error(`crumb.json không có level ${n}`);
          if (pxSig(lv.px) !== sig) throw new Error("tranh của level này vừa bị dựng lại — bấm “Nạp lại từ game” rồi sửa lại");
          if (!Array.isArray(chests) || !chests.every((c: any) => Number.isInteger(c.color) && Number.isInteger(c.count) && c.count > 0))
            throw new Error("chests không hợp lệ");
          const clean = chests.map((c: any) => {
            const o: Record<string, unknown> = { color: c.color, count: c.count };
            if (c.buried) o.buried = true;
            if (c.pairId != null) o.pairId = c.pairId;
            if (Number.isInteger(c.lane) && c.lane >= 0) o.lane = c.lane; // cột sửa tay (Chest.lane; game + build-crumb đọc)
            return o;
          });
          lv.chests = clean;
          lv.lanes = Math.max(2, Math.min(6, parseInt(lanes, 10) || 4));
          lv.bays = Math.max(3, Math.min(7, parseInt(bays, 10) || 5));
          writeFileSync(CRUMB, JSON.stringify(data)); // cùng định dạng (1 dòng) với build-crumb.mjs
          const man = existsSync(CRUMB_MANUAL) ? JSON.parse(readFileSync(CRUMB_MANUAL, "utf8")) : {};
          man[n] = { pxSig: sig, lanes: lv.lanes, bays: lv.bays, chests: clean, savedAt: new Date().toISOString() };
          writeFileSync(CRUMB_MANUAL, JSON.stringify(man, null, 1) + "\n");
          send(res, 200, { ok: true, number: +n });
        } catch (e) {
          send(res, 400, { ok: false, error: String((e as Error).message ?? e) });
        }
      });
      server.middlewares.use("/api/crumb", (req, res, next) => {
        if (req.method !== "GET") return next();
        try {
          res.setHeader("Content-Type", "application/json");
          res.setHeader("Cache-Control", "no-store");
          res.end(readFileSync(CRUMB));
        } catch (e) {
          send(res, 500, { ok: false, error: String(e) });
        }
      });

      server.middlewares.use("/api/levels", (req, res, next) => {
        if (req.method !== "GET") return next();
        try {
          send(res, 200, readLevels());
        } catch (e) {
          send(res, 500, { ok: false, error: String(e) });
        }
      });

      server.middlewares.use("/api/save-level", async (req, res, next) => {
        if (req.method !== "POST") return next();
        try {
          const { number, level } = JSON.parse(await readBody(req));
          const n = parseInt(number, 10);
          if (!Number.isFinite(n) || n < 1) throw new Error("invalid level number");
          if (!level || !Array.isArray(level.board)) throw new Error("missing level data");
          const data = readLevels();
          data[n] = level;
          // keep numeric keys sorted so the file stays tidy
          const sorted: Record<string, unknown> = {};
          for (const k of Object.keys(data).map(Number).sort((a, b) => a - b)) sorted[k] = data[k];
          writeFileSync(LEVELS, JSON.stringify(sorted, null, 2) + "\n");
          send(res, 200, { ok: true, number: n });
        } catch (e) {
          send(res, 400, { ok: false, error: String(e) });
        }
      });

      // Slam playtest telemetry: the game POSTs a play summary here on win/lose; we append it to
      // playlog.jsonl on the dev machine (so playing on a phone still records to a file we can read).
      server.middlewares.use("/api/hoplog", async (req, res, next) => {
        if (req.method !== "POST") return next();
        try {
          const body = (await readBody(req)).trim();
          if (body) appendFileSync(PLAYLOG, body + "\n");
          send(res, 200, { ok: true });
        } catch (e) {
          send(res, 400, { ok: false, error: String(e) });
        }
      });

      server.middlewares.use("/api/delete-level", async (req, res, next) => {
        if (req.method !== "POST") return next();
        try {
          const { number } = JSON.parse(await readBody(req));
          const n = parseInt(number, 10);
          const data = readLevels();
          delete data[n];
          writeFileSync(LEVELS, JSON.stringify(data, null, 2) + "\n");
          send(res, 200, { ok: true });
        } catch (e) {
          send(res, 400, { ok: false, error: String(e) });
        }
      });
    },
  };
}

// Warm the DNS lookup and TLS handshake for the CrazyGames CDN, in the HTML head, so the
// browser has a connection ready long before the SDK script is requested on the splash.
// Measured from Vietnam 2026-08-08: a cold connection spent 1.2s in DNS alone.
//
// Why HERE and not in crazy.ts: doing it in the module would be a TOP-LEVEL SIDE EFFECT,
// which stops Rollup dropping that module from the web build — and the self-hosted game
// would then contact CrazyGames' servers on every load. Injecting at build time keeps the
// tag exclusive to the CrazyGames bundle and gets it earlier than any script could.
function crazyPreconnect(): Plugin {
  return {
    name: "crazy-preconnect",
    transformIndexHtml(html) {
      if (TARGET !== "crazy") return html;
      return html.replace(
        "</head>",
        '  <link rel="preconnect" href="https://sdk.crazygames.com" crossorigin />\n  </head>',
      );
    },
  };
}

// base: "./" makes asset paths relative — required so the built app works
// both on the web and when wrapped by Capacitor (loaded from file://).
export default defineConfig({
  base: "./",
  plugins: [levelEditorApi(), crazyPreconnect()],
  // Bake the version into the bundle so the start screen can display it.
  define: {
    __APP_VERSION__: JSON.stringify(VERSION.version),
    __APP_BUILD__: JSON.stringify(VERSION.build),
    __TARGET__: JSON.stringify(TARGET),
  },
  server: {
    host: true,
    port: 5173,
    // Allow temporary Cloudflare Quick Tunnel URLs (cloudflared --url) to reach the
    // dev server so the game is playable off-network without a wifi IP.
    allowedHosts: [".trycloudflare.com"],
  },
  build: {
    outDir: "dist",
    assetsInlineLimit: 0,
  },
});
