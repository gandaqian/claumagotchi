---
name: playtest
description: Play Globlet as a real visitor (chat, feed, play, poke) and return prioritized improvement feedback rated by impact. Use for UX / creature-feel audits, demo prep, or before shipping a change.
argument-hint: optional focus area (e.g. "chat feel", "first-visit flow", "evolution")
---

# /playtest

Act as a first-time visitor to Globlet. Interact with the live creature through the real UI and API, observe what feels off, then return a prioritized punch list of improvements — **rated by impact (High / Medium / Low)**.

This is NOT a code review. It is an **experiential review** from the user's side of the screen.

## When to use
- Before a demo / submission — catch the rough edges real visitors will hit
- After a feature lands — sanity-check that it feels good, not just that it works
- When "something feels off but I can't name it" — externalize it as a ranked list
- Focused audit: `/playtest chat feel`, `/playtest first-visit flow`, `/playtest evolution`

## How it runs

### Phase 1 — Setup
1. Confirm dev server is running on **localhost:3100** (`npm run dev` if not).
2. Open the page with Chrome DevTools MCP:
   - `mcp__chrome-devtools__navigate_page` → `http://localhost:3100`
   - `mcp__chrome-devtools__take_screenshot` — baseline shot
3. Note the creature's starting state (stage, mood, stats) from `/api/state` or the LCD HUD.

### Phase 2 — Play as a visitor
Run **at least one full session** of each pattern below. Don't just click once — actually *play*.

**Required interactions:**
- **First impression (5s rule)** — what does a brand-new visitor see in the first five seconds? Screenshot it.
- **Chat × 3** — send three different messages (friendly, weird, provocative) via the input. Wait for the SSE reply. Note tone, latency, whether the reaction (face/body/particles/sound) lands.
- **Feed, Play, Poke** — one of each action button. Note animation, sound, stat change, creature reaction.
- **Ignore test** — leave the tab alone for ~30s. Does the creature do anything interesting on its own (ambient beats, idle animation, mood drift)?
- **Mobile-ish** — resize viewport to ~375×812 (`mcp__chrome-devtools__resize_page`) and repeat one chat + one action. Note layout breaks.

**Focus-argument override:** if `$ARGUMENTS` names a specific area (e.g. "evolution"), bias the session toward that — but still do a quick pass of the others so regressions elsewhere surface.

### Phase 3 — Observe (not interpret yet)
Collect raw notes as you go:
- What made you smile? What made you cringe?
- What was slow, silent, or invisible?
- What was confusing on first contact (no prior knowledge assumed)?
- What felt like a bot vs. a creature? (The creature must NEVER feel like a chatbot — see CLAUDE.md.)
- Were the four reaction channels (face, body, particles, sound) actually firing, or muted?
- Did the activity feed show other visitors' interactions via SSE?

### Phase 4 — Rate by impact
Group findings into three buckets. Be ruthless — if everything is "High," nothing is.

**🔴 High impact** — breaks the core illusion of aliveness, blocks a demo moment, or will be the first thing a judge / visitor notices. Fix before shipping.

**🟡 Medium impact** — noticeably degrades feel but doesn't break the experience. Fix if time permits.

**🟢 Low impact** — polish / nits. Worth a list but don't block on them.

For each finding include:
- **What** — one-sentence observation
- **Why it matters** — tie to the product goal ("feels like a creature, not a chatbot")
- **Suggested fix** — concrete, specific (file / component / behavior), not "improve X"
- **Effort guess** — S / M / L

### Phase 5 — Report

Output format (keep it tight, scannable):

```
# Playtest — <focus or "full session"> — <date>

## 🔴 High impact
1. **<short title>** — <what> · why: <why> · fix: <suggestion> · effort: S
2. ...

## 🟡 Medium impact
1. ...

## 🟢 Low impact
1. ...

## What's working (keep)
- <2-4 things that already feel good — so we don't regress them>

## Next single move
<The ONE thing I'd fix first if I only had 30 minutes.>
```

## Constraints
- **Do not write code.** This skill produces a punch list, not a PR. User will invoke `/improve-creature`, `/polish-ui`, `/tune-game`, or an agent to execute.
- **Play for real.** Do not infer feedback from reading source — you must actually interact with the running app. If the dev server isn't up, stop and say so.
- **Stay in user voice.** Findings should read like a visitor's reaction ("I waited 2s and nothing happened, I thought it was broken"), not an engineer's ("the SSE stream latency was 1800ms").
- **Cap the list.** Max 5 items per impact bucket. If you have more, merge or drop — forcing prioritization is the point.
- **Don't invent severity.** If nothing is broken, the High bucket is empty. Say so.

## Handoff
When finished, surface the **Next single move** at the top of your message so the user can decide whether to dispatch `/improve-creature`, `/polish-ui`, `/tune-game`, or fix it themselves. Screenshots from Phase 1 + any "before" shots from surprising moments should be referenced by path.
