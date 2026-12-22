# AccentForge marketing kit

Logo, pictures, short videos, a pitch deck and copy for AccentForge, in Italian and English.
Every asset is generated from the sources in this folder with one command:

```sh
node marketing/build.mjs
```

Nothing here is drawn by hand in an editor, so nothing goes stale: change a template or replace
the screenshots, run the command, and every file is rebuilt.

All rights reserved. The source code of AccentForge is public, but the name, the logo and the
contents of this folder are not free to reuse. AccentForge is an independent project by Giorgio
Lovecchio (giorgiolovecchio.com).

## What is in the folder

| Path | What it is for |
| --- | --- |
| `brand/logo-mark*.svg`, `brand/logo-lockup*.svg` | The logo: mark alone and mark with the name; on light, on dark, in one colour (dark and white) |
| `brand/app-icon.svg`, `brand/app-icon-{1024,512,256}.png` | The app icon on the macOS grid, transparent background |
| `brand/brand.md` | Palette with roles and contrast, typography, logo rules, tone of voice, taglines |
| `static/og-{it,en}.png` | Link preview (Open Graph), 1200 × 630 |
| `static/square-{it,en}.png` | Square post, 1080 × 1080 |
| `static/story-{it,en}.png` | Vertical story, 1080 × 1920 |
| `static/hero-{it,en}.png` | Wide header picture, 1920 × 1080 |
| `static/feature-{scoring,conversation,progress,privacy}-{it,en}.png` | Feature cards, 1080 × 1350 |
| `static/framed/{screen}-{light,dark}-1280.png` | A screenshot in a desktop window, whole page |
| `static/framed/{screen}-{light,dark}-390.png` | A screenshot in a narrow window, 844 px high |
| `animated/loop-1080.{mp4,webm,gif}` | 8 second loop, 1080 × 1080 (the GIF is 720 px): a sentence is scored, one sound is fixed |
| `animated/teaser-1920x1080.{mp4,webm}` | 17 second walk-through: listen, record, scored words, sounds, conversation, progress |
| `animated/teaser-1080x1920.{mp4,webm}` | The same walk-through, vertical |
| `pitch/AccentForge-pitch-{it,en}.pdf` | Pitch deck, 12 pages, 16:9, text as text |
| `pitch/pitch-{it,en}.html`, `pitch/pitch.css` | Sources of the deck |
| `copy/copy-{it,en}.md` | One-line, short and long descriptions, feature points, social captions, alt text |
| `screenshots/` | Input: screenshots of the app (see below) |
| `src/` | Templates: `af.css` and `af.js` (tokens, components, timeline), `static/`, `animated/`, `brand/` |
| `lib/`, `build.mjs` | The build |

Videos have no audio. MP4 is H.264, yuv420p, with the index at the start (plays everywhere);
WebM is VP9, smaller, for the web.

Captions inside the videos are in Italian. Pictures of the interface are in Italian in both
language versions, because the app is.

## Rebuilding

```sh
node marketing/build.mjs                        # everything, about a minute
node marketing/build.mjs --only static,pitch    # some sections: brand, static, framed, animated, pitch
node marketing/build.mjs --without progress     # ignore the screenshots of a screen
node marketing/build.mjs --framed-scale 1       # framed screenshots at single density
node marketing/build.mjs --help
```

The build prints every file with its size, which screenshots each asset used, and which slots
had no screenshot. It exits with 0 when everything was built and with 1 on any error.

It needs, on a Mac:

- Node and the repository's dependencies (`pnpm install` in the repository root). Playwright is
  taken from `apps/desktop`; `marketing/` is not a package of the workspace and adds nothing to
  the lockfile. If the browsers are missing:
  `pnpm --filter @accentforge/desktop exec playwright install chromium webkit`.
- `ffmpeg` (with libx264 and libvpx) and ImageMagick (`magick`): `brew install ffmpeg imagemagick`.
- macOS itself: the display font is the system rounded face, read from the Mac.

Nothing is downloaded and no online service is used. Intermediate frames go to a temporary
folder (the system one, or `AF_MARKETING_TMP`) that is deleted when the build ends.

With unchanged sources a rebuild gives the same pictures, logos and PDFs byte for byte. The
videos look the same but are not identical files (the browser's antialiasing moves a few pixels
by a hair in some transition frames), so git shows them as changed after every full build:
use `--only` to rebuild just the sections you touched.

## Replacing the screenshots

Screenshots are taken by the app's own end-to-end spec. From `apps/desktop`:

```sh
AF_SHOTS_DIR=<repo>/marketing/screenshots pnpm e2e screenshots
```

then, from the repository root:

```sh
node marketing/build.mjs
```

That is all: no template has to be edited.

- Names are `{screen}-{light|dark}-{390|820|1280}.png`. Screens: `drill-idle`,
  `drill-recording`, `drill-result`, `drill-word`, `drill-picker`, `settings`, `progress`,
  `conversation`, `conversation-summary`. Other files are ignored and reported.
- Screenshots are full pages of any height. Templates never assume a height.
- A missing screenshot never breaks the build. A slot lists the screenshots it can show, in
  order of preference; when none exists it shows a drawn stand-in, or is left out. The cards
  "Conversation" and "Progress", the matching pitch pages and the last two steps of the
  walk-through use the real screen as soon as `conversation-*` and `progress-*` exist.
- `settings` is never shown: that screen prints model names and amounts of money, and this kit
  must not age. To allow it, edit `NOT_EVERGREEN` in `lib/shots.mjs`.
- The first `progress-*` files were pictures of a screen that was still empty. The build
  recognises exactly those files (by checksum, in `lib/shots.mjs`) and treats them as missing.
  Any other `progress-*` file is used. If a screenshot should stay out for another reason, pass
  `--without <screen>`.
- Screenshots at twice the pixel density are welcome: a 1280 screenshot that is 2560 px wide is
  detected, and the framed pictures are then rendered at double size. Nothing else changes.
  They are heavier, though: see the next section.

Check the pictures after replacing screenshots. Where a view starts on a tall page is set by
named anchors in `src/af.js` (`ANCHORS`): if the layout of a screen changes a lot, a view may
start a little too high or too low, and the number to adjust is there.

## Keeping the folder light

This folder is committed to a public repository and aims to stay under 40 MB. The build prints
the weight of the folder at the end and says so when it is over. If that happens:

- `--framed-scale 1` renders the framed screenshots at single density even when the
  screenshots are at double density (this is where most of the extra weight comes from);
- `--without <screen>` leaves out the screens that are not needed;
- the framed pictures of a screen that is never used can simply be deleted before committing:
  they are the only outputs that grow with the number of screenshots.

## How the templates work

- Every asset is an HTML page of a fixed size. Open any file in `src/` or `pitch/` in a browser
  to see it; add `?lang=en` for English and `?theme=dark` where it makes sense.
- `src/af.css` holds the colours and components of the app (the same tokens as
  `apps/desktop/src/index.css`). If a colour changes in the app, change it there.
- `src/af.js` defines the components (`<af-lockup>`, `<af-tok>`, `<af-ring>`, `<af-chip>`,
  `<af-win>` for a screenshot in a window, `<af-illus>` for the drawn stand-ins) and
  `AF.Timeline`, the keyframe timeline of the animations.
- Italian text is written in the HTML; an element with `data-en="…"` is swapped for English.
  The pitch has one HTML file per language.
- Animations are not recorded. A frame is a pure function of its time: the build asks the page
  for each frame, takes a picture, and encodes the pictures with ffmpeg. Open
  `src/animated/loop.html` or `teaser.html` in a browser to watch them play.
- Pictures and video frames are rendered with WebKit, the engine the app itself runs in; the
  PDF with Chromium, the only one that prints to PDF.
- The logo files are written by `lib/brand.mjs`. The outline of the name was produced once with
  `src/brand/wordmark-outline.swift` and is kept in `src/brand/wordmark.mjs`.

## Rules for anything added here

These assets must not age and must not claim anything that is not true.

- No dates, years, version numbers, prices, "new", "beta" or "coming soon".
- No numbers that will change: users, downloads, counts of sounds or sentences, accuracy.
- "Claude" at most, never the name or tier of a model.
- Nothing invented: no testimonials, awards, percentages, logos of other companies.
- The local scorer judges pronunciation; Claude explains, from text only. Never write or draw
  it the other way round.
- No e-mail address or phone number: the contact is giorgiolovecchio.com.
- The code is public and all rights are reserved: do not call it open source. Do not mention
  app stores.
- Italian with its accents and typographic apostrophes; English in a plain, calm register.
- An outcome is never colour alone: icon, label and underline go with it.
