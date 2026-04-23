---
name: improve-creature
description: Invoke the technical-artist agent to improve creature animations, pixel sprites, or particle/emotion effects. Use when the creature looks flat, moods feel samey, or particles are weak.
---

# /improve-creature

Invoke the **`technical-artist`** agent (defined in `.claude/agents/technical-artist.md`) to improve the visual liveliness of ClaumaGotchi — pixel sprites, creature animations, particle effects.

## When to use
- The idle animation is too subtle — the creature looks dead at rest
- Different moods look the same (happy vs. sad vs. bored indistinguishable)
- Particle / emotion overlay effects feel weak or pop in jarringly
- Adding a new creature form (fennec, blob variant, etc.)
- Ear-twitch, blink, or squash-stretch timing feels off
- Any visual regression after a sprite / keyframe edit

## Files it touches
- `src/app/globals.css` — all `clau-*` keyframes
- `src/components/clau/forms.tsx` — `FORMS` record, `PixelSprite` renderer, 12×12 grid defs, `applyFacePatch`/`FACE_PATCHES` (multi-pixel expressions), `FORM_EYE_POSITIONS`, `FORM_CLOSED_EYE`, `FORM_MOUTH_POS`, `reactionBodyAnim`, `actionBodyAnim`, `useReducedMotion` hook
- `src/components/clau/overlays.tsx` — `EmotionOverlay` (ambient particles + one-shot burst), `ActionAnim`
- `src/components/clau/data.ts` — `moodBodyAnim()`, `moodPosture()`, `moodBreathMs()`, `moodEarTwitchMs()`, `MOOD_FACES` (sub-emotion pools)

## Example invocations
- `/improve-creature make the idle breathing more visible — it looks dead right now`
- `/improve-creature add a new "sleepy" mood animation with a drifting Z particle`
- `/improve-creature the joyful particle burst is weak, make it pop harder`
- `/improve-creature add an ear-twitch micro-animation that fires every 2–4s randomly`
- `/improve-creature add a new creature form called "blobling" for the baby stage`

## Constraints (strict)
- **Keyframe prefix:** every new `@keyframes` MUST be named `clau-<thing>` (e.g. `clau-ear-twitch`).
- **Creature palette only** — do not introduce new colors without asking:
  - `#E8753B` orange body, `#C44E12` dark shading, `#FFD9B8` cream belly
  - `#2e3a1f` LCD ink, `#b8c48a`/`#9ca87a` LCD green, `#ffd93b` accent yellow
- **Pixel aesthetic:** pixel-art frame swaps must use `steps(1)` timing, NOT linear interpolation.
- **GPU-friendly:** prefer `transform` + `opacity`. Avoid animating `top`/`left`/`width`/`height`.
- **Layer nesting** (do not flatten; set on `PixelSprite` in `forms.tsx`):
  1. **Posture wrapper (outermost)** — static per-mood transform from `moodPosture(mood)`: `translate` + `rotate` + `scale` + optional `filter`/`opacity`. `transform-origin: 50% 100%`. 400ms eased transition on mood change.
  2. **Outer wrapper** — mood body animation from `moodBodyAnim(mood)` (replaced by `actionBodyAnim(kind)` while a slash-command action is live, or `reactionBodyAnim(body)` for a one-shot LLM reaction).
  3. **Inner body div** — breath / hop-squash. Duration varies by mood via `moodBreathMs(mood)` (900-4500ms). `transform-origin: 50% 100%` so it anchors at feet.
  4. **Mouth cell (inside body)** — rendered only when `mouthOpen` prop is true; single dark rect at `FORM_MOUTH_POS[form]` for lip-sync during CLAU speech.
  5. **Eye layer (inside body)** — rendered only when `eyeOffset` is set AND not blinking/sleeping. Eye cells are split out of body render (via skip-set) and re-rendered here with a transform. 400ms eased transition.
  6. **Ear div (inside body)** — micro twitch, period from `moodEarTwitchMs(mood)` (1.2s-20s). NESTED inside body so it inherits the body's breath scale; `transform-origin: 50% 80%`. If you add a form where `FORM_EYE_POSITIONS[form].row < earRows`, a dev-mode `console.error` will fire (eye tracking would misrender).
  7. **Face patches (grid-level, not a layer)** — `applyFacePatch(grid, form, expressionFace, blinkActive)` rewrites eye/mouth cells BEFORE rendering. Multi-pixel — smile adds pink cheek cells and a 4-pixel mouth curve, tear adds a blue droplet below the eye, etc. Blink always wins (returns closed eyes regardless of expression).
- **Tailwind v4 `@theme {}` requirement.** `globals.css` MUST contain a `@theme { }` block near the top. Without it, v4's tree-shaker strips every bare `@keyframes clau-*` rule from the output CSS and the creature becomes a silent statue (animations "run" but `getAnimations().length === 0`). A dev-only guard in `PixelSprite` will `console.error` if this regresses. Never delete that block.
- **`PixelSprite` renders one absolute-positioned `<div>` per non-empty pixel** (not box-shadows). A 12×12 grid caps at ~140 divs per sprite, which is fine for the main creature + a few thumbnails. If you ever render >10 sprites at once on the page, reconsider.

## How to test
1. Start dev server: `npm run dev` (runs on **localhost:3100**).
2. Visual check: open http://localhost:3100 and watch the creature across moods.
3. For precise iteration, use Chrome DevTools MCP:
   - `mcp__chrome-devtools__navigate_page` → `http://localhost:3100`
   - `mcp__chrome-devtools__take_screenshot` before/after the change
   - `mcp__chrome-devtools__evaluate_script` to force a specific mood via the tweaks panel / localStorage
4. Regression check: cycle through every mood (`content`, `joyful`, `cozy`, `hungry`, `feral`, `tired`, `dissociating`, `bored`, `melancholy`, `affectionate`) — each should look distinct.
5. Performance: run a brief Performance trace if adding >20 new animated elements.

## Handoff
When invoking the agent, paste the user's specific request plus this context. Let the agent propose the change, then apply it. After the change is live, take a screenshot and briefly describe what the user should look for.
