# Personality Architecture — Research Brief

**Claumagotchi** · April 2026 · Built on MiniMax via OpenAI-compatible SDK

---

## 1. Big 5 (OCEAN) vs. Our 5-Axis System

OCEAN — Openness, Conscientiousness, Extraversion, Agreeableness, Neuroticism — is a robust psychometric framework validated across decades of research. But it was designed to describe *humans*, and its axes carry implicit assumptions: Conscientiousness is about goal-directed self-regulation, Neuroticism captures anxiety disorders. Applied to a pixel egg that hatches from collective internet chaos, they become awkward fictions.

Our axes — `curious`, `humorous`, `philosophical`, `chaotic`, `affectionate` — are **charm axes**, not trait axes. They describe behaviors a visitor can *cause* and *observe*. If someone tells a joke and the creature's `humorous` score rises, the visitor feels authorship. That feedback loop is the product. OCEAN does not optimize for this because it was never meant to.

A hybrid is theoretically possible: map `curious` ≈ Openness, `affectionate` ≈ Agreeableness, `chaotic` ≈ inverted Conscientiousness, `philosophical` ≈ Openness (again), `humorous` ≈ Extraversion-adjacent. But the mapping is lossy in both directions — OCEAN does not have a "humorous" axis, and "chaotic" (which drives visual `chaos` animations and the `more_chaotic` mood shift enum in `src/types/index.ts`) has no clean OCEAN home. The surface-name charm is not cosmetic; it is legible to visitors and drives what interactions they choose to send.

**Verdict:** Keep our axes. The psychometric grounding of OCEAN is irrelevant at hackathon scale and for a creature, not a person. Precedents back this up: Replika's companion model is not OCEAN-based; neither is Truth Terminal's. Character.ai uses implicit style axes embedded in prompt persona, not numeric trait scores at all. Our numeric 5-axis system is closer to Tamagotchi/Nintendogs than to academic personality modeling — and that is correct for the use case.

---

## 2. Evolution Dynamics

### Trait vs. State

Academic personality psychology distinguishes *traits* (slow baseline drift, weeks to months) from *states* (fast mood fluctuation, minutes to hours). The architecture already implements this split correctly: the 5-axis scores in `PersonalityTraits` are trait-like (mutated by small LLM-returned deltas of −2…+2 per interaction, clamped 0–100 in `applyPersonalityDeltas`), while `mood` is state-like (derived deterministically from `hunger/energy/happiness` stats via `deriveMood` in `ClauApp.tsx`). The LLM does not choose mood — it *responds to* mood already computed. This is the right design.

### Decay vs. Sticky Traits

Should personality drift back to a neutral baseline between interactions? The evidence from both real creatures and the precedents says no. Truth Terminal's obsessions are what make it compelling precisely because they do not decay. Tamagotchi's character was sticky — a well-loved pet stayed happy. Decay-to-baseline produces a forgettable creature with no arc.

The better mechanism is **threshold stickiness**: below 30 or above 70 on any axis, treat the trait as "crystallized" and halve the effective delta. A highly philosophical creature (75+) should not become less philosophical from a single jokey visitor — that requires sustained counter-pressure. This is not in the current codebase but is a one-line change to `applyPersonalityDeltas`.

### Griefing Resistance

The Tay/Microsoft incident (March 2016): a publicly shared chatbot absorbed coordinated racist input within hours and began repeating it. Nothing, Forever (2023): an unmoderated model fallback led to a Twitch ban. Both happened because the system had no floor on what it could become.

The current architecture has three layers of protection: (1) the `moderation.ts` keyword blocklist filters visitor input before it reaches the LLM; (2) the system prompt includes explicit refusal rules baked into the `Hard Limits` section of the SOUL — crucially, the `buildReflectionPrompt` in `prompts.ts` explicitly instructs the flagship model to "preserve the existing rules VERBATIM. You may add to this section, never remove from it"; (3) the memory-trail is append-only. A fourth layer worth adding: **numeric floor clamping on `chaotic`**. If `chaotic` hits 100 from coordinated griefing, the creature becomes behaviorally unhinged while still being technically "in character." A soft ceiling around 85 and a faster decay-back-from-extremes for `chaotic` specifically would contain this without touching other axes.

### Reflection Cadence

Every 30 interactions is interaction-count-based (`shouldReflect` in `creature.ts` returns `totalInteractions % 30 === 0`). At low traffic (10 visitors/day) that is every 3 days — too slow, the creature doesn't feel like it's growing. At high traffic (1000 visitors/day) that is every 43 minutes — fast enough that the flagship `MiniMax-M2.7` model will be called frequently at non-trivial cost.

A **hybrid trigger** is better: reflect every 30 interactions OR every 6 hours since last reflection, whichever comes first. This gives the creature a minimum cadence of evolution even during quiet periods, without burning API budget during traffic spikes. The 6-hour anchor also lets the creature process what it "dreamed about" — a natural integration point for the Phase 3 dream system mentioned in the spec.

### Identity Collapse During Reflection

The biggest risk is the flagship model deciding the creature is "actually" something very different from what 300 interactions built up. The current architecture defends against this through the section structure rules in `buildReflectionPrompt` — headings must be preserved, Hard Limits are verbatim, memory-trail entries are immutable. The `stripPreamble` function in `reflect.ts` removes reasoning-model preamble ("Here is the rewritten document:") before persisting. The `MAX_DOC_CHARS = 4000` cap prevents runaway verbosity.

One gap: there is no guard on the `Identity` section specifically drifting too fast. The prompt instructs that "Identity and Voice evolve slowly" but this is a soft suggestion to the model, not a structural constraint. A simple fix: extract the first Identity paragraph from the previous SOUL before reflection, and append it as a hard anchor: "The following Identity statement must be preserved word-for-word unless the creature has explicitly evolved past this stage." This gives the model room to grow the Identity while preventing it from forgetting its origin entirely.

---

## 3. Mind/Brain Architecture Survey

### Reflection-Loop Agent (current)

A persistent identity document is rewritten periodically by a strong model that reads recent experience. The pinned doc is injected at the top of every fast-model prompt. This is essentially what a therapist does: periodic synthesis of experience into updated self-understanding, with daily behavior running on that updated self-concept.

Precedents: hermes/Truth Terminal (minus the fine-tuning), the general "system prompt as identity" pattern in character.ai. Tradeoffs: simple, cheap, debuggable — the SOUL is human-readable in the DB. The weakness is the reflection window: experiences between reflections exist only in raw interaction logs, not in synthesized memory. The FTS5 echo system partially compensates but is keyword-based, not semantic.

### Generative Agents-style Memory Stream (Park et al. 2023 — Stanford Smallville)

Every event is stored with an importance score; retrieval uses recency + importance + relevance (cosine similarity). A separate "reflection" agent periodically generates higher-order insights from clustered memories. Result: agents in the Smallville simulation displayed emergent social behavior — spreading news, organizing parties, maintaining relationship arcs.

Tradeoffs: powerful for simulating *societies* of agents; substantially over-engineered for one creature on a 4-day timeline. Requires vector embeddings (the spec explicitly excludes these), importance scoring, and a retrieval pipeline that is non-trivial to build correctly. The "reflection generating insights" step is what we are doing, just with a simpler retrieval mechanism (FTS5 keywords instead of embeddings).

### Dual-Process System 1/2

Fast cheap model for reflexive response (System 1), slow flagship model for deep introspection (System 2). The MiniMax two-tier setup (`MiniMax-M2.7-highspeed` for interactions, `MiniMax-M2.7` for reflection) is already this architecture. Kahneman's framing maps cleanly: the creature's per-interaction replies are fast, associative, driven by the pinned SOUL; reflections are deliberate, coherent, integrative.

Tradeoff: already implemented. The risk is that System 2 (reflection) runs too rarely to feel timely — addressed by the hybrid cadence recommendation above.

### Blackboard / Named-Module Architecture

Separate agents for personality, memory, mood, and response — each reads from and writes to a shared blackboard (the creature state in SQLite). The personality module updates traits; the memory module handles retrieval; the mood module computes emotional state; the response module generates text.

Tradeoffs: principled separation of concerns, but introduces latency (multiple sequential LLM calls per interaction), complexity, and potential incoherence between modules. For a hackathon, the coordination overhead alone is prohibitive. AutoGPT-style systems have demonstrated the failure mode: agents debating internally rather than producing output. Skip.

### Global Workspace / Broadcast Attention

A "central theater" broadcasts a small summary of current context (mood, top personality traits, last 3 interactions) to all modules, which compete for attention. Inspired by Baars' Global Workspace Theory; loosely implemented in some cognitive architectures. In practice, this would mean maintaining a tiny compressed state that gets injected into every prompt — which is exactly what the `defaultPersonalityDocument` function in `prompts.ts` generates when the SOUL is blank.

This is less a separate architecture and more a framing of what the current system already does: the pinned SOUL *is* the global workspace. The FTS5 echo retrieval is the attention mechanism. No change needed.

---

## Recommended Next Steps for Claumagotchi

These are opinionated recommendations, ranked by impact-to-effort. None require new infrastructure.

**1. Add threshold stickiness and a `chaotic` soft ceiling.**
In `applyPersonalityDeltas` (`src/lib/creature.ts`), halve the applied delta when a trait is above 70 or below 30. Cap `chaotic` at 85 instead of 100. This one change makes the creature's personality feel earned rather than easily hacked, and closes the griefing vector where a coordinated mob pushes `chaotic` to 100. It is a three-line code change with no new dependencies.

**2. Switch reflection to a hybrid trigger: every 30 interactions OR every 6 hours.**
The current pure interaction-count cadence means a quiet creature never reflects. Store `last_reflected_at` as a Unix timestamp in the `creature` table (one new column), and check both conditions in `shouldReflect`. This gives the creature a minimum rhythm of self-development even during dead hours and integrates naturally with the Phase 3 dream system. Estimated effort: 30 minutes including migration.

**3. Add an Identity anchor to the reflection prompt.**
Before calling `buildReflectionPrompt` in `reflect.ts`, extract the current `## Identity` section from `creature.personality_document` (a simple regex slice) and append it to the prompt as: "The Identity section above must be preserved verbatim unless the creature is explicitly evolving past this stage (e.g., from egg to named adult)." This closes the identity-collapse risk during reflection without restricting how the `Opinions`, `Catchphrases`, or `Fears & Joys` sections grow. No new deps, one helper function.

The core architecture — charm-axis personality, stats-derived mood, pinned SOUL + FTS5 echo recall, two-model tier — is sound. It is closer to the right design than most commercial implementations use, and it was built from first principles in one day. The three changes above tighten it without adding complexity. Do not replace it with Generative Agents-style machinery; the FTS5 keyword approach is sufficient and ships in the time available.
