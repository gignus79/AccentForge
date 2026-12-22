// Animations: render a timeline frame by frame, then encode MP4 / WebM / GIF with ffmpeg.
//
// Nothing is recorded in real time. Each template exposes window.__seek(ms) (see AF.Timeline in
// src/af.js): a frame is a pure function of its time, so frames are rendered by a few pages in
// parallel and show the same thing in every build. (The browser's antialiasing can still move a
// handful of pixels by a few levels in a transition frame, so the video files of two builds look
// the same without being identical byte for byte. Pictures and PDFs are.)
import fs from "node:fs/promises";
import path from "node:path";
import { ensureDir, run } from "./env.mjs";

const pad = (n) => String(n).padStart(5, "0");

/** Render every frame of a template into `dir` as PNG. Returns { frames, duration, used, missing }. */
export async function captureFrames({ renderer, file, query = {}, width, height, fps, dir, workers = 4, engine = "webkit" }) {
  await ensureDir(dir);
  const pages = [];
  try {
    for (let i = 0; i < workers; i += 1) {
      const page = await renderer.page(engine, { width, height, scale: 1 });
      await renderer.open(page, file, { ...query, capture: 1 });
      await page.waitForFunction(() => typeof window.__seek === "function", null, { timeout: 15_000 });
      pages.push(page);
    }
    const duration = await pages[0].evaluate(() => window.__duration);
    const frames = Math.round((duration / 1000) * fps);
    // Page k renders frames k, k + workers, k + 2 × workers…: which page draws which frame never
    // depends on timing, so two builds seek every page through the same sequence.
    await Promise.all(
      pages.map(async (page, slot) => {
        for (let i = slot; i < frames; i += workers) {
          await page.evaluate(
            (ms) =>
              new Promise((resolve) => {
                window.__seek(ms);
                // Two animation frames: styles are applied and painted before the picture is taken.
                requestAnimationFrame(() => requestAnimationFrame(resolve));
              }),
            (i * 1000) / fps,
          );
          await page.screenshot({ path: path.join(dir, `f_${pad(i)}.png`), animations: "disabled" });
        }
      }),
    );
    for (const page of pages) {
      if (page.problems.length) throw new Error(`${file}: ${page.problems.join(" | ")}`);
    }
    return { frames, duration, ...(await renderer.slots(pages[0])) };
  } finally {
    for (const page of pages) await page.context().close();
  }
}

const input = (dir, fps) => ["-y", "-hide_banner", "-loglevel", "error", "-framerate", String(fps), "-i", path.join(dir, "f_%05d.png")];

// Frames are sRGB; tag the video as BT.709 so every player shows the same colors.
const COLOR = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"];
const TO_709 = "scale=in_range=pc:out_range=tv:out_color_matrix=bt709:flags=lanczos,format=yuv420p";

/** H.264, yuv420p, faststart, no audio: plays everywhere, starts before it is fully downloaded. */
export async function encodeMp4({ ffmpeg, dir, fps, out, crf = 20 }) {
  await run(ffmpeg, [
    ...input(dir, fps),
    "-vf", TO_709,
    "-c:v", "libx264", "-preset", "slow", "-crf", String(crf), "-profile:v", "high",
    "-pix_fmt", "yuv420p", ...COLOR,
    "-movflags", "+faststart", "-an", out,
  ]);
}

/** VP9 in WebM: smaller, for the web. */
export async function encodeWebm({ ffmpeg, dir, fps, out, crf = 32 }) {
  await run(ffmpeg, [
    ...input(dir, fps),
    "-vf", TO_709,
    "-c:v", "libvpx-vp9", "-crf", String(crf), "-b:v", "0", "-row-mt", "1", "-deadline", "good", "-cpu-used", "2",
    "-pix_fmt", "yuv420p", ...COLOR,
    "-an", out,
  ]);
}

/** GIF with its own palette (two passes in one filter graph), looping forever. */
export async function encodeGif({ ffmpeg, dir, fps, out, width, gifFps = 15 }) {
  const filter =
    `fps=${gifFps},scale=${width}:-1:flags=lanczos,split[a][b];` +
    "[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle";
  await run(ffmpeg, [...input(dir, fps), "-filter_complex", filter, "-loop", "0", out]);
}

export async function probe({ ffprobe, file }) {
  const json = await run(ffprobe, [
    "-v", "error", "-select_streams", "v:0",
    "-show_entries", "stream=codec_name,width,height,pix_fmt,r_frame_rate,nb_frames:format=duration,size",
    "-of", "json", file,
  ]);
  const data = JSON.parse(json);
  return { ...data.streams[0], ...data.format };
}

export async function removeDir(dir) {
  await fs.rm(dir, { recursive: true, force: true });
}
