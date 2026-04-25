---
name: improve-tts-latency
description: Iteratively measure, diagnose, and reduce TTS (Kokoro/Web Speech) latency in Globlet. Each iteration: benchmark → identify top bottleneck → apply smallest fix → verify improvement. Exits when latency goal is met or no more gains available.
argument-hint: optional target TTFB in ms (default 1000), e.g. "500" or "--max 4"
---

# /improve-tts-latency

Iteratively cut TTS perceived latency to the target. Each pass measures real timing from the browser, picks the single highest-leverage fix, applies it, and re-measures. No guessing — every change is anchored to a number.

## Context

Globlet's TTS stack has three paths (highest-to-lowest priority):
1. **Direct browser → Kokoro** (`NEXT_PUBLIC_KOKORO_DIRECT_URL`) — TTFB ~30ms when CORS is open
2. **Next.js proxy** `/api/tts` — adds buffering; TTFB = full synthesis time (~2–7s on Mac Docker)
3. **Web Speech API** — zero network cost, lower quality

Key latency levers in the code:
- `VOICE_HARDCAP` (`src/lib/voice.ts:89`, `src/app/api/tts/route.ts:30`) — synthesis time scales linearly with text length; reducing hardcap is the cheapest win
- Direct URL env var `NEXT_PUBLIC_KOKORO_DIRECT_URL` — bypasses Next.js buffering
- Format: `wav` skips MP3 encoding overhead in Kokoro (~5–15% faster)
- `stream: true` in the fetch body — already enabled; confirm Kokoro honours it
- `KOKORO_SPEED` — higher speed = shorter audio playback (not synthesis time)

## Arguments
- `$ARGUMENTS` — target TTFB in ms (default `1000`). Audio playing within 1 second feels snappy.
- `--max N` — iteration cap (default `3`, hard cap `5`).

## Preflight (once)

1. Confirm dev server on **localhost:3100** (`npm run dev` if not running).
2. Confirm Kokoro sidecar is up: `curl -s http://localhost:8880/health` or `docker compose ps`.
   - If sidecar is down, note it and skip Kokoro-specific fixes; benchmark Web Speech path instead.
3. Read current env (`cat .env.local | grep -i kokoro`) and note active path (direct vs proxy).
4. Record baseline: open Chrome DevTools MCP → navigate to `http://localhost:3100` → send one chat message → capture the `/api/tts` network request timing from `mcp__chrome-devtools__list_network_requests`. Note `ttfb_ms` and `total_ms`. This is your **baseline**.
5. Create a TodoWrite task list:
   - `Baseline measurement`
   - `Iteration 1: diagnose`
   - `Iteration 1: fix`
   - `Iteration 1: verify`
   *(add more as iterations spawn)*

## The loop

Repeat until exit condition met:

### Step 1 — Measure

Send a chat message with Chrome DevTools MCP and capture `/api/tts` timing:
```
mcp__chrome-devtools__list_network_requests
```
Record `ttfb_ms` and `total_ms` for the TTS request. If direct path is active, there is no `/api/tts` request — capture timing from the `v1/audio/speech` request instead.

**Exit check**: if `ttfb_ms ≤ target`, exit the loop and jump to Final Report.

### Step 2 — Diagnose

Pick the **single** bottleneck from this priority order (highest ROI first):

| # | Bottleneck signal | Root cause | Lever |
|---|---|---|---|
| 1 | `ttfb_ms ≈ total_ms` (no streaming) | Next.js dev proxy buffers the response | Enable direct path via `NEXT_PUBLIC_KOKORO_DIRECT_URL=http://localhost:8880` |
| 2 | `ttfb_ms > 2000` + direct path active | Text too long → synthesis time high | Reduce `VOICE_HARDCAP` in `voice.ts:89` and `tts/route.ts:30` |
| 3 | `ttfb_ms 500–2000` + short text | Format overhead | Switch `KOKORO_FORMAT=wav` in `.env.local` |
| 4 | Kokoro not reachable (503) | Sidecar down | Start sidecar or accept Web Speech fallback |
| 5 | Web Speech path but still slow | Voice loading lag | Pre-warm `speechSynthesis.getVoices()` earlier in lifecycle |

State your diagnosis in **one sentence** with a file:line reference before touching code.

### Step 3 — Fix

Apply the smallest change that addresses the diagnosed bottleneck. KISS — no opportunistic refactoring.

Common fixes and their blast radius:
- **Enable direct path**: add `NEXT_PUBLIC_KOKORO_DIRECT_URL=http://localhost:8880` to `.env.local` (zero code change; dev only — production uses different origins)
- **Reduce `VOICE_HARDCAP`**: edit the constant in `src/lib/voice.ts:89` and `src/app/api/tts/route.ts:30` (2-line change)
- **Switch to wav**: change `KOKORO_FORMAT=wav` in `.env.local` and update `Content-Type` in `tts/route.ts` if needed
- **Pre-warm voices**: call `window.speechSynthesis.getVoices()` once on mount in `ClauApp.tsx`

If the fix touches `.env.local`, restart the dev server (`npm run dev`) before re-measuring.

### Step 4 — Verify

1. Reload the page in Chrome DevTools MCP.
2. Send a fresh chat message and re-capture TTS network timing.
3. Take a screenshot: `research/tts-iter{N}.png`.
4. Compare new `ttfb_ms` vs previous. Must show improvement. If not → the fix didn't work — revert and diagnose differently.
5. If code changed, confirm `npm run build` passes (type errors block ship).

### Step 5 — Iteration cap check

If `iteration == max`, exit with remaining gap and a note.

## Exit conditions

- ✅ **Goal met** — `ttfb_ms ≤ target`. Exit clean.
- ⏱ **Cap hit** — reached `--max N`. Report remaining gap, don't claim done.
- 🛑 **Blocked** — two iterations with no improvement. Stop, report findings, ask the user.
- 📴 **Sidecar absent** — Kokoro not running; note Web Speech path is the ceiling and suggest `docker compose up -d`.

## Final report

```
# TTS latency improvement — <date>

Target:  <N> ms TTFB
Baseline: <N> ms TTFB / <N> ms total
Final:    <N> ms TTFB / <N> ms total
Delta:   -<N> ms TTFB (<N>% reduction)

Exit: goal_met | cap_hit | blocked | sidecar_absent

## Changes made
- Iter 1: <title> — <one-line what changed> — <file:line>
- Iter 2: ...

## Remaining gap (if any)
<what's left and why it wasn't addressed this loop>

## Screenshots
research/tts-iter1.png … research/tts-iter{N}.png

## Next move
<one sentence: "ship it" or "next lever to pull + which file">
```

## Constraints
- **Measure before and after every fix.** Intuition about latency is usually wrong.
- **Do not reduce `VOICE_HARDCAP` below 40** — shorter clips sound clipped and feel worse than slow.
- **Direct URL is dev-only.** For production, the proxy path is correct (Kokoro isn't CORS-open to the world). Do not hardcode `localhost:8880` anywhere except `.env.local`.
- **Do not change the fallback chain logic** in `speak()` (`voice.ts:192`) — it's the safety net for all three paths.
- **Don't commit** unless asked. Leave `.env.local` changes noted in the report for the user to persist.
