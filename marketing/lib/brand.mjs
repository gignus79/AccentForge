// Brand files: the logo as SVG (written from the geometry below) and the app icon as PNG.
//
// The mark is the same drawing as apps/desktop/src/components/BrandMark.tsx: a rounded square
// with five waveform bars and an acute accent over the peak, on a 32 × 32 grid.
import fs from "node:fs/promises";
import path from "node:path";
import { ROOT, TMP, ensureDir } from "./env.mjs";
import { WORDMARK } from "../src/brand/wordmark.mjs";

// The brand colour is a gradient: it runs from the top left corner to the bottom right one,
// with the same stops as --af-brand-from / --af-brand-to in apps/desktop/src/index.css.
const COLORS = {
  brand: ["#0b853d", "#046d65"],
  brandOnDark: ["#0d873e", "#027068"],
  icon: ["#10964a", "#05635d"],
  ink: "#0c1f18",
  inkOnDark: "#e9f1ed",
  white: "#ffffff",
};

const gradient = (id, [from, to]) =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient>`;

// Bars as [x, top, bottom] and the accent as a line, all drawn with a 2.6 round stroke.
const STROKE = 2.6;
const BARS = [
  [7.5, 18, 21],
  [11.75, 15, 24],
  [16, 12.5, 26.5],
  [20.25, 15.5, 23.5],
  [24.5, 18, 21],
];
const ACCENT = [15.6, 8.4, 19, 5.2];

const n = (v) => Number(v.toFixed(3)).toString();

const strokes = (color) =>
  `<g fill="none" stroke="${color}" stroke-width="${STROKE}" stroke-linecap="round">` +
  BARS.map(([x, a, b]) => `<path d="M${x} ${a}V${b}"/>`).join("") +
  `<path d="M${ACCENT[0]} ${ACCENT[1]}L${ACCENT[2]} ${ACCENT[3]}"/></g>`;

/** A round-capped line as a closed outline (so the one-color mark is a single filled shape). */
function capsule(x0, y0, x1, y1, r = STROKE / 2) {
  const length = Math.hypot(x1 - x0, y1 - y0);
  const nx = (-(y1 - y0) / length) * r;
  const ny = ((x1 - x0) / length) * r;
  return (
    `M${n(x0 + nx)} ${n(y0 + ny)}A${r} ${r} 0 0 1 ${n(x0 - nx)} ${n(y0 - ny)}` +
    `L${n(x1 - nx)} ${n(y1 - ny)}A${r} ${r} 0 0 1 ${n(x1 + nx)} ${n(y1 + ny)}Z`
  );
}

const SQUARE = "M9 0H23A9 9 0 0 1 32 9V23A9 9 0 0 1 23 32H9A9 9 0 0 1 0 23V9A9 9 0 0 1 9 0Z";

/** The mark in one color: the bars and the accent are cut out of the square. */
const monoMark = (color) =>
  `<path fill="${color}" fill-rule="evenodd" d="${SQUARE}` +
  BARS.map(([x, a, b]) => capsule(x, b, x, a)).join("") +
  `${capsule(ACCENT[0], ACCENT[1], ACCENT[2], ACCENT[3])}"/>`;

const colorMark = (stops) =>
  `<defs>${gradient("af-brand", stops)}</defs><rect width="32" height="32" rx="9" fill="url(#af-brand)"/>${strokes(COLORS.white)}`;

// Lockup, as in the app navigation: mark 32, gap 10, name set at 18 with its capitals centered.
const NAME_SIZE = 18;
const NAME_X = 42;
const k = NAME_SIZE / WORDMARK.fontSize;
const NAME_BASELINE = 16 + (WORDMARK.capHeight * k) / 2;
const LOCKUP_WIDTH = Math.ceil(NAME_X + (WORDMARK.box.x + WORDMARK.box.width) * k + 0.5);

const wordmark = (color) =>
  `<path fill="${color}" transform="translate(${NAME_X} ${n(NAME_BASELINE)}) scale(${k})" d="${WORDMARK.d}"/>`;

const svg = (width, height, body, { title = "AccentForge", scale = 8 } = {}) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width * scale}" height="${height * scale}" role="img" aria-label="${title}">` +
  `<title>${title}</title>${body}</svg>\n`;

/*
 * App icon on the macOS grid: a 1024 canvas, an 824 rounded square in the middle with a soft
 * shadow, the mark's bars inside it. The transparent margin is part of the icon.
 */
const ICON_BODY = 824;
const ICON_PAD = (1024 - ICON_BODY) / 2;
const ICON_RADIUS = 185;
const appIcon = () => {
  const s = ICON_BODY / 32;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024" role="img" aria-label="AccentForge">` +
    "<title>AccentForge</title><defs>" +
    gradient("body", COLORS.icon) +
    `<filter id="shadow" x="-10%" y="-10%" width="120%" height="125%"><feDropShadow dx="0" dy="14" stdDeviation="14" flood-color="${COLORS.ink}" flood-opacity="0.28"/></filter>` +
    "</defs>" +
    `<rect x="${ICON_PAD}" y="${ICON_PAD}" width="${ICON_BODY}" height="${ICON_BODY}" rx="${ICON_RADIUS}" fill="url(#body)" filter="url(#shadow)"/>` +
    `<g transform="translate(${ICON_PAD} ${ICON_PAD}) scale(${s})">${strokes(COLORS.white)}</g></svg>\n`
  );
};

export const BRAND_FILES = {
  "logo-mark.svg": () => svg(32, 32, colorMark(COLORS.brand)),
  "logo-mark-on-dark.svg": () => svg(32, 32, colorMark(COLORS.brandOnDark)),
  "logo-mark-mono.svg": () => svg(32, 32, monoMark(COLORS.ink)),
  "logo-mark-mono-white.svg": () => svg(32, 32, monoMark(COLORS.white)),
  "logo-lockup.svg": () => svg(LOCKUP_WIDTH, 32, colorMark(COLORS.brand) + wordmark(COLORS.ink)),
  "logo-lockup-on-dark.svg": () => svg(LOCKUP_WIDTH, 32, colorMark(COLORS.brandOnDark) + wordmark(COLORS.inkOnDark)),
  "logo-lockup-mono.svg": () => svg(LOCKUP_WIDTH, 32, monoMark(COLORS.ink) + wordmark(COLORS.ink)),
  "logo-lockup-mono-white.svg": () => svg(LOCKUP_WIDTH, 32, monoMark(COLORS.white) + wordmark(COLORS.white)),
  "app-icon.svg": appIcon,
};

export const ICON_SIZES = [1024, 512, 256];

/** Write the SVG files and render the app icon PNGs. Returns the files written. */
export async function buildBrand({ renderer, optimize }) {
  const dir = await ensureDir(path.join(ROOT, "brand"));
  const written = [];
  for (const [name, make] of Object.entries(BRAND_FILES)) {
    await fs.writeFile(path.join(dir, name), make(), "utf8");
    written.push(path.join(dir, name));
  }
  // The icon is rendered from its SVG at each size (not scaled down from the largest).
  const page = path.join(await ensureDir(TMP), "app-icon.html");
  await fs.writeFile(
    page,
    '<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:transparent}svg{display:block;width:100vw;height:100vh}</style>' +
      `${appIcon()}<script>window.AF={ready:Promise.resolve()}</script>`,
    "utf8",
  );
  for (const size of ICON_SIZES) {
    const out = path.join(dir, `app-icon-${size}.png`);
    await renderer.shoot({ file: page, width: size, height: size, out, transparent: true });
    await optimize(out, { alpha: true });
    written.push(out);
  }
  return written;
}
