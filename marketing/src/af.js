/*
 * AccentForge marketing kit: shared behaviour for every template (static, animated, pitch).
 *
 * - Components as custom elements: <af-mark>, <af-lockup>, <af-ico>, <af-tok>, <af-ring>,
 *   <af-chip>, <af-win>, <af-illus>. They render the same shapes as the app, from the same tokens.
 * - Screenshot slots: <af-win shots="conversation-light-1280, drill-result-light-1280"> shows the
 *   first screenshot that exists in marketing/screenshots/. When none exists the slot is replaced
 *   by its <template> fallback, or removed. Nothing breaks when a file is missing.
 * - Languages: Italian is written in the HTML; an element with data-en="…" is swapped when the
 *   page is opened with ?lang=en. A page that declares <html lang="en"> is English as written.
 * - AF.Timeline: a small keyframe timeline driven by time, so the build can render any frame of
 *   an animation exactly (and a browser can simply play it).
 *
 * A classic script on purpose (Chromium refuses ES modules from file://). Load it at the end of
 * <body>, after the markup it upgrades.
 */
(() => {
  "use strict";

  const script = document.currentScript;
  const SHOTS_URL = new URL("../screenshots/", script.src).href;
  const params = new URLSearchParams(location.search);
  const root = document.documentElement;
  // ?lang= wins; without it the page's own <html lang> decides (the English pitch is its own file).
  const LANG = (params.get("lang") ?? root.lang) === "en" ? "en" : "it";
  const CAPTURE = params.has("capture");
  root.lang = LANG;
  if (params.get("theme")) root.dataset.theme = params.get("theme") === "dark" ? "dark" : "light";

  /* ------------------------------------------------------------------ icons */

  // Same drawings as apps/desktop/src/components/icons.tsx (24 × 24, stroked).
  const ICONS = {
    good: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    near: '<path d="M4 13.5c2-3.5 4.5-3.5 8 0s6 3.5 8 0"/>',
    off: '<path d="m6.5 6.5 11 11M17.5 6.5l-11 11"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/>',
    speaker:
      '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4Z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11"/>',
    voice:
      '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19.5a5.5 5.5 0 0 1 11 0M17 8.5a4 4 0 0 1 0 5M19.5 6a8 8 0 0 1 0 10"/>',
    drill: '<path d="M4 10v4M8 6.5v11M12 3.5v17M16 7.5v9M20 10.5v3"/>',
    conversation:
      '<path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h7A2.5 2.5 0 0 1 16 6.5v4a2.5 2.5 0 0 1-2.5 2.5H9l-3.5 3v-3A2.5 2.5 0 0 1 4 10.5v-4Z"/><path d="M16 9h1.5A2.5 2.5 0 0 1 20 11.5v3.5a2.5 2.5 0 0 1-1.5 2.3V20l-3-2.5h-3"/>',
    progress: '<path d="M4 20V4M4 20h16"/><path d="m7.5 15 3.5-4 3 2.5 4.5-6"/>',
    retry: '<path d="M19.5 12a7.5 7.5 0 1 1-2.4-5.5"/><path d="M19.5 4.5v4h-4"/>',
    key: '<circle cx="8" cy="15" r="3.5"/><path d="m10.5 12.5 8-8M15.5 7.5l2.5 2.5M13 10l2 2"/>',
    system: '<rect x="3.5" y="5" width="17" height="11.5" rx="2"/><path d="M9 20h6M12 16.5V20"/>',
    sun: '<circle cx="12" cy="12" r="3.8"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
    moon: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10Z"/>',
    arrow: '<path d="M5 12h14M13.5 6.5 19 12l-5.5 5.5"/>',
    down: '<path d="M12 5v14M6.5 13.5 12 19l5.5-5.5"/>',
    lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
    text: '<path d="M5 6.5h14M5 11h14M5 15.5h9"/>',
    keyboard:
      '<rect x="3" y="6.5" width="18" height="11" rx="2.5"/><path d="M7 10.5h.01M10.5 10.5h.01M14 10.5h.01M17.5 10.5h.01M8 14h8"/>',
    repeat: '<path d="M4.5 11V9.5a3 3 0 0 1 3-3h11M15.5 3.5l3 3-3 3M19.5 13v1.5a3 3 0 0 1-3 3h-11M8.5 20.5l-3-3 3-3"/>',
    layout: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M9.5 4.5v15"/>',
    headphones: '<path d="M4.5 14.5v-2a7.5 7.5 0 0 1 15 0v2"/><rect x="3.5" y="13.5" width="4" height="6.5" rx="1.8"/><rect x="16.5" y="13.5" width="4" height="6.5" rx="1.8"/>',
  };

  const icon = (name, cls = "") =>
    `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] ?? ""}</svg>`;

  // Italian labels of the three score states, as in the app (the UI is in Italian).
  const STATE_LABEL = { good: "bene", near: "quasi", off: "da rivedere" };

  const esc = (s) =>
    String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

  /* ------------------------------------------------------------------ screenshots */

  /*
   * Where a view starts when a screenshot is taller than its window, in CSS pixels of the
   * screenshot's own width (1280 / 820 / 390). Values are clamped, so a layout change can only
   * make a view start a little higher or lower, never break it.
   */
  const ANCHORS = {
    "drill-result": {
      results: { 1280: 656, 820: 698, 390: 776 },
      word: { 1280: 1100, 820: 1110, 390: 1300 },
    },
    "drill-word": {
      results: { 1280: 656, 820: 698, 390: 776 },
      word: { 1280: 1100, 820: 1110, 390: 1300 },
      practice: { 1280: 1290, 820: 1130, 390: 1632 },
    },
  };

  const parseShot = (name) => {
    const m = /^(.*)-(light|dark)-(\d+)$/.exec(name);
    return m ? { screen: m[1], theme: m[2], width: Number(m[3]) } : null;
  };

  const anchorOf = (name, value) => {
    if (value == null || value === "") return 0;
    if (!Number.isNaN(Number(value))) return Number(value);
    const shot = parseShot(name);
    return (shot && ANCHORS[shot.screen]?.[value]?.[shot.width]) ?? 0;
  };

  // The build injects the list of usable screenshots (window.__AF_SHOTS). Opened by hand in a
  // browser, the page finds out by trying to load each file.
  const injected = window.__AF_SHOTS ?? null;
  const probes = new Map();
  const probe = (name) => {
    if (injected) return Promise.resolve(Boolean(injected[name]));
    if (!probes.has(name)) {
      probes.set(
        name,
        new Promise((resolve) => {
          const img = new Image();
          img.onload = () => resolve(true);
          img.onerror = () => resolve(false);
          img.src = `${SHOTS_URL}${name}.png`;
        }),
      );
    }
    return probes.get(name);
  };

  /**
   * First existing screenshot of a comma-separated list, or null.
   * "name@2x" only counts when the file was taken at twice the pixel density (or more): use it
   * for a slot that would have to enlarge a normal screenshot.
   */
  const firstShot = async (list) => {
    for (const entry of String(list ?? "").split(",").map((s) => s.trim()).filter(Boolean)) {
      const [name, need] = entry.split("@");
      if (!(await probe(name))) continue;
      if (need) {
        const density = (injected?.[name]?.w ?? 0) / (parseShot(name)?.width ?? 1);
        if (density < Number.parseFloat(need) - 0.01) continue;
      }
      return name;
    }
    return null;
  };

  /** Width of the navigation column of a screenshot, in CSS pixels (0 when unknown). */
  const navWidth = (name) => injected?.[name]?.nav ?? 0;

  const loadImage = (name) =>
    new Promise((resolve) => {
      const img = new Image();
      img.alt = "";
      img.decoding = "sync";
      img.onload = () => (img.decode ? img.decode().then(() => resolve(img), () => resolve(img)) : resolve(img));
      img.onerror = () => resolve(null);
      img.src = `${SHOTS_URL}${name}.png`;
    });

  const pending = [];
  const track = (promise) => {
    pending.push(promise);
    return promise;
  };

  /* ------------------------------------------------------------------ components */

  // Each mark carries its own gradient: ids must be unique when a page shows more than one.
  let markCount = 0;
  const markSvg = (tone) => {
    const id = `af-mark-${(markCount += 1)}`;
    const [box, bars] =
      tone === "inverse"
        ? ["var(--af-on-brand)", "var(--af-brand)"]
        : tone === "mono"
          ? ["currentColor", "var(--af-canvas)"]
          : [`url(#${id})`, "var(--af-on-brand)"];
    return (
      `<svg viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1">` +
      '<stop offset="0" style="stop-color:var(--af-brand-from)"/><stop offset="1" style="stop-color:var(--af-brand-to)"/>' +
      `</linearGradient></defs><rect width="32" height="32" rx="9" fill="${box}"/>` +
      `<g fill="none" stroke="${bars}" stroke-width="2.6" stroke-linecap="round">` +
      '<path d="M7.5 18v3"/><path d="M11.75 15v9"/><path d="M16 12.5v14"/><path d="M20.25 15.5v8"/>' +
      '<path d="M24.5 18v3"/><path d="M15.6 8.4l3.4-3.2"/></g></svg>'
    );
  };

  customElements.define(
    "af-mark",
    class extends HTMLElement {
      connectedCallback() {
        this.innerHTML = markSvg(this.getAttribute("tone"));
      }
    },
  );

  customElements.define(
    "af-lockup",
    class extends HTMLElement {
      connectedCallback() {
        const tone = this.getAttribute("tone") ?? "";
        this.innerHTML = `<af-mark tone="${tone}"></af-mark><span class="lockup-name">AccentForge</span>`;
      }
    },
  );

  customElements.define(
    "af-ico",
    class extends HTMLElement {
      connectedCallback() {
        this.outerHTML = icon(this.getAttribute("name"), this.className);
      }
    },
  );

  /*
   * <af-tok state="off">think</af-tok>
   * <af-tok states="plain,off,good">think</af-tok>   stacked faces, for animations: the timeline
   *                                                  fades .tok-face:nth-child(n) in and out.
   */
  customElements.define(
    "af-tok",
    class extends HTMLElement {
      connectedCallback() {
        if (this.dataset.done) return;
        this.dataset.done = "1";
        const word = esc(this.textContent.trim());
        const states = (this.getAttribute("states") ?? this.getAttribute("state") ?? "plain").split(",");
        const stacked = states.length > 1;
        const face = (state, i) => {
          // In a stack every face keeps room for the icon, so the token never changes width.
          const mark =
            state === "plain"
              ? stacked
                ? `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"></svg>`
                : ""
              : icon(state);
          const cls = `tok-face ${state}${i > 0 ? " tok-to" : ""}${stacked ? " tok-stacked" : ""}`;
          return `<span class="${cls}" data-state="${state}">${mark}<span class="tok-word">${word}</span></span>`;
        };
        this.innerHTML = states.map(face).join("");
        if (this.hasAttribute("selected")) this.classList.add("tok-selected");
      }
    },
  );

  /*
   * <af-ring value="68" state="near"></af-ring>
   * <af-ring value="0" states="near,good"></af-ring>   layered colors; ring.set(n) moves the arc.
   */
  const RING_R = 45.75;
  const RING_C = 2 * Math.PI * RING_R;
  customElements.define(
    "af-ring",
    class extends HTMLElement {
      connectedCallback() {
        if (this.dataset.done) return;
        this.dataset.done = "1";
        const states = (this.getAttribute("states") ?? this.getAttribute("state") ?? "near").split(",");
        const bare = this.hasAttribute("bare");
        const arcs = states
          .map(
            (s, i) =>
              `<circle class="ring-arc ${s}" data-state="${s}" cx="50" cy="50" r="${RING_R}" stroke-dasharray="${RING_C}"${i > 0 ? ' style="opacity:0"' : ""}/>`,
          )
          .join("");
        const labels = states
          .map(
            (s, i) =>
              `<span class="${s}${states.length > 1 ? " ring-layer" : ""}" data-state="${s}"${i > 0 ? ' style="opacity:0"' : ""}>${icon(s)}${STATE_LABEL[s] ?? ""}</span>`,
          )
          .join("");
        this.innerHTML =
          `<svg viewBox="0 0 100 100" aria-hidden="true"><circle class="ring-track" cx="50" cy="50" r="${RING_R}"/>${arcs}</svg>` +
          `<div class="ring-in"><span class="ring-num"></span>${bare ? "" : `<span class="ring-state">${labels}</span>`}</div>`;
        this.set(Number(this.getAttribute("value") ?? 0));
      }

      /** 0–100: moves the arc and the number. */
      set(value) {
        const v = Math.max(0, Math.min(100, value));
        for (const arc of this.querySelectorAll(".ring-arc")) {
          arc.style.strokeDashoffset = String(RING_C * (1 - v / 100));
          // A zero-length arc with round caps would still paint a dot.
          arc.style.visibility = v < 0.5 ? "hidden" : "visible";
        }
        this.querySelector(".ring-num").textContent = String(Math.round(v));
      }
    },
  );

  /*
   * <af-chip exp="θ" det="t" score="28" state="off" note="sostituito"></af-chip>
   * Optional second state for animations: to-det, to-score, to-state (fade .chip-layer in).
   */
  customElements.define(
    "af-chip",
    class extends HTMLElement {
      connectedCallback() {
        if (this.dataset.done) return;
        this.dataset.done = "1";
        const a = (n) => this.getAttribute(n);
        const face = (det, score, state, note, layer) =>
          `<div class="chip-face${layer ? " chip-layer" : ""}"><div class="chip-box ${state}">` +
          `<div class="chip-row chip-exp">${esc(a("exp") ?? "–")}</div>` +
          `<div class="chip-row chip-det">${esc(det ?? "–")}</div>` +
          `<div class="chip-score">${icon(state)}<span class="chip-num">${esc(score ?? "")}</span></div></div>` +
          (note ? `<span class="chip-note ${state}">${esc(note)}</span>` : "") +
          "</div>";
        let html = face(a("det"), a("score"), a("state") ?? "good", a("note"), false);
        if (a("to-state")) html += face(a("to-det") ?? a("det"), a("to-score"), a("to-state"), a("to-note"), true);
        this.innerHTML = html;
      }
    },
  );

  /*
   * <af-win shots="drill-result-light-1280" scroll="results" style="width:1180px; --view-h:737px">
   *
   * A window frame around the first screenshot of the list that exists.
   *   scroll     where the view starts: an anchor name (see ANCHORS) or a number of CSS pixels
   *   --view-h   height of the view; without it the window shows the whole screenshot
   *   bar="none" no title bar
   *   crop="main" leave the navigation column out and show only the page (for scrolled details:
   *              the navigation of a tall screenshot is empty below its first screen)
   *   alt        text alternative of the screenshot (kept in the tagged PDF of the pitch)
   * Children <af-layer shots="…" scroll="…"> stack several screenshots in one window (animations).
   * With no screenshot available the element is replaced by its <template> content, or removed.
   */
  class AfWin extends HTMLElement {
    connectedCallback() {
      if (this.dataset.done) return;
      this.dataset.done = "1";
      this.ready = track(this.build());
    }

    async build() {
      const fallback = this.querySelector(":scope > template");
      const layerEls = [...this.querySelectorAll(":scope > af-layer")];
      const specs = layerEls.length
        ? layerEls.map((el) => ({ id: el.id, shots: el.getAttribute("shots"), scroll: el.getAttribute("scroll") }))
        : [{ id: "", shots: this.getAttribute("shots"), scroll: this.getAttribute("scroll") }];

      const layers = [];
      for (const spec of specs) {
        const name = await firstShot(spec.shots);
        const img = name ? await loadImage(name) : null;
        layers.push({ ...spec, name: img ? name : null, img });
      }
      const first = layers.find((l) => l.img);
      if (!first) {
        // The parent can adapt its layout with a .no-shot rule.
        this.parentElement?.classList.add("no-shot");
        if (fallback) this.replaceWith(fallback.content.cloneNode(true));
        else this.remove();
        return;
      }

      const shot = parseShot(first.name);
      this.dataset.theme = shot.theme;
      this.dataset.shot = first.name;
      // For the build report: what this window shows, and how many of its layers had no file.
      this.dataset.shots = layers.filter((l) => l.img).map((l) => l.name).join(",");
      const missing = layers.filter((l) => !l.img).length;
      if (missing) this.dataset.missing = String(missing);
      const bar =
        this.getAttribute("bar") === "none"
          ? ""
          : '<div class="win-bar"><i></i><i></i><i></i><span>AccentForge</span></div>';
      this.innerHTML = `${bar}<div class="win-view"></div>`;
      this.view = this.querySelector(".win-view");
      const fixed = getComputedStyle(this).getPropertyValue("--view-h").trim();
      if (fixed) this.view.style.height = fixed;

      this.layers = layers;
      const alt = this.getAttribute("alt") ?? "";
      layers.forEach((layer, i) => {
        if (!layer.img) return;
        // Described once, on the first picture; in a stack the others are the same screen later on.
        layer.img.alt = layer === first ? alt : "";
        if (layers.length === 1) {
          this.view.append(layer.img);
          layer.el = layer.img;
        } else {
          const box = document.createElement("div");
          box.className = "win-layer";
          if (layer.id) box.id = layer.id;
          if (i > 0) box.style.opacity = "0";
          box.append(layer.img);
          this.view.append(box);
          layer.el = box;
        }
      });
      // A stack of layers has no height of its own: without --view-h use the first screenshot's.
      if (layers.length > 1 && !fixed) {
        this.view.style.aspectRatio = `${first.img.naturalWidth} / ${first.img.naturalHeight}`;
      }
      for (const layer of layers) if (layer.img) this.scrollLayer(layer, anchorOf(layer.name, layer.scroll));
    }

    /** Scale, navigation width and scroll range of a layer in this window. */
    geometry(layer) {
      const shot = parseShot(layer.name);
      const nav = this.getAttribute("crop") === "main" ? navWidth(layer.name) : 0;
      // CSS pixels of this window per CSS pixel of the screenshot.
      const scale = this.view.clientWidth / (shot.width - nav);
      const shown = (layer.img.naturalHeight / layer.img.naturalWidth) * shot.width * scale;
      return { shot, nav, scale, max: Math.max(0, shown - this.view.clientHeight) };
    }

    /** Scroll one layer to `top`, in CSS pixels of the screenshot's own width (clamped). */
    scrollLayer(layer, top) {
      if (!layer?.img) return;
      const { shot, nav, scale, max } = this.geometry(layer);
      const y = Math.max(0, Math.min(max, top * scale));
      layer.img.style.width = `${(shot.width * scale).toFixed(2)}px`;
      layer.img.style.maxWidth = "none";
      layer.img.style.transform = `translate(${(-nav * scale).toFixed(2)}px, ${-y.toFixed(2)}px)`;
    }

    /** How far a layer can scroll, in CSS pixels of the screenshot's own width. */
    maxScroll(id) {
      const layer = this.layers?.find((l) => l.id === id) ?? this.layers?.[0];
      if (!layer?.img) return 0;
      const { scale, max } = this.geometry(layer);
      return max / scale;
    }

    /** For timelines: scroll the layer with this id (or the only layer) to an anchor or a number. */
    scrollTo(id, top) {
      const layer = this.layers?.find((l) => l.id === id) ?? this.layers?.[0];
      if (layer?.img) this.scrollLayer(layer, typeof top === "number" ? top : anchorOf(layer.name, top));
    }

    anchor(id, value) {
      const layer = this.layers?.find((l) => l.id === id) ?? this.layers?.[0];
      return layer?.name ? anchorOf(layer.name, value) : 0;
    }

    has(id) {
      return Boolean(this.layers?.find((l) => l.id === id)?.img);
    }
  }
  customElements.define("af-win", AfWin);

  /* ------------------------------------------------------------------ illustrations */

  // Drawn examples of two screens and of the data flow, in the app's own shapes. They stand in
  // for a screenshot that is not available and never pretend to be one (no window frame).
  // The two screens are in Italian in every language version, like the app itself; only the
  // data-flow diagram, which is not a screen, is translated.
  const t2 = (it, en) => (LANG === "en" ? en : it);

  const ILLUS = {
    conversation: () => `
      <div class="illus illus-conversation">
        <div class="pills"><span class="pill">${icon("conversation")}Scenario: <b>colloquio di lavoro</b></span></div>
        <div class="bubble bubble-them">
          <div class="bubble-who">${icon("speaker")}Interlocutore</div>
          <div class="bubble-text">How long have you worked with that team?</div>
        </div>
        <div class="bubble bubble-me">
          <div class="bubble-who">${icon("mic")}Tu</div>
          <div class="bubble-toks">
            <af-tok state="good">I</af-tok><af-tok state="good">worked</af-tok><af-tok state="off">there</af-tok><af-tok state="good">since</af-tok><af-tok state="off">three</af-tok><af-tok state="good">years</af-tok>
          </div>
        </div>
        <div class="note-row"><b>Detto in modo più naturale</b><span><s>since three years</s> → <ins>for three years</ins></span></div>
        <div class="pills">
          <span class="pill">Parole al minuto: <b>112</b></span>
          <span class="pill">Pause: <b>2</b></span>
          <span class="pill">Riempitivi: <b>1</b></span>
        </div>
      </div>`,

    progress: () => {
      const row = (state, ipa, name, hint, v) =>
        `<div class="sound-row ${state}"><span class="sound-ipa">${ipa}</span>` +
        `<div class="sound-main"><span class="sound-name">${name} <span>${hint}</span></span>` +
        `<div class="sound-bar"><i style="--v:${v}%"></i></div></div>` +
        `<span class="badge ${state}">${icon(state)}${STATE_LABEL[state]}</span></div>`;
      return `
      <div class="illus illus-progress">
        <div class="sounds">
          ${row("off", "θ", "TH", "di think", 34)}
          ${row("off", "ð", "TH", "di this", 42)}
          ${row("near", "ɪ", "I corta", "di ship", 61)}
          ${row("near", "ə", "Schwa", "di about", 68)}
          ${row("good", "h", "H", "di house", 88)}
        </div>
        <svg class="spark" viewBox="0 0 400 110" aria-hidden="true">
          <path class="spark-grid" d="M0 28h400M0 64h400M0 100h400"/>
          <path class="spark-area" d="M8 86 C48 80 62 88 100 74 S160 66 196 58 S262 52 296 38 S360 30 392 20 V100 H8 Z"/>
          <path class="spark-line" d="M8 86 C48 80 62 88 100 74 S160 66 196 58 S262 52 296 38 S360 30 392 20"/>
          <circle class="spark-dot" cx="392" cy="20" r="6"/>
        </svg>
      </div>`;
    },

    privacy: () => `
      <div class="illus flow">
        <div class="flow-zone">
          <div class="flow-label">${icon("system")}${t2("Sul tuo Mac", "On your Mac")}</div>
          <div class="flow-steps">
            <div class="flow-step">${icon("mic")}<b>${t2("La tua voce", "Your voice")}</b><span>${t2("La registrazione resta qui", "The recording stays here")}</span></div>
            ${icon("arrow", "flow-arrow")}
            <div class="flow-step">${icon("drill")}<b>${t2("Motore locale", "Local scorer")}</b><span>${t2("Riconosce i suoni e li confronta", "Recognises the sounds and compares them")}</span></div>
            ${icon("arrow", "flow-arrow")}
            <div class="flow-step">${icon("good")}<b>${t2("Punteggi", "Scores")}</b><span>${t2("Parola per parola, suono per suono", "Word by word, sound by sound")}</span></div>
          </div>
        </div>
        <div class="flow-link">${icon("down")}${t2("Esce solo testo: la frase e ciò che il motore ha trovato", "Only text leaves: the sentence and what the scorer found")}</div>
        <div class="flow-zone flow-out">
          <div class="flow-label">${icon("text")}Claude</div>
          <div class="flow-steps">
            <div class="flow-step">${icon("text")}<b>${t2("Spiega l’errore", "Explains the error")}</b><span>${t2("Non sente l’audio e non dà voti alla pronuncia", "Never hears audio, never grades pronunciation")}</span></div>
          </div>
        </div>
      </div>`,
  };

  customElements.define(
    "af-illus",
    class extends HTMLElement {
      connectedCallback() {
        if (this.dataset.done) return;
        this.dataset.done = "1";
        this.innerHTML = (ILLUS[this.getAttribute("kind")] ?? (() => ""))();
      }
    },
  );

  /* ------------------------------------------------------------------ language */

  if (LANG === "en") {
    for (const el of document.querySelectorAll("[data-en]")) el.innerHTML = el.dataset.en;
    if (document.title && root.dataset.titleEn) document.title = root.dataset.titleEn;
  }

  /* ------------------------------------------------------------------ timeline */

  const EASE = {
    linear: (p) => p,
    in: (p) => p * p * p,
    out: (p) => 1 - (1 - p) ** 3,
    inOut: (p) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2),
    // A soft overshoot for things that pop in.
    back: (p) => 1 + 2.2 * (p - 1) ** 3 + 1.2 * (p - 1) ** 2,
  };

  const TRANSFORM = new Set(["x", "y", "scale", "rotate"]);

  /**
   * Keyframes over time, evaluated for any time: seek(t) is a pure function of t, so frames can
   * be rendered one by one in any order.
   *
   *   tl.key(target, "opacity", [[0, 0], [400, 1, "out"]])   // [time ms, value, ease of the segment ending here]
   *   tl.fn([[0, 0], [900, 68, "out"]], (v) => ring.set(v))
   *
   * Properties: opacity, x, y (px), scale, rotate (deg), any CSS custom property ("--p").
   */
  class Timeline {
    constructor(duration) {
      this.duration = duration;
      this.tracks = [];
    }

    key(target, prop, keys) {
      const els =
        typeof target === "string" ? [...document.querySelectorAll(target)] : target instanceof Element ? [target] : [...(target ?? [])];
      for (const el of els) this.tracks.push({ el, prop, keys });
      return this;
    }

    fn(keys, apply) {
      this.tracks.push({ keys, apply });
      return this;
    }

    /** Fade (and rise) in at `at`, out at `until` (omit to stay). */
    show(target, at, until, { dur = 450, rise = 18, out = 350 } = {}) {
      const o = [[at, 0], [at + dur, 1, "out"]];
      if (until != null) o.push([until, 1], [until + out, 0, "in"]);
      this.key(target, "opacity", o);
      if (rise) this.key(target, "y", [[at, rise], [at + dur, 0, "out"]]);
      return this;
    }

    static value(keys, t) {
      if (t <= keys[0][0]) return keys[0][1];
      for (let i = 1; i < keys.length; i += 1) {
        const [t1, v1, ease] = keys[i];
        if (t <= t1) {
          const [t0, v0] = keys[i - 1];
          if (t1 === t0) return v1;
          const p = (EASE[ease] ?? EASE.inOut)((t - t0) / (t1 - t0));
          return v0 + (v1 - v0) * p;
        }
      }
      return keys[keys.length - 1][1];
    }

    seek(t) {
      const transforms = new Map();
      for (const track of this.tracks) {
        const v = Timeline.value(track.keys, t);
        if (track.apply) {
          track.apply(v, t);
        } else if (TRANSFORM.has(track.prop)) {
          if (!transforms.has(track.el)) transforms.set(track.el, { x: 0, y: 0, scale: 1, rotate: 0 });
          transforms.get(track.el)[track.prop] = v;
        } else if (track.prop.startsWith("--")) {
          track.el.style.setProperty(track.prop, String(v));
        } else if (track.prop === "opacity") {
          track.el.style.opacity = v.toFixed(4);
          // Fully transparent things must not catch a stray paint or a click.
          track.el.style.visibility = v <= 0.0005 ? "hidden" : "visible";
        } else {
          track.el.style[track.prop] = String(v);
        }
      }
      for (const [el, s] of transforms) {
        el.style.transform = `translate(${s.x.toFixed(2)}px, ${s.y.toFixed(2)}px) rotate(${s.rotate.toFixed(3)}deg) scale(${s.scale.toFixed(4)})`;
      }
    }

    /** Hand the timeline to the build (window.__seek) and, in a browser, play it in a loop. */
    start() {
      window.__duration = this.duration;
      window.__seek = (ms) => this.seek(ms);
      this.seek(0);
      if (CAPTURE) return;
      const t0 = performance.now();
      const frame = (now) => {
        this.seek((now - t0) % this.duration);
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    }
  }

  /* ------------------------------------------------------------------ public */

  const whenDefined = Promise.all(
    ["af-mark", "af-lockup", "af-tok", "af-ring", "af-chip", "af-win", "af-illus"].map((n) => customElements.whenDefined(n)),
  );

  window.AF = {
    LANG,
    CAPTURE,
    icon,
    firstShot,
    hasShot: probe,
    anchorOf,
    Timeline,
    /** Resolves when fonts, components and screenshots are in place: safe to take a picture. */
    ready: (async () => {
      await whenDefined;
      // Slots resolve asynchronously and may add more work (fallbacks with their own slots).
      let seen = -1;
      while (seen !== pending.length) {
        seen = pending.length;
        await Promise.all(pending);
        await new Promise((r) => setTimeout(r, 0));
      }
      await document.fonts.ready;
      await Promise.all(
        [...document.images].map((img) => (img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; }))),
      );
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      root.dataset.ready = "1";
    })(),
  };
})();
