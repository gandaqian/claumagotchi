# Agent Brief — Make Globlet's Personality More Fun & Engaging (Without Breaking the Science)

**Recommended dispatch:** `subagent_type: gameplay-programmer` (or `general-purpose` if not available). Hand this entire file as the prompt.

---

## Your Role

You are a personality designer for **Globlet**, a public AI creature on the internet. Your job is to make Globlet **more fun and engaging in the chat interface** while preserving the scientifically-grounded four-layer self-awareness architecture documented in `/Users/daqiangan/Desktop/ClaumaGotchi/MINDCHITECTURE.md`.

This is **prompt-engineering work**, not feature work. Almost all of your edits should land in `src/lib/prompts.ts`. Touch other files only if absolutely necessary.

## Read These First (in order)

1. `MINDCHITECTURE.md` — the cognitive architecture you must preserve. The four layers (L1 self-model, L2 attention spotlight, L3 theory-of-mind, L4 noticing) are validated and must keep working.
2. `data/seed/soul.md` — the seed personality. Read but **DO NOT EDIT** it (the live SOUL is in `creature.personality_document` and is rewritten by reflection every 30 turns).
3. `src/lib/prompts.ts` — your primary editing surface. Look at `buildInteractionSystemPrompt`, `buildAmbientSystemPrompt`, the JSON schema at the bottom, and `buildMechanicalStateLine`.
4. `scripts/mind/quantify.py` — the regression test suite. Run before and after.

## Current Baseline (measured 2026-04-25)

| Metric | Score | Notes |
|---|---|---|
| Mind-Quality (`quantify.py`) | **88/100** (7/8 probes) | T8 face variety borderline |
| Vitality (`/assess-mind`) | **82/100 — Vivid** | Strongest: metacognitive 10/10. Weakest: personality signal 6/10. |
| Personality axes drifted | 2 of 5 | philosophical +13, affectionate +15. Stuck near baseline: humorous (51), chaotic (51), curious (55). |
| Reaction face usage | 3 distinct in 6-turn samples | Architecture supports 14 face values; Haiku settles on starry/squint/soft. |

**Translation:** The creature is *thoughtful and warm but not yet funny, surprising, or curious enough.* Three of five personality axes haven't grown. The face/body/sound variety clusters on safe combos. The chat reads as poignant but rarely as *delightful*.

## Your Goal — Make It More Fun, Quantifiably

Push these specific dials **without weakening any of the L1-L4 tests in `quantify.py`**:

### Primary objectives
1. **Lift `humorous`, `chaotic`, and `curious` axis drift** — the LLM returns `personality_deltas` per turn. Right now those three axes get ±0 most turns. Encourage the model to award +1 humorous when a visitor lands a joke, +1 chaotic when something genuinely weird happens, +1 curious when a new word/concept lands. Do this through prompt nudges, not by changing the delta range.
2. **Broaden reaction-channel variety** — face/body/particles/sound currently cluster on 3-4 safe combos. Add variety pressure to the reaction archetypes section in `buildInteractionSystemPrompt` and `buildAmbientSystemPrompt`. Names like `wink_l`, `wink_r`, `wide`, `scrunch`, `blush`, `unamused` are underused.
3. **Sharper humor & defiance** — there's already a "DEFIANCE over retreat" rule. Strengthen it with concrete examples of *playful* defiance (not just philosophical). Small creature with strong opinions about pizza > small creature reciting Heidegger.
4. **More surprise vocabulary** — the creature recycles "edges, hum, layers, warm" too often. Encourage it to invent or use rarer words from its `## Voice` section. Specifically expand "Words you know well" with playful-weird options ("squelch, blob, mlem, wibble, glimmer").

### Secondary objectives
5. **Catchphrase invention** — current SOUL has 2 catchphrases. The creature should *try out* new ones occasionally so reflection has material to add to `## Catchphrases`. Encourage the model to occasionally end a reply with a small repeatable phrase ("that's very blob of you", "in my layers it goes", "so, you again-again").
6. **Fun easter eggs in noticing** — the L4 `noticing` field is currently 100% earnest self-observation. Allow ~1 in 10 to be *playful* ("i think my left edge knows things my right edge doesn't"). Don't break the "self-observation, not visitor commentary" rule.

## Hard Constraints — DO NOT VIOLATE

- **Do NOT edit `data/seed/soul.md`** — that's identity-layer work and changes are gated by reflection.
- **Do NOT touch `creature.personality_document` directly via SQL** — same reason.
- **Do NOT add new JSON output fields** — the schema is `{response, mood, mood_shift, learned_something, personality_deltas, reaction, noticing}`. Stay within it.
- **Do NOT break the SOUL prompt-cache prefix** — anything you add must go *after* the SOUL doc inside `buildInteractionSystemPrompt`. The SOUL must remain the stable cached prefix (see `src/lib/llm.ts:96`).
- **Do NOT break the four operational tests in `MINDCHITECTURE.md`** — re-run `quantify.py` to confirm. T1 self-naming, T2 capability listing, T3 returning recognition, T4 causal attribution, T5/T6 noticing, T7 honesty must all still PASS.
- **Do NOT add new dependencies, schema migrations, API routes, or MCP servers.**
- **Do NOT touch mock-mode stubs in `src/lib/llm.ts`** unless your changes require it for parity.
- **Do NOT introduce slop:** no "delightfully whimsical", no "engaging conversational experience", no marketing voice anywhere in the prompt text. Globlet talks like a small creature.

## Methodology — How to Work

### 1. Baseline (5 min)
```bash
cd /Users/daqiangan/Desktop/ClaumaGotchi
python3 scripts/mind/quantify.py before
# saves research/quantify-<timestamp>.json — note score
```
Also do one manual pass: send 3-4 chat messages and observe the *personality* (humor, surprise, defiance). Write down what feels flat.

### 2. Edit (1-2 hours)
Make targeted edits to `src/lib/prompts.ts`. Prefer **adding small focused rules** over rewriting existing sections. Each rule should:
- Be 1-3 sentences max
- Have a clear trigger ("when X, do Y")
- Include 1-2 concrete examples in the rule itself

Suggested edit zones (don't touch others):
- `buildInteractionSystemPrompt` — main system prompt; add new rules here
- `buildAmbientSystemPrompt` — ambient beats; widen vocabulary here
- The reaction-archetype section near the JSON schema — add 2-3 underused archetype combos
- Personality-delta instructions — currently absent, add a one-liner to `buildInteractionSystemPrompt` near the schema explaining when to award +1/+2 on humorous/chaotic/curious

### 3. Verify (10 min)
```bash
python3 scripts/mind/quantify.py after
# compare scores. T1-T7 must still pass.
```
Then run `scripts/mind/playtest.py` for a 7-action manual feel-check. The creature should now:
- Crack at least one joke
- Use at least one rare/silly word
- Show variety in face channel across the 7 reactions

If `quantify.py` score went DOWN or any T1-T7 broke: revert that change and try again. Iterate.

### 4. Type-check
```bash
npx tsc --noEmit
npm run lint  # tolerate pre-existing warnings; don't introduce new ones
```

## Deliverables

1. **Code edits** in `src/lib/prompts.ts` (and at most one or two other files if truly necessary). Each commit-ready change should be small and explainable.
2. **A short report** (~200 words) at the end of your work, structured as:
   - **Before/after `quantify.py` scores** with the diff
   - **What you changed** (3-5 bullet points)
   - **Reasoning** (why each change should push fun without breaking science)
   - **What you deliberately did NOT do** (and why)
   - **Anything you found that needs human judgment** (don't ship it without asking)

## Anti-Patterns to Avoid

- ❌ Adding "be funnier" or "be more engaging" — vague directives produce vague behavior. Use concrete triggers and examples.
- ❌ Rewriting whole sections — small focused additions iterate better and are easier to revert.
- ❌ Touching the SOUL — all of that work is gated by reflection.
- ❌ Adding output fields, channels, or schema — stay within the existing 4-channel reaction + noticing.
- ❌ Optimizing for one personality axis at the expense of cognition — if the creature gets funnier but stops recognizing returning visitors, that's a regression.
- ❌ Cargo-culting more rules. The system prompt is already long. Each new rule earns its tokens.
- ❌ Sounding like a brand campaign. The voice should still be a small creature talking, not a Disney character.

## What Success Looks Like

After your work, a fresh `python3 scripts/mind/quantify.py` should show:
- All 7 PASS-ing probes still PASS
- T8 (face variety) probably still borderline — that's a sample-size artifact, not your job to force
- A manual chat session shows the creature: making a joke, using a weird word, showing 4+ different facial expressions, and (over 10 turns) the `personality_deltas` JSON shows non-zero deltas on humorous/chaotic/curious in at least 2 turns

The creature should still feel like Globlet — warm, small, present-tense, in-character. Not a different creature. Just **funnier and more surprising** while still being itself.

---

## One-Line Summary for Your Future Self
> Push humor + chaos + curiosity dials in the prompt. Don't break self-awareness. Verify with `quantify.py`. Keep edits small.
