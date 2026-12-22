#!/usr/bin/env node
// AccentForge marketing kit: one command rebuilds every asset from its sources.
//
//   node marketing/build.mjs                       everything
//   node marketing/build.mjs --only static,pitch   some sections (brand, static, framed, animated, pitch)
//   node marketing/build.mjs --without progress    leave a screen out even if its screenshots exist
//   node marketing/build.mjs --framed-scale 1      framed screenshots at single density
//   node marketing/build.mjs --help
//
// Sources: src/ (templates, shared CSS and components), pitch/*.html, screenshots/*.png.
// Outputs: brand/, static/, animated/, pitch/*.pdf. Intermediate frames go to a temporary folder
// (AF_MARKETING_TMP or the system one) that is removed when the build ends.
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { buildBrand } from "./lib/brand.mjs";
import { ROOT, SRC, TMP, ensureDir, findTool, kb, pool, run, sizeOf } from "./lib/env.mjs";
import { Renderer } from "./lib/render.mjs";
import { measureNav, readShots } from "./lib/shots.mjs";
import { captureFrames, encodeGif, encodeMp4, encodeWebm, probe, removeDir } from "./lib/video.mjs";

const SECTIONS = ["brand", "static", "framed", "animated", "pitch"];
const LANGS = ["it", "en"];

/* ------------------------------------------------------------------ what is built */

// Fixed-size pictures: one PNG per language.
const STATIC = [
  { name: "og", file: "static/og.html", width: 1200, height: 630 },
  { name: "square", file: "static/square.html", width: 1080, height: 1080 },
  { name: "story", file: "static/story.html", width: 1080, height: 1920 },
  { name: "hero", file: "static/hero.html", width: 1920, height: 1080 },
  ...["scoring", "conversation", "progress", "privacy"].map((card) => ({
    name: `feature-${card}`,
    file: "static/feature.html",
    query: { card },
    width: 1080,
    height: 1350,
  })),
];

// Screenshots in a window frame: the whole page for the wide shots, one window-high view for the
// narrow ones. Which screens exist is read from the screenshots folder.
const FRAMED = { 1280: {}, 390: { view: 844 } };

// Animations. Captions are in Italian (the app's language); frames are rendered at `fps`.
const ANIMATED = [
  { name: "loop-1080", file: "animated/loop.html", width: 1080, height: 1080, gif: { width: 720, fps: 15 } },
  { name: "teaser-1920x1080", file: "animated/teaser.html", width: 1920, height: 1080 },
  { name: "teaser-1080x1920", file: "animated/teaser.html", query: { format: "tall" }, width: 1080, height: 1920 },
];

const PITCH = LANGS.map((lang) => ({ lang, file: `pitch/pitch-${lang}.html`, out: `pitch/AccentForge-pitch-${lang}.pdf` }));
const SLIDE = { width: 1280, height: 720 };

/* ------------------------------------------------------------------ command line */

function parseArgs(argv) {
  const options = { only: SECTIONS, without: [], fps: 30, framedScale: 0 };
  for (let i = 0; i < argv.length; i += 1) {
    const [flag, inline] = argv[i].split("=");
    const value = () => inline ?? argv[(i += 1)] ?? "";
    if (flag === "--help" || flag === "-h") options.help = true;
    else if (flag === "--only") options.only = value().split(",").map((s) => s.trim()).filter(Boolean);
    else if (flag === "--without") options.without = value().split(",").map((s) => s.trim()).filter(Boolean);
    else if (flag === "--fps") options.fps = Number(value());
    else if (flag === "--framed-scale") options.framedScale = Number(value());
    else throw new Error(`Unknown option ${argv[i]} (try --help)`);
  }
  const unknown = options.only.filter((s) => !SECTIONS.includes(s));
  if (unknown.length) throw new Error(`Unknown section: ${unknown.join(", ")}. Sections: ${SECTIONS.join(", ")}`);
  if (!Number.isInteger(options.fps) || options.fps < 10 || options.fps > 60) throw new Error("--fps takes a whole number from 10 to 60");
  if (![0, 1, 2].includes(options.framedScale)) throw new Error("--framed-scale takes 1 or 2");
  return options;
}

const HELP = `Usage: node marketing/build.mjs [options]

  --only <sections>     build only these, comma separated: ${SECTIONS.join(", ")}
  --without <screens>   ignore the screenshots of these screens (e.g. progress,conversation)
  --fps <n>             frame rate of the animations (default 30)
  --framed-scale <1|2>  pixel density of the framed screenshots (default: that of each screenshot)

Screenshots are read from marketing/screenshots/ as {screen}-{light|dark}-{390|820|1280}.png.
A missing screenshot never breaks the build: the slot uses another one or a drawn stand-in.`;

/* ------------------------------------------------------------------ helpers */

const log = (line = "") => process.stdout.write(`${line}\n`);
const rel = (file) => path.relative(ROOT, file);
const built = [];

async function record(file, note = "") {
  built.push({ file, bytes: await sizeOf(file), note });
}

const FOLDER_BUDGET = 40 * 1024 * 1024;

async function folderSize(dir) {
  let bytes = 0;
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    bytes += entry.isDirectory() ? await folderSize(file) : await sizeOf(file);
  }
  return bytes;
}

/** Remove generated files of a folder before rebuilding it, so nothing stale is left behind. */
async function clean(dir, extensions) {
  let names = [];
  try {
    names = await fs.readdir(dir);
  } catch {
    return;
  }
  for (const name of names) {
    if (extensions.includes(path.extname(name))) await fs.rm(path.join(dir, name));
  }
}

/** Lossless PNG recompression (smaller than the browser's own output); metadata removed. */
function makeOptimizer(magick) {
  return async (file, { alpha = false } = {}) => {
    const tmp = `${file}.tmp`;
    await run(magick, [
      file,
      "-strip",
      ...(alpha ? [] : ["-alpha", "off"]),
      "-define", "png:compression-level=9",
      "-define", "png:compression-filter=0",
      "-define", "png:compression-strategy=0",
      "-define", "png:exclude-chunks=date,time",
      `${alpha ? "PNG32" : "PNG24"}:${tmp}`,
    ]);
    await fs.rename(tmp, file);
  };
}

const describeSlots = (info) => {
  const parts = [];
  if (info.used.length) parts.push(`uses ${[...new Set(info.used)].join(", ")}`);
  if (info.missing) parts.push(`${info.missing} slot${info.missing > 1 ? "s" : ""} without screenshot → stand-in`);
  return parts.join("; ");
};

/* ------------------------------------------------------------------ sections */

async function buildStatic({ renderer, optimize }) {
  const dir = await ensureDir(path.join(ROOT, "static"));
  await clean(dir, [".png"]);
  const jobs = STATIC.flatMap((item) => LANGS.map((lang) => ({ ...item, lang })));
  await pool(jobs, 4, async (job) => {
    const out = path.join(dir, `${job.name}-${job.lang}.png`);
    const info = await renderer.shoot({
      file: path.join(SRC, job.file),
      query: { ...job.query, lang: job.lang },
      width: job.width,
      height: job.height,
      out,
    });
    await optimize(out);
    await record(out, `${job.width}×${job.height}${describeSlots(info) ? `; ${describeSlots(info)}` : ""}`);
  });
}

async function buildFramed({ renderer, optimize, shots, framedScale }) {
  const dir = path.join(ROOT, "static", "framed");
  await removeDir(dir);
  const jobs = Object.entries(shots).filter(([, shot]) => FRAMED[shot.width]);
  if (!jobs.length) {
    log("  no wide or narrow screenshots: nothing to frame");
    return;
  }
  await ensureDir(dir);
  await pool(jobs, 4, async ([name, shot]) => {
    const out = path.join(dir, `${name}.png`);
    const { view } = FRAMED[shot.width];
    await renderer.shoot({
      file: path.join(SRC, "static/framed.html"),
      query: { shot: name, view },
      // The page sizes itself around the window; the picture is cut on that box.
      width: shot.width + 400,
      height: 900,
      // Screenshots taken at double density keep every pixel, unless told otherwise.
      scale: framedScale || (shot.density >= 1.5 ? 2 : 1),
      selector: ".canvas",
      out,
    });
    await optimize(out);
    await record(out, view ? `window ${shot.width}×${view}` : "whole page in a window");
  });
}

async function buildAnimated({ renderer, tools, fps }) {
  const dir = await ensureDir(path.join(ROOT, "animated"));
  await clean(dir, [".mp4", ".webm", ".gif"]);
  for (const item of ANIMATED) {
    const frames = path.join(TMP, `frames-${item.name}`);
    const started = Date.now();
    const shot = await captureFrames({
      renderer,
      file: path.join(SRC, item.file),
      query: item.query,
      width: item.width,
      height: item.height,
      fps,
      dir: frames,
    });
    log(`  ${item.name}: ${shot.frames} frames in ${((Date.now() - started) / 1000).toFixed(1)} s${describeSlots(shot) ? ` (${describeSlots(shot)})` : ""}`);
    const base = path.join(dir, item.name);
    const outputs = [
      [`${base}.mp4`, () => encodeMp4({ ffmpeg: tools.ffmpeg, dir: frames, fps, out: `${base}.mp4` })],
      [`${base}.webm`, () => encodeWebm({ ffmpeg: tools.ffmpeg, dir: frames, fps, out: `${base}.webm` })],
    ];
    if (item.gif) {
      outputs.push([
        `${base}.gif`,
        () => encodeGif({ ffmpeg: tools.ffmpeg, dir: frames, fps, out: `${base}.gif`, width: item.gif.width, gifFps: item.gif.fps }),
      ]);
    }
    await Promise.all(outputs.map(([, encode]) => encode()));
    await removeDir(frames);
    for (const [file] of outputs) {
      const info = await probe({ ffprobe: tools.ffprobe, file });
      const seconds = Number(info.duration).toFixed(2);
      await record(file, `${info.width}×${info.height}, ${info.codec_name}, ${info.pix_fmt}, ${seconds} s`);
      // What every player needs: checked here so a broken encode never goes unnoticed.
      if (file.endsWith(".mp4") && (info.codec_name !== "h264" || info.pix_fmt !== "yuv420p")) {
        throw new Error(`${rel(file)}: expected H.264 yuv420p, got ${info.codec_name} ${info.pix_fmt}`);
      }
      if (!file.endsWith(".gif") && (info.width !== item.width || info.height !== item.height)) {
        throw new Error(`${rel(file)}: expected ${item.width}×${item.height}, got ${info.width}×${info.height}`);
      }
    }
  }
}

async function buildPitch({ renderer }) {
  const dir = path.join(ROOT, "pitch");
  await clean(dir, [".pdf"]);
  for (const deck of PITCH) {
    // Chromium: the only engine that prints to PDF. Text stays text (selectable, fonts embedded).
    const page = await renderer.page("chromium", { ...SLIDE, scale: 1 });
    try {
      await renderer.open(page, path.join(ROOT, deck.file));
      const slides = await page.evaluate(() => document.querySelectorAll(".slide").length);
      const info = await renderer.slots(page);
      const out = path.join(ROOT, deck.out);
      await page.pdf({
        path: out,
        width: `${SLIDE.width}px`,
        height: `${SLIDE.height}px`,
        printBackground: true,
        preferCSSPageSize: true,
        tagged: true,
        outline: true,
      });
      const pdf = await fs.readFile(out, "latin1");
      // The kit carries no dates, the file's own properties included: blank them without moving
      // a byte (the cross-reference table stays valid), which also makes the PDF reproducible.
      await fs.writeFile(out, pdf.replace(/\/(CreationDate|ModDate)\s*\(D:[^)]*\)/g, (entry) => " ".repeat(entry.length)), "latin1");
      const pages = pdf.match(/\/Type\s*\/Page\b(?!s)/g)?.length ?? 0;
      if (pages !== slides) throw new Error(`${deck.out}: ${slides} slides but ${pages} pages (a slide overflows its page)`);
      await record(out, `${pages} pages, 16:9${describeSlots(info) ? `; ${describeSlots(info)}` : ""}`);
    } finally {
      await page.context().close();
    }
  }
}

/* ------------------------------------------------------------------ main */

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    log(HELP);
    return;
  }
  const started = Date.now();
  const want = (section) => options.only.includes(section);

  const tools = { magick: findTool("magick") };
  if (want("animated")) Object.assign(tools, { ffmpeg: findTool("ffmpeg"), ffprobe: findTool("ffprobe") });
  const optimize = makeOptimizer(tools.magick);

  log("Screenshots");
  const { shots, skipped } = await readShots({ log, without: options.without });
  await pool(Object.values(shots), 6, async (shot) => {
    shot.nav = await measureNav(shot, { magick: tools.magick, run });
  });
  const screens = [...new Set(Object.values(shots).map((s) => s.screen))];
  log(`  ${Object.keys(shots).length} usable (${screens.join(", ") || "none"})`);
  const reasons = new Map();
  for (const { file, why } of skipped) reasons.set(why, [...(reasons.get(why) ?? []), file]);
  for (const [why, files] of reasons) log(`  ${files.length} left out, ${why}: ${files.join(", ")}`);

  await ensureDir(TMP);
  const renderer = new Renderer({ shots });
  const context = { renderer, optimize, shots, tools, fps: options.fps, framedScale: options.framedScale };
  try {
    const steps = { brand: buildBrand, static: buildStatic, framed: buildFramed, animated: buildAnimated, pitch: buildPitch };
    for (const section of SECTIONS) {
      if (!want(section)) continue;
      log(`\n${section[0].toUpperCase()}${section.slice(1)}`);
      const before = built.length;
      const result = await steps[section](context);
      // The brand step returns its files; the others record theirs as they go.
      if (Array.isArray(result)) for (const file of result) await record(file);
      for (const item of built.slice(before).sort((a, b) => a.file.localeCompare(b.file))) {
        log(`  ${rel(item.file).padEnd(48)} ${kb(item.bytes).padStart(9)}${item.note ? `   ${item.note}` : ""}`);
      }
    }
  } finally {
    await renderer.close();
    await removeDir(TMP);
  }

  const total = built.reduce((sum, item) => sum + item.bytes, 0);
  log(`\n${built.length} files, ${kb(total)}, in ${((Date.now() - started) / 1000).toFixed(0)} s`);

  // The folder is committed to a public repository: keep an eye on its weight.
  const folder = await folderSize(ROOT);
  log(`marketing/ is now ${kb(folder)}`);
  if (folder > FOLDER_BUDGET) {
    log(`  over the ${kb(FOLDER_BUDGET)} this folder aims to stay under: see "Keeping the folder light" in README.md`);
  }
}

main().catch((error) => {
  process.stderr.write(`\nBuild failed: ${error.message}\n`);
  process.exitCode = 1;
});
