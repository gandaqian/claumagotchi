---
name: polish-ui
description: Invoke the ui-programmer agent to improve layout, add UI components, wire sound to UI, or fix responsive / accessibility issues. Use when adding a new button, fixing mobile layout, or polishing the chat panel.
---

# /polish-ui

Invoke the **`ui-programmer`** agent (defined in `.claude/agents/ui-programmer.md`) to polish ClaumaGotchi's frontend layout and interaction surface.

## When to use
- Need a new button, toggle, or quick command
- Mobile layout is broken or cramped
- Chat panel needs new features (timestamps, usernames, message types)
- Tweaks panel needs more controls
- Accessibility fixes — focus states, ARIA labels, `prefers-reduced-motion`
- Sound toggle / mute UI
- Typography or spacing feels off

## Files it touches
- `src/components/clau/ClauApp.tsx` — main layout, LCD screen, chat feed, quick commands, tweaks panel, `useClau` hook
- `src/app/globals.css` — all `clau-*` keyframes, Tailwind layer tweaks
- `src/components/clau/overlays.tsx` — emotion particles, action animations (for wiring into UI events)

## Design system (source of truth — match existing code)

### Colors
```
Background:      #1c1a18
LCD screen:      linear-gradient(#b8c48a, #9ca87a)   — Game Boy green
LCD ink:         #2e3a1f
Orange accent:   #E8753B
Dark orange:     #C44E12
Cream:           #FFD9B8
Accent yellow:   #ffd93b
Paper:           rgba(255,243,230,1)
```

### Fonts
```
Body:    'Space Grotesk'
Pixel:   'VT323', monospace       — creature speech, LCD labels
Code:    'JetBrains Mono', monospace
```

### Spacing / patterns
- LCD bezel uses rounded corners + inner shadow to sell the handheld look
- Chat bubbles: cream background, LCD-ink text, VT323 font
- Buttons: orange fill, cream text on hover — charming + wobbly, not slick
- Keyframes: ALL named `clau-*`
- Animated elements: prefer `transform` + `opacity`, `animationFillMode: "backwards"` for delayed reveals

## Sound integration
Sound lives in `src/lib/sound.ts`. Wire via `playSound(kind)` on user-triggered events.
- `feed`, `play`, `pet`, `clean`, `train`, `walk`, `sleep`, `wake`, `chat`, `evolution`
- Mute toggle: `setMuted(true/false)` — persists to `localStorage["clau:muted"]`
- On mount, call `loadMutedPref()` and sync into local state
- **Never add audio files** — add a new case to `playSound` instead

## Example invocations
- `/polish-ui add a mute button in the top-right of the LCD bezel`
- `/polish-ui the chat panel overflows on mobile — make it collapse below the LCD under 768px`
- `/polish-ui add a quick-command button for "pet" next to "feed"`
- `/polish-ui add focus-visible rings to all buttons — currently no keyboard-visible state`
- `/polish-ui the tweaks panel is too wide on desktop, cap it at 320px`

## Constraints (strict)
- **Keyframe prefix:** every new `@keyframes` MUST be named `clau-*`.
- **No new colors** outside the palette above without asking.
- **Respect `prefers-reduced-motion`** when adding new keyframes. A `useReducedMotion()` hook is exported from `src/components/clau/forms.tsx` — use it to gate screen shake / flash / large-amplitude effects. Subtle idle motion (breath, eye tracking, ear twitch) should keep running regardless; reduced-motion is about vestibular safety, not killing the creature's aliveness.
- **All interactive elements need a visible focus state.** Mute toggle and all buttons must be keyboard-operable.
- **Ask the user before** changing the LCD bezel shape or the overall page layout.
- **Don't delete existing keyframes** — they may be referenced by the mood system.

## How to test
1. Start dev server: `npm run dev` (**localhost:3100**). Port is set in `package.json`.
2. Open http://localhost:3100 and walk through every button / input.
3. Mobile check: Chrome DevTools device toolbar → iPhone SE + iPad widths.
4. Keyboard check: Tab through every interactive element; confirm visible focus rings and that the Tab order is sensible.
5. For screenshot-driven iteration, use Chrome DevTools MCP:
   - `mcp__chrome-devtools__navigate_page` → `http://localhost:3100`
   - `mcp__chrome-devtools__resize_page` to test breakpoints
   - `mcp__chrome-devtools__take_screenshot` for before/after
6. Sound: click actions with sound on, then mute, then refresh — mute state should persist.

## Handoff
Pass the user's request plus the relevant current code section to the agent. After applying the change, screenshot the affected area at desktop + mobile widths.
