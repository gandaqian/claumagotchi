# Claumagotchi — Pixel UI Tech Research (Day 2 push)

Goal: ship a Tamagotchi-style UI in Next.js 16 + Tailwind v4 + TS in ~2 days. Each item is rated **Low / Med / High** effort-to-ship.

---

## 1. Pixel-art creature assets

| Source | What | Effort | Link | Gotcha |
|---|---|---|---|---|
| **OpenGameArt — LPC / "slime" packs** | CC0/CC-BY sprite sheets, tons of blob/slime creatures with idle/walk frames | **Low** | https://opengameart.org/ | License varies per asset — check CC0 vs CC-BY-SA; attribute in README |
| **itch.io free asset packs** (e.g. "Free Pixel Adventure", "Tiny RPG") | Curated game-ready sheets, many free-for-commercial | **Low** | https://itch.io/game-assets/free | Most are 16/32px; scale with `image-rendering: pixelated` |
| **PixelLab** (pixellab.ai) | AI pixel-sprite + auto-animation; 4/8-dir rotation; Aseprite plugin | Med | https://www.pixellab.ai/ | Paid after free tier; output needs cleanup; fastest route for evolution stages |
| **Retro Diffusion** | SD model tuned for pixel art; runs via API or Replicate | Med | https://www.retrodiffusion.ai/ | Output is "pixel-styled raster" — downscale + quantize to look authentic |
| **Claude / Anthropic image gen** | Not available — Claude has no image generation API | — | — | Use OpenAI gpt-image-1 / DALL·E / Replicate instead if AI-generating |
| **Hand-draw in Aseprite/Piskel** | Free in-browser pixel editors | Med | https://www.piskelapp.com/ | A 32×32 blob with 4 frames × 5 moods × 5 stages = ~100 frames — doable in an afternoon |

**Pick:** itch.io free "slime" pack for the baseline + Piskel for per-stage/mood recolors. AI only if we have spare time.

---

## 2. Rendering approach

| Approach | Effort | Notes |
|---|---|---|
| **CSS sprite-sheet + `animation-timing-function: steps(N)`** | **Low** | Canonical retro technique. One `<div>` with `background-image`, animate `background-position` in `steps()`. Zero deps. Perfect for ≤8-frame loops. |
| `<img>` swap via React state on a tick | Low | Even simpler if you have per-frame PNGs. Use `useEffect` setInterval. |
| `<canvas>` + manual draw loop | Med | Overkill for one creature; only worth it if you need particle effects. |
| **PixiJS** | High | WebGL 2D. Powerful but heavy (~400KB) and a day to learn. Reject. |
| **Phaser** | High | Full game engine. Reject — we're not making a game loop. |
| `react-pixelart` / other niche libs | Med | Abandoned/unmaintained. Reject. |

**Gotcha:** on all approaches, set `image-rendering: pixelated; image-rendering: crisp-edges;` on the creature element or it will blur when scaled.

**Pick:** CSS sprite-sheet with `steps()`. One file per mood, scale via `transform: scale(4)`.

---

## 3. UI libraries

| Lib | What | Effort | Verdict |
|---|---|---|---|
| **NES.css** | 8-bit styled buttons, inputs, dialog bubbles, health-bar component | **Low** | **Recommend** — ships buttons, progress bars, speech balloons out of the box. Works with Tailwind; just import the CSS. https://nostalgic-css.github.io/NES.css/ |
| 98.css | Windows-98 widgets | Low | Wrong aesthetic (not 8-bit). Reject. |
| mini.css / lowlighter | Generic micro-CSS | — | Not retro. Reject. |
| PixiJS / Phaser | See above | High | Reject. |

**Gotcha with NES.css:** it opinionates on the Press Start 2P font and has hard-coded pixel borders (SVG data-URIs). It can clash with Tailwind v4 resets — load NES.css **after** Tailwind and override via layer.

---

## 4. CRT / scanline / phosphor glow

Steal from these — all pure CSS:

- **Alec Lownes "Using CSS to create a CRT"** — scanlines + flicker + curvature. https://aleclownes.com/2017/02/01/crt-display.html  **(Low effort, ~30 lines)**
- **Lucas Bebber CodePen "CSS CRT screen effect"** — classic reference. https://codepen.io/lbebber/pen/XJRdrV
- **D3nn7/crt-css** — drop-in `.crt` class. https://github.com/D3nn7/crt-css  **(Low)**
- **lmas gist** — scanlines + flicker + RGB split in one snippet. https://gist.github.com/lmas/6a1bd445bc7a7145245085f4a740d3f5

Core recipe (under 20 lines of CSS):
1. `repeating-linear-gradient` overlay for scanlines
2. Outer `box-shadow: 0 0 40px #00ff88` for phosphor bleed
3. `border-radius` + subtle inset shadow for bezel curvature
4. Optional `@keyframes flicker` on opacity (0.97 → 1.0, 150ms)

**Gotcha:** scanline overlay must be `pointer-events: none;` or it eats clicks on the creature.

---

## 5. Stage evolution / morph animation

Retro games just **cut** — no morph. The transition IS the show:
1. Flash the screen white (`filter: brightness(5)` for 200ms)
2. Play an 8-bit sparkle SFX (optional)
3. Swap sprite sheet
4. Scale-pop the new sprite (`scale(0.5 → 1.2 → 1)` over 400ms)

CSS keyframes only. No library. **Low effort, ~15 lines.**

If you want smooth morphs: **Framer Motion** `<AnimatePresence mode="wait">` with a cross-fade — but honestly the cut-flash looks more authentic.

---

## 6. Pixel fonts (Google Fonts, free)

| Font | Use for | Why |
|---|---|---|
| **VT323** | Creature speech + activity feed (body) | Tall, readable at 16–20px, terminal-feel |
| **Press Start 2P** | Headings, button labels, stat names | Iconic NES look but unreadable below 10px |
| Silkscreen | Micro UI labels | Legible at 8px but generic |

**Pick:** **VT323 for body, Press Start 2P for buttons/headings.** Pair them — this is the standard combo.

**Gotcha:** Press Start 2P has **no lowercase**. Use `text-transform: uppercase` or accept that it ignores case.

---

## 7. Open-source reference projects to pillage

- **ykhli/AI-tamago** — LLM-driven virtual pet in Next.js + TS. Closest precedent. ASCII-animation trick worth studying; they generated frames via ChatGPT. https://github.com/ykhli/AI-tamago  **(Med — pillage architecture, not sprites)**
- **OlgaSwan/petty** — Next.js + TS Tamagotchi. Good CRUD + timer patterns. https://github.com/OlgaSwan/petty
- **elisavetTriant/tamagotchi-virtual-pet** — React + MUI, stats/timer logic. https://github.com/elisavetTriant/tamagotchi-virtual-pet
- **lukebertram/react-tamagotchi** — minimal React pet. https://github.com/lukebertram/react-tamagotchi

**Gotcha:** none use Tailwind v4 or Next 16; treat as logic/reference, not drop-in.

---

## Recommended stack for Day 2 visual push

- **Assets:** itch.io free pixel slime pack + 5 recolor variants in Piskel (30 min). AI-generate only if ahead of schedule.
- **Render:** CSS sprite-sheet with `background-position` + `animation: … steps(N) infinite`. One 32×32 sheet per mood, `transform: scale(8)` to hit ~256px, centered in a 400×400 viewport.
- **UI chrome:** **NES.css** for buttons, speech bubble, and stat bars — loaded after Tailwind.
- **CRT effect:** Alec Lownes's CSS recipe, adapted to `#00ff88` phosphor on `#0d1117`. Scanlines + outer glow + subtle flicker. ~20 lines.
- **Fonts:** **VT323** (body/speech) + **Press Start 2P** (buttons/headings). Google Fonts, one `<link>`.
- **Evolution transition:** white-flash + scale-pop on sprite swap. Pure keyframes, no lib.
- **Reference code:** skim **ykhli/AI-tamago** for architecture; do NOT copy sprites.

**Total new deps: 1** (`nes.css` via CDN or npm). Everything else is CSS + PNGs.

Sources:
- [PixelLab](https://www.pixellab.ai/)
- [Retro Diffusion](https://www.retrodiffusion.ai/)
- [NES.css](https://nostalgic-css.github.io/NES.css/)
- [Alec Lownes – CSS CRT](https://aleclownes.com/2017/02/01/crt-display.html)
- [Lucas Bebber CRT CodePen](https://codepen.io/lbebber/pen/XJRdrV)
- [D3nn7/crt-css](https://github.com/D3nn7/crt-css)
- [lmas CRT gist](https://gist.github.com/lmas/6a1bd445bc7a7145245085f4a740d3f5)
- [ykhli/AI-tamago](https://github.com/ykhli/AI-tamago)
- [OlgaSwan/petty](https://github.com/OlgaSwan/petty)
- [VT323 on Google Fonts](https://fonts.google.com/specimen/VT323)
