---
name: hyperframes-mastery
description: Use when you need GSAP-timeline choreography, kinetic code/syntax highlighting, or rich DOM-based motion graphics that exceed what Remotion ergonomically provides. Covers the Hyperframes-as-clip-source pattern where Hyperframes renders to MP4 and Remotion uses it via OffthreadVideo.
---

# Hyperframes Mastery — HTML/CSS/GSAP-to-Video, composed with Remotion

## What Hyperframes is

[Hyperframes](https://github.com/heygen-com/hyperframes) is HeyGen's open-source HTML/CSS/JS-to-MP4 renderer. Apache 2.0. Designed to be LLM/agent-friendly — you write **plain HTML** with embedded CSS and JS (GSAP, Anime.js, Motion One), Hyperframes drives a headless browser frame-by-frame and encodes via FFmpeg. **Not a React framework.** No JSX, no build step.

**It is a Remotion competitor**, not an extension. But the two compose cleanly: HF renders silent clips → Remotion uses them as `<OffthreadVideo>` sources.

## When to pick Hyperframes over Remotion

| Scenario | Pick |
|----------|------|
| Audio sync, scene chaining, captions, master timeline | **Remotion** |
| Frame-synced GSAP timelines (`tl.to(...,4.839)`) | **Hyperframes** |
| Kinetic typography with stagger choreography | Either, HF feels more natural |
| Code/syntax highlighting (prism.js, highlight.js) | **Hyperframes** (drop-in) |
| Animated diff with line stagger + flash | **Hyperframes** (HTML pre+code is native) |
| Per-character text animation | Tie |
| Particles, complex SVG morph | **Hyperframes** (no React VDOM overhead) |
| Multi-scene composition with audio | **Remotion** (HF has no audio) |

**Rule:** Remotion is the master. Hyperframes is a clip factory for the beats where DOM/GSAP wins.

## The hybrid pattern (the only pattern you need)

```
hyperframes/scene-foo.html
   ↓ npx hyperframes render
public/clips/hyperframes_foo.mp4
   ↓ <OffthreadVideo src={staticFile('clips/hyperframes_foo.mp4')} />
Remotion master composition (with VO + captions on top)
```

Hyperframes outputs **silent** mp4s. Remotion handles audio. Frame rates must match (both 30fps). `<OffthreadVideo>` extracts frames via FFmpeg at render time so timing is frame-perfect.

## Install (one-time)

```bash
# Requires Node 22+ and FFmpeg
node --version  # must be ≥ 22
which ffmpeg    # required

npm install -g hyperframes  # or use npx
```

## Project layout

```
my-video/
├── src/                          # Remotion master composition (React)
├── public/clips/                 # mp4s — Hyperframes outputs here
├── hyperframes/
│   ├── scene-architecture.html
│   ├── scene-diff.html
│   └── render.sh                 # convenience wrapper
└── package.json
```

## Minimal scene template

```html
<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    html, body { margin: 0; width: 1920px; height: 1080px; background: #1c1a18; overflow: hidden; }
    body { font-family: 'Space Grotesk', sans-serif; color: #FFF3E6; }
    .stage { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; }
  </style>
  <script src="https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js"></script>
</head>
<body>
  <div class="stage">
    <h1 id="hero" style="font-size: 200px; opacity: 0;">EVERY LINE</h1>
  </div>
  <script>
    // Build a paused timeline; Hyperframes seeks it frame-by-frame.
    const tl = gsap.timeline({ paused: true });
    tl.to('#hero', { opacity: 1, duration: 0.5, ease: 'power2.out' }, 0);
    tl.to('#hero', { scale: 1.05, duration: 2, ease: 'sine.inOut', yoyo: true, repeat: -1 }, 0.5);

    // Expose for Hyperframes seeker
    window.__timelines = { main: tl };
  </script>
</body>
</html>
```

## Render CLI

```bash
# Basic render — 30fps, 10s, mp4
npx hyperframes render \
  hyperframes/scene-diff.html \
  --output public/clips/hyperframes_diff.mp4 \
  --fps 30 \
  --duration 10 \
  --width 1920 \
  --height 1080

# WebM with alpha (for transparent overlays)
npx hyperframes render scene.html --output out.webm --format webm --transparent

# Quality flags
--quality high|standard|draft
--workers 4              # parallel frame extraction
--docker                 # deterministic, slower
```

## Patterns that win

### 1. GSAP timeline frame-sync
```js
const tl = gsap.timeline({ paused: true });
tl.from('.line', { opacity: 0, y: 20, stagger: 0.08, duration: 0.3 }, 0.5);
tl.to('.flash', { background: 'rgba(155,184,106,0.45)', duration: 0.2, yoyo: true, repeat: 1 }, 1.0);
window.__timelines = { main: tl };
```

### 2. Code diff with prism.js syntax highlighting
```html
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/prism/1.29.0/themes/prism-tomorrow.min.css">
<script src="https://cdnjs.cloudflare.com/ajax/libs/prism/1.29.0/prism.min.js"></script>
<script src="https://cdnjs.cloudflare.com/ajax/libs/prism/1.29.0/components/prism-yaml.min.js"></script>

<pre><code class="language-yaml">
fears:
  - "being looked at while still becoming"
  - "saying the wrong word and meaning it"
</code></pre>
```
Prism colors run automatically; animate the `<code>` element wrapper.

### 3. Letter-by-letter typewriter
```js
const text = "the doubt proves the thing it doubts.";
const target = document.querySelector('#quote');
target.textContent = '';
[...text].forEach((c, i) => {
  const span = document.createElement('span');
  span.textContent = c; span.style.opacity = 0;
  target.appendChild(span);
  tl.to(span, { opacity: 1, duration: 0.01 }, i * 0.025);
});
```

### 4. Compose into Remotion
```tsx
// In your scene file, replace a hand-rolled component with the rendered clip
{frame >= 1660 && frame < 1830 && (
  <OffthreadVideo
    src={staticFile("clips/hyperframes_diff.mp4")}
    style={{ width: "100%", height: "100%", objectFit: "cover" }}
    playbackRate={1}
    volume={0}
  />
)}
```

## Gotchas

- **Hyperframes is silent.** All audio lives in Remotion `<Audio>` components.
- **FPS must match.** If HF renders at 60 and Remotion at 30, motion looks doubled. Always 30/30.
- **Resolution must match.** HF at 1920×1080, Remotion comp at 1920×1080.
- **Body must be dimensioned in CSS** (`width: 1920px; height: 1080px`) — HF doesn't auto-fit.
- **External CDN scripts work** in HF render (it loads them in the headless Chromium). Same-origin issues only if you use credentials.
- **GSAP timeline must be `paused: true`** and exposed on `window.__timelines.main`. Auto-playing timelines tear during render.

## Workflow

1. Sketch the scene as plain HTML in a browser first — open `scene.html` directly, hit refresh, iterate
2. Wire the `paused` GSAP timeline + expose on `window`
3. Render: `npx hyperframes render scene.html --output public/clips/x.mp4 --fps 30 --duration 10`
4. Drop into Remotion via `<OffthreadVideo src={staticFile('clips/x.mp4')} />`
5. Re-render Remotion: `npm run render`

## When NOT to bother

- Beat is < 3 seconds — install + setup overhead exceeds payoff
- Animation is purely React-state-driven (e.g. depends on Remotion props per frame) — keep in Remotion
- You're 1 hour from submission — don't switch frameworks under deadline pressure

## Sources
- https://github.com/heygen-com/hyperframes
- https://hyperframes.heygen.com/getting-started
- https://hyperframes.heygen.com/guides/hyperframes-vs-remotion
- https://hyperframes.heygen.com/packages/cli
