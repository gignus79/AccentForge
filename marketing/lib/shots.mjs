// Inventory of marketing/screenshots: which screens exist, at which size.
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { SHOTS_DIR } from "./env.mjs";

export const SCREENS = [
  "drill-idle",
  "drill-recording",
  "drill-result",
  "drill-word",
  "drill-picker",
  "settings",
  "progress",
  "conversation",
  "conversation-summary",
];
export const THEMES = ["light", "dark"];
export const WIDTHS = [390, 820, 1280];

/*
 * Screens that are not shown in marketing assets, whatever the screenshot looks like.
 * Settings prints the Claude model ids and a spend in dollars: both age, and the kit must not.
 */
export const NOT_EVERGREEN = new Set(["settings"]);

/*
 * Screenshots of a screen that was still an empty "non ancora disponibile" placeholder when the
 * first set was taken. A file with one of these hashes counts as missing, so the build uses the
 * drawn fallback instead of advertising an empty screen. The final screenshots have other
 * hashes and are picked up without touching this list.
 */
const PLACEHOLDER_SHA256 = new Set([
  // progress-{light,dark}-{390,820,1280}.png, first set
  "625de71d095269120f33b2bd83425448a5133ec47a2be1c9e0f574a867e942b6",
  "8c96d567d03410c3a8bb6b66cec6e91e5d81b89c226e4af3b34da8e2c656828d",
  "b29a585d77cd48cf9b54e0018efcb62677cd842b29c2a5628f9e88c880e2c30c",
  "680eeebeb334c9d76eafac4fefb87dca45c8a95f806f611817a2f7f442ccc256",
  "05e5cd0f342194564dfa327529cd75671bdfece7f04482477b3eb18287785f40",
  "b4659697f3af69d0f99305123b59be341fe5d79f3ac23c3fb3353b6cea6641bf",
]);

const NAME = /^(.*)-(light|dark)-(\d+)\.png$/;

/** Width and height from the PNG header (IHDR), without decoding the image. */
function pngSize(buffer) {
  const signature = "89504e470d0a1a0a";
  if (buffer.length < 24 || buffer.subarray(0, 8).toString("hex") !== signature) return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

/**
 * { "drill-result-light-1280": { screen, theme, width, pxWidth, pxHeight, height, density, file } }
 * `width` is the nominal CSS width from the file name, `height` the CSS height at that width,
 * `density` the device pixel ratio the shot was taken at (1 or 2).
 */
export async function readShots({ log = () => {}, without = [] } = {}) {
  const shots = {};
  const skipped = [];
  let names = [];
  try {
    names = (await fs.readdir(SHOTS_DIR)).filter((n) => n.endsWith(".png")).sort();
  } catch {
    log(`  no screenshots folder (${SHOTS_DIR}): every screenshot slot falls back`);
    return { shots, skipped };
  }
  for (const file of names) {
    const match = NAME.exec(file);
    if (!match || !SCREENS.includes(match[1]) || !WIDTHS.includes(Number(match[3]))) {
      skipped.push({ file, why: "name not in {screen}-{light|dark}-{390|820|1280}.png" });
      continue;
    }
    const [, screen, theme, w] = match;
    const buffer = await fs.readFile(path.join(SHOTS_DIR, file));
    const size = pngSize(buffer);
    if (!size) {
      skipped.push({ file, why: "not a PNG" });
      continue;
    }
    if (PLACEHOLDER_SHA256.has(createHash("sha256").update(buffer).digest("hex"))) {
      skipped.push({ file, why: "known empty placeholder" });
      continue;
    }
    if (without.includes(screen)) {
      skipped.push({ file, why: "left out with --without" });
      continue;
    }
    if (NOT_EVERGREEN.has(screen)) {
      skipped.push({ file, why: "screen shows model names and amounts (not evergreen)" });
      continue;
    }
    const width = Number(w);
    shots[file.slice(0, -4)] = {
      screen,
      theme,
      width,
      pxWidth: size.width,
      pxHeight: size.height,
      height: Math.round((size.height * width) / size.width),
      density: size.width / width,
      file: path.join(SHOTS_DIR, file),
    };
  }
  return { shots, skipped };
}

/*
 * Page colors of the app (apps/desktop/src/index.css): --af-canvas, light and dark. Used only to
 * find where the navigation column ends in a screenshot.
 */
const CANVAS = { light: [0xf4, 0xf3, 0xfb], dark: [0x0f, 0x0e, 0x1c] };

/**
 * Width of the navigation column of a screenshot, in CSS pixels: the first x where the page
 * background starts, read on a few rows of the image. 0 when there is no column (narrow layout)
 * or when it cannot be told (a dialog dims the page, the colors changed…): the templates then
 * simply show the whole width.
 */
export async function measureNav(shot, { magick, run }) {
  const rows = 12;
  const ys = Array.from({ length: rows }, (_, i) => Math.floor(((i + 0.5) * shot.pxHeight) / rows));
  const args = [shot.file];
  for (const y of ys) args.push("(", "-clone", "0", "-crop", `${shot.pxWidth}x1+0+${y}`, "+repage", ")");
  args.push("-delete", "0", "-append", "-depth", "8", "rgb:-");
  let data;
  try {
    data = await run(magick, args, { encoding: "buffer" });
  } catch {
    return 0;
  }
  if (data.length !== shot.pxWidth * rows * 3) return 0;
  const [r, g, b] = CANVAS[shot.theme];
  const isCanvas = (row, x) => {
    const i = (row * shot.pxWidth + x) * 3;
    return Math.abs(data[i] - r) <= 2 && Math.abs(data[i + 1] - g) <= 2 && Math.abs(data[i + 2] - b) <= 2;
  };
  const run24 = Math.round(24 * shot.density);
  const votes = new Map();
  for (let row = 0; row < rows; row += 1) {
    let found = -1;
    if (isCanvas(row, 0)) found = 0;
    else {
      // Only the left half: a navigation column wider than that is not one.
      for (let x = 1, streak = 0; x < shot.pxWidth / 2; x += 1) {
        streak = isCanvas(row, x) ? streak + 1 : 0;
        if (streak === run24) {
          found = x - run24 + 1;
          break;
        }
      }
    }
    if (found >= 0) votes.set(found, (votes.get(found) ?? 0) + 1);
  }
  const [best, count] = [...votes].sort((a, b2) => b2[1] - a[1])[0] ?? [0, 0];
  return count >= rows / 3 ? Math.round(best / shot.density) : 0;
}

export async function sha256(file) {
  return createHash("sha256").update(await fs.readFile(file)).digest("hex");
}
