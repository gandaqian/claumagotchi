---
name: playtest-fix-loop
description: Iterative playtest → debug → fix → verify loop. Runs /playtest, fixes every 🔴 High-impact finding, verifies the fix in-browser, then re-runs /playtest. Exits when the High bucket is empty or the iteration cap is hit.
argument-hint: optional focus area (e.g. "chat feel") or "--max N" to cap iterations
---

# /playtest-fix-loop

Close the feedback loop: play → find → fix → verify → play again. Keep going until a playtest session returns **zero 🔴 High-impact findings**, or the iteration cap trips.

This is the shipping prep loop. Use it when you want the creature genuinely demo-ready, not just "one pass good."

## When to use
- Before a demo / submission — iterate until Highs are gone
- After a big feature lands — shake out regressions across the board
- When a single `/playtest` pass found issues and you want them actually resolved, not just listed

## When NOT to use
- You just want a punch list → use `/playtest` directly
- You're mid-refactor and expect breakage → fix first, loop later
- You only have 10 minutes → one `/playtest` + targeted fix is faster

## Arguments
- `$ARGUMENTS` — forwarded as the focus area to `/playtest` each iteration (e.g. `chat feel`, `evolution`). Keep the focus stable across iterations so progress is comparable.
- `--max N` — cap iterations (default **3**). Hard stop at 5 regardless. Each iteration is expensive; don't loop forever.

## How it runs

### Preflight (once)
1. Confirm dev server on **localhost:3100**. If not, start `npm run dev` and wait for ready.
2. Ensure Chrome DevTools MCP is reachable (see CLAUDE.md gotcha on profile lock if it freezes).
3. Record the starting creature state (`/api/state`) so drift during the loop is visible.
4. Create a TodoWrite list:
   - `Iteration 1: playtest`
   - `Iteration 1: fix Highs`
   - `Iteration 1: verify`
   - (add more as iterations spawn)

### The loop
Repeat until exit condition met:

**1. Playtest** — invoke `/playtest $ARGUMENTS`. Save the output verbatim; you'll need to compare against the next iteration.

**2. Exit check** — if the 🔴 High bucket is empty, **exit the loop** and jump to "Final report." Do not fix Mediums/Lows in this loop — that's scope creep.

**3. Debug each High** — for every High finding, before touching code:
   - Reproduce it yourself (navigate, click, chat — whatever the finding describes).
   - State the **likely root cause in one sentence** with a file:line reference. If you can't, use the `superpowers:systematic-debugging` skill before guessing.
   - Note which files you expect to change. If the blast radius is large (>3 files, or touches `db.ts` / API routes / SOUL schema), pause and ask the user before editing.

**4. Fix** — edit the code. One High at a time; don't batch fixes across unrelated findings. KISS: smallest change that resolves the observation. No opportunistic refactoring.

**5. Verify — this is the critical step.** For each fix:
   - Reload the page in Chrome DevTools MCP.
   - Re-perform the exact interaction from the finding.
   - Take a screenshot (name it `research/loop-iter{N}-fix{M}.png`).
   - Confirm the observed behavior now matches the expected behavior. If it doesn't, the fix failed — **do not claim it's done**. Either iterate on the fix or move it to the next loop iteration with a note.
   - If the fix touches typed code, run `npm run build` or the existing type-check command and confirm it passes. No green = not fixed.

**6. Regression sweep (lightweight)** — after all Highs for this iteration are fixed:
   - Quick chat × 1, one action button, one resize — did anything else obviously break?
   - If yes, add it as a new High for the next iteration's findings to catch.

**7. Next iteration** — re-run `/playtest` (step 1). Cap check: if `iteration == max`, exit with whatever Highs remain and flag them.

## Exit conditions
- ✅ **Clean** — a `/playtest` pass returned an empty 🔴 bucket. Ship it.
- ⏱ **Cap hit** — reached `--max N`. Report remaining Highs, don't claim done.
- 🛑 **Blocked** — same High recurs across 2 iterations without a clear root cause. Stop the loop and invoke `superpowers:systematic-debugging` or ask the user.

## Final report

```
# Playtest-fix loop — <focus or "full"> — <date>

Iterations: N / max
Exit: clean | cap | blocked

## Fixed this loop
- Iter 1: <title> — <one-line what changed> — <file:line>
- Iter 2: <title> — ...

## Still open (if cap/blocked)
🔴 <title> — <why not fixed this loop> — <suggested next step>

## Diff summary
<1-3 bullets on the shape of changes made>

## Sanity-check notes
- Type check: pass | fail
- Dev server still up: yes | no
- New screenshots: research/loop-iter*.png
```

## Constraints
- **Verify before claiming fixed.** A passing type check is not verification — you must observe the corrected behavior in the browser. See `superpowers:verification-before-completion`.
- **Do not modify `/playtest`'s output to make Highs disappear.** If a finding is wrong, say so in the fix note; don't silently drop it.
- **Scope guard.** This loop only resolves 🔴 Highs. Mediums and Lows stay on the list for the user to triage separately.
- **Don't commit.** The user commits, not the loop. Leave changes staged at most.
- **Cache the SOUL.** If a fix would rewrite `data/seed/soul.md` or `creature.personality_document`, stop and ask — that's identity-layer work, not a playtest fix.

## Handoff
End with the **Next single move**: either "ship it" (clean exit) or the top remaining High + a pointer to which skill/agent should take it next (`/improve-creature`, `/polish-ui`, `/tune-game`, or a direct edit).
