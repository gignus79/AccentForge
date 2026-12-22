# AccentForge brand notes

AccentForge is a Mac app that trains the English pronunciation of Italian speakers and shows,
word by word, which sound to fix. These notes describe how it looks and how it speaks, so that
anything made later matches the app.

Everything here is taken from the app itself (`apps/desktop/src/index.css`,
`apps/desktop/src/components/BrandMark.tsx`). If the app changes, change `marketing/src/af.css`
and `marketing/lib/brand.mjs` to match, then run `node marketing/build.mjs`.

## Logo

The mark is a rounded square with five waveform bars and an acute accent over the tallest one:
a voice, and the accent on it. The lockup is the mark followed by the name, set in the app's
rounded display face.

| File | Use it for |
| --- | --- |
| `logo-mark.svg` | The mark on light backgrounds |
| `logo-mark-on-dark.svg` | The mark on dark backgrounds (the dark theme's gradient stops) |
| `logo-mark-mono.svg` | One colour, dark ink: print, stamps, engraving. Bars are cut out |
| `logo-mark-mono-white.svg` | One colour, white: on photos or on the brand green |
| `logo-lockup.svg` | Mark and name on light backgrounds |
| `logo-lockup-on-dark.svg` | Mark and name on dark backgrounds |
| `logo-lockup-mono.svg` | Mark and name in one colour, dark ink |
| `logo-lockup-mono-white.svg` | Mark and name in one colour, white |
| `app-icon.svg`, `app-icon-1024.png`, `app-icon-512.png`, `app-icon-256.png` | The app icon: the mark on the macOS icon grid (an 824 px body in a 1024 px canvas, transparent margin, soft shadow) |

The name in the SVG files is drawn as outlines, so the logos look the same on any computer and
need no font.

Rules:

- Keep clear space around the logo of at least a quarter of the mark's side.
- Smallest sizes: the mark 16 px, the lockup 20 px high. Below that, use the mark alone.
- The name is always written `AccentForge`: one word, capital A and F.
- Do not recolour, stretch, rotate, outline or add effects. Do not rebuild the lockup with
  another typeface.
- On a background that is neither light nor dark enough, use a one-colour version.
- The app icon's transparent margin is part of the icon: do not crop it.

## Colour

The brand is a green gradient, from leaf green at the top left to deep teal at the bottom right.
It fills the things you press or that stand for the app: primary buttons, the microphone, the
selected chip, the mark. Amber and red belong to the outcomes of a score and are not used for
decoration; the *bene* outcome is a lighter, yellower leaf green, and it always comes with its
icon and label, so it is not mistaken for the brand.

### Light theme

| Role | Hex | Notes |
| --- | --- | --- |
| Canvas (page background) | `#f0f5f3` | |
| Surface (cards) | `#ffffff` | |
| Sunken (insets, hints) | `#e6eeea` | |
| Line | `#cddbd5` | Borders, dividers: decoration only |
| Line, strong | `#6c8e81` | Borders that must be seen: 3.6:1 on surface |
| Ink | `#0c1f18` | Text: 15.6:1 on canvas, 17.1:1 on surface |
| Ink, secondary | `#39564b` | 7.3:1 on canvas |
| Ink, tertiary | `#516e62` | Small labels: 5.1:1 on canvas, 4.7:1 on sunken |
| Brand gradient | `#0b853d` → `#046d65` | At 135°. Buttons, the microphone, the mark: white on it is 4.7:1 at the lightest corner, 6.2:1 at the darkest |
| Brand (flat) | `#00785b` | Where a gradient cannot be drawn: chart lines, focus rings, fallback. White on it is 5.5:1 |
| Brand ink | `#055947` | Green text: 7.5:1 on canvas, 6.9:1 on brand soft |
| Brand soft | `#d2f1eb` | Green tint for chips and selected items |
| Good | `#3c7f2d` / soft `#e2f5dd` / ink `#2c5b21` | Ink on soft 7.0:1 |
| Near | `#b86e00` / soft `#fdefd3` / ink `#7a4700` | Ink on soft 6.8:1 |
| Off | `#c52f47` / soft `#fde3e7` / ink `#96152b` | Ink on soft 7.1:1 |

### Dark theme

| Role | Hex | Notes |
| --- | --- | --- |
| Canvas | `#08120e` | |
| Surface | `#0c1f18` | |
| Sunken | `#112a21` | |
| Line | `#1c3c30` | |
| Line, strong | `#4e7a69` | 3.5:1 on surface |
| Ink | `#e9f1ed` | 16.6:1 on canvas |
| Ink, secondary | `#acc2b9` | 10.1:1 on canvas |
| Ink, tertiary | `#87a498` | 7.1:1 on canvas |
| Brand gradient | `#0d873e` → `#027068` | At 135°. Fills only: white on it is 4.6:1 at the lightest corner, 6.0:1 at the darkest |
| Brand (flat) | `#067b5d` | Fills only: white on it is 5.3:1; as text on canvas it is 3.6:1, too low |
| Brand ink | `#5bcba1` | Green text: 9.5:1 on canvas |
| Brand soft | `#03332d` | |
| Good | `#68c553` / soft `#1a3315` / ink `#aaeb9c` | Ink on soft 9.9:1 |
| Near | `#f0b544` / soft `#382a0b` / ink `#f7d48b` | Ink on soft 9.8:1 |
| Off | `#ff7d90` / soft `#40141d` / ink `#ffb4bf` | Ink on soft 9.4:1 |

The app icon uses a slightly brighter pair, `#10964a` → `#05635d`, so that it holds its own in
the Dock; the white bars on it are a drawing, not text (3.8:1 at the lightest corner).

Contrast figures are WCAG 2 ratios computed from the hex values above.

Notes:

- For text use the *ink* of a colour, not the colour itself: in the light theme amber
  `#b86e00` on white is 4.0:1, enough for icons and large text only.
- An outcome is never shown by colour alone. Each one has its own icon, its own label and, on
  words, its own underline: none for *bene*, dashed for *quasi*, wavy for *da rivedere*.
- Backgrounds are plain. The only decoration is a soft green glow in two corners.

## Typography

- **Display** (headlines, the name, scored words, numbers): the system rounded face, San
  Francisco Rounded, through `ui-rounded`. Weight 700 for headlines with letter spacing
  −0.022em and line height about 1.06; weight 600 for scored words.
- **Text**: the system sans, San Francisco, weights 400 to 600, line height about 1.4.
- **Phonetic symbols**: Charis SIL when installed, otherwise Lucida Grande. Never the display
  face: several symbols are missing from it.
- Sentence case everywhere. Capitals only for short labels, with letter spacing.

The fonts are the ones of macOS and are not in this folder: the build reads them from the Mac
it runs on. Outside Apple platforms, pick another rounded sans for display text and a neutral
sans for text, and keep the logo files as they are.

## Shape

- Corner radii: 12 px for controls, 20 px for cards, 28 px for the main panel.
- Cards: white surface, a 1 px line, one soft shadow tinted green.
- Icons: 24 px grid, drawn with a round 1.9 px stroke, no fill.

## Tone of voice

AccentForge speaks like a patient coach sitting next to you.

- **Concrete.** Say what happened and what to do: "il TH è uscito come una T", not "pronuncia
  da migliorare".
- **Calm.** No exclamation marks, no superlatives, no promises about results.
- **Honest.** Say what the app does not do and where the scorer has limits.
- **Italian first.** The app speaks Italian, informally (*tu*). English material describes the
  app; pictures of the interface stay in Italian.
- **Who judges.** The local scorer judges pronunciation; Claude explains. Never write that
  Claude listens, hears or grades.
- **Evergreen.** No dates, version numbers, prices, counts of users or sounds, "new", "beta",
  "coming soon". Write "Claude", never a model name.

Words to keep the same everywhere:

| Italian | English |
| --- | --- |
| allenamento | practice |
| conversazione | conversation |
| progressi | progress |
| guida ai suoni | sound guide |
| motore locale | local scorer |
| voce modello | model voice |
| esito: bene, quasi, da rivedere | outcome: good, almost, to review |
| suono atteso, suono rilevato | expected sound, detected sound |

## Taglines

Italian:

- La pronuncia inglese, suono per suono.
- Ti dice quale suono. Non solo «bravo».
- Ogni parola ha il suo esito. Ogni suono, il suo punteggio.
- Fatti capire meglio, una parola alla volta.
- La tua voce non lascia il Mac.

English:

- English pronunciation, sound by sound.
- It tells you which sound. Not just “good job”.
- Every word gets an outcome. Every sound, a score.
- Be understood better, one word at a time.
- Your voice never leaves your Mac.

The first line of each list is the main one: it is used on the cover of every asset in this
folder.

---

AccentForge is an independent project by Giorgio Lovecchio (giorgiolovecchio.com). The name, the
logo and these files are not free to reuse: all rights reserved.
