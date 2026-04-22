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
- `src/components/clau/forms.tsx` — `FORMS` record, `PixelSprite` renderer, 12×12 grid defs
- `src/components/clau/overlays.tsx` — `EmotionOverlay`, `ActionAnim`
- `src/components/clau/data.ts` — `moodBodyAnim()` mapping moods to body animations

## Example invocations
- `/improve-creature make the idle breathing more visible — it looks dead right now`
- `/improve-creature add a new "sleepy" mood animation with a drifting Z particle`
- `/improve-creature the joyful particle burst is weak, make it pop harder`
- `/improve-creature add an ear-twitch micro-animation that fires every 4–7s randomly`
- `/improve-creature add a new creature form called "blobling" for the baby stage`

## Constraints (strict)
- **Keyframe prefix:** every new `@keyframes` MUST be named `clau-<thing>` (e.g. `clau-ear-twitch`).
- **Creature palette only** — do not introduce new colors without asking:
  - `#E8753B` orange body, `#C44E12` dark shading, `#FFD9B8` cream belly
  - `#2e3a1f` LCD ink, `#b8c48a`/`#9ca87a` LCD green, `#ffd93b` accent yellow
- **Pixel aesthetic:** pixel-art frame swaps must use `steps(1)` timing, NOT linear interpolation.
- **GPU-friendly:** prefer `transform` + `opacity`. Avoid animating `top`/`left`/`width`/`height`.
- **Layer nesting** (do not flatten):
  1. Outer wrapper — mood body animation
  2. Inner body div — breath / squash
  3. Ear div — micro twitch
  4. Face layer — blink (PixelSprite internal timer)
- `PixelSprite` caps at ~200 box-shadows; if exceeded, consider `<canvas>`.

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
