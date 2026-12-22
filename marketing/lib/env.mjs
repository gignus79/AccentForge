// Paths, external tools and small helpers shared by the build.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

/** marketing/ */
export const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const SRC = path.join(ROOT, "src");
export const SHOTS_DIR = path.join(ROOT, "screenshots");

/** Frames and other intermediate files: created per run, removed at the end. */
export const TMP = path.join(process.env.AF_MARKETING_TMP ?? os.tmpdir(), `accentforge-marketing-${process.pid}`);

/**
 * Playwright is the desktop app's own dev dependency: marketing/ is deliberately not a package
 * of the pnpm workspace, so nothing here touches the lockfile.
 */
export function loadPlaywright() {
  const appPackage = path.join(ROOT, "..", "apps", "desktop", "package.json");
  try {
    return createRequire(pathToFileURL(appPackage))("@playwright/test");
  } catch {
    throw new Error(
      "Playwright not found. Run `pnpm install` in the repository root (it is a dev dependency of apps/desktop), " +
        "then `pnpm --filter @accentforge/desktop exec playwright install chromium webkit`.",
    );
  }
}

/** Absolute path of a command line tool, looked up in PATH and in the usual Homebrew folders. */
export function findTool(name) {
  const folders = [...(process.env.PATH ?? "").split(path.delimiter), "/opt/homebrew/bin", "/usr/local/bin"];
  for (const folder of folders) {
    const candidate = path.join(folder, name);
    if (folder && existsSync(candidate)) return candidate;
  }
  throw new Error(`"${name}" not found. Install it (macOS: brew install ${name === "magick" ? "imagemagick" : name}).`);
}

/** Run a tool and return its stdout; the error carries stderr. */
export function run(file, args, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { maxBuffer: 64 * 1024 * 1024, ...options }, (error, stdout, stderr) => {
      if (error) reject(new Error(`${path.basename(file)} ${args.join(" ")}\n${stderr || error.message}`));
      else resolve(stdout);
    });
  });
}

export const fileUrl = (file, query = {}) => {
  const url = pathToFileURL(file);
  for (const [key, value] of Object.entries(query)) if (value != null) url.searchParams.set(key, String(value));
  return url.href;
};

export async function ensureDir(dir) {
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

export async function sizeOf(file) {
  return (await fs.stat(file)).size;
}

export const kb = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(2)} MB` : `${Math.round(bytes / 1024)} KB`);

/** Run `worker` over `items`, a few at a time. */
export async function pool(items, limit, worker) {
  const queue = items.map((item, index) => ({ item, index }));
  const results = new Array(items.length);
  await Promise.all(
    Array.from({ length: Math.min(limit, queue.length) }, async (_, slot) => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        results[next.index] = await worker(next.item, slot, next.index);
      }
    }),
  );
  return results;
}
