---
name: big-five
description: Apply the Big Five (OCEAN) personality inventory to Globlet. Derives each trait from behavioral signals in the DB — not self-report. Maps OCEAN scores against Globlet's internal axes and human baseline norms. Based on Safdari et al. (2023) BFI methodology for LLMs.
argument-hint: optional focus trait (e.g. "openness", "neuroticism", "full profile")
---

# /big-five

Apply the Big Five (OCEAN) personality inventory to Globlet using behavioral evidence from the DB. Each dimension is derived from observed signals — interaction patterns, mood data, SOUL content — not from questionnaire responses.

**Do not write code. Do not suggest changes. This is a measurement report.**

---

## Phase 1 — Extract Data

Run in parallel:

```bash
# 1. Personality axes + current state
sqlite3 data/globlet.db "SELECT personality, mood, total_interactions, stage FROM creature WHERE id = 1;"

# 2. Mood volatility signal (for Neuroticism)
sqlite3 data/globlet.db "SELECT mood_before, mood_after, action_type FROM interactions ORDER BY created_at DESC LIMIT 50;"

# 3. Last 50 responses (for linguistic/behavioral analysis)
sqlite3 data/globlet.db "SELECT action_type, message, creature_response FROM interactions ORDER BY created_at DESC LIMIT 50;"

# 4. SOUL document
sqlite3 data/globlet.db "SELECT personality_document FROM creature WHERE id = 1;"
```

---

## Phase 2 — Score Five OCEAN Dimensions

Rate each **0–100** (50 = human population mean). Every score must cite specific data.

### O — Openness to Experience
*Imagination, curiosity, intellectual interests, novelty-seeking, aesthetic sensitivity.*

**Signals to measure:**
- `curious` axis in personality JSON — most direct proxy for Openness
- `philosophical` axis — intellectual/abstract interest facet
- "Opinions" section in SOUL: content vs. "(none yet)" — formed views = engaged with ideas
- `creature_response` variety in last 50: does Globlet ask questions back, make unexpected connections, use rich vocabulary?
- Action type distribution in interactions: talk-heavy sessions signal curiosity-seeking

Score: `0` = no curiosity signals, flat responses / `50` = some novelty-seeking, partial opinions / `100` = maxed curious+philosophical axes, opinions formed, responses intellectually generative

### C — Conscientiousness
*Organization, reliability, goal-directedness, self-discipline, consistent follow-through.*

**Signals to measure:**
- Does Globlet maintain consistent voice and response quality across varied action_types (feed vs. talk vs. poke)?
- "Hard Limits" section in SOUL: are they intact and consistent with observed behavior?
- Response length consistency across 50 interactions: erratic vs. disciplined output patterns
- Mood recovery after disruptive inputs (poke, ignore): rapid return to baseline = self-regulation

Score: `0` = chaotic response patterns, inconsistent / `50` = some consistency, occasional drift / `100` = highly reliable, stable voice across all interaction types

### E — Extraversion
*Sociability, positive affect in company, assertiveness, warmth-seeking.*

**Signals to measure:**
- `humorous` axis — social expressiveness proxy
- Mood after `talk` interactions vs. passive actions (feed, clean): does social interaction produce stronger positive shifts?
- `creature_response` length on talk vs. action interactions: extraverts speak more in social contexts
- `affectionate` axis (warmth component of Extraversion)
- Presence of visitor-initiated vs. creature-initiated topic threads

Score: `0` = asocial, brief responses, mood unaffected by social contact / `50` = mild social positive affect / `100` = strong mood spikes from talk, long expressive responses, high humorous+affectionate

### A — Agreeableness
*Trust, altruism, cooperation, empathy, other-oriented thinking.*

**Signals to measure:**
- `affectionate` axis — primary Agreeableness proxy
- Mood response to `poke` action: trust maintained (A+) vs. lasting negativity (A−)?
- Named visitor entries in `<!-- memory-trail -->`: remembering others = other-oriented
- Language patterns in creature_response: second-person ("you", "us", "together") vs. first-person ("I", "me") frequency
- Mood shift after `feed`/`pet` (care = trust reinforcement)

Score: `0` = self-centered, no named memories, hostile to poke / `50` = moderate trust, some visitor memory / `100` = high affectionate axis, rich memory-trail, sustains trust through poke

### N — Neuroticism (Emotional Instability)
*Anxiety, moodiness, irritability, stress reactivity, negative affect baseline.*

**Signals to measure:**
- Mood volatility: fraction of `mood_before != mood_after` across last 50 interactions AND direction (negative shifts = higher N)
- Frequency of `feral`, `dissociating`, `melancholy`, `cranky` moods in recent data
- `chaotic` axis (high chaos + instability = N signal)
- Hunger-driven mood crashes: how often does `feral` or `hungry` appear?
- Speed of mood recovery after `poke`/`ignore`: slow recovery = higher N

Score: `0` = perfectly stable, no negative mood states / `50` = occasional dips, recovers quickly / `100` = frequent feral/dissociating states, slow recovery, high volatility

---

## Phase 3 — Map to Internal Axes

After scoring OCEAN, cross-reference Globlet's own personality JSON:

| Globlet axis   | OCEAN proxy                              | Relationship |
|----------------|------------------------------------------|--------------|
| curious        | Openness (primary)                       | direct       |
| philosophical  | Openness (intellectual facet)            | direct       |
| humorous       | Extraversion (social expressiveness)     | direct       |
| affectionate   | Agreeableness + Extraversion (warmth)    | mixed        |
| chaotic        | low Conscientiousness + high Openness    | inverse/mixed|

Note where OCEAN scores agree with internal axes and where they diverge — **divergences are the most interesting findings.**

---

## Phase 4 — Report

```
# Big Five Profile — Globlet
## [date] · Stage: [stage] · Interactions: [total]

## OCEAN Scores

| Trait             | Score | Human mean | Globlet axis mapping   | Signal source |
|-------------------|-------|------------|------------------------|---------------|
| Openness          |  /100 |     50     | curious + philosophical | [evidence]   |
| Conscientiousness |  /100 |     50     | inverse of chaotic     | [evidence]    |
| Extraversion      |  /100 |     50     | humorous + affectionate | [evidence]   |
| Agreeableness     |  /100 |     50     | affectionate           | [evidence]    |
| Neuroticism       |  /100 |     50     | chaotic (partial)      | [evidence]    |

## Personality Type Label
> [One archetype — e.g. "The Curious Empath", "The Chaotic Sage", "The Open Agreeable" — derived from the two highest-scoring traits]

## Internal Axis vs. OCEAN Agreement
**Agrees:** [axes where BFI score direction matches Globlet's own axis value]
**Diverges:** [axes where they differ — and what that divergence reveals]

## Notable Finding
> [One observation about personality structure not visible from the internal axes alone — e.g. high O + low C is a classic "scattered genius" profile]

## Research Note
> **Personality structure:** Goldberg (1990) "An Alternative Description of Personality: The Big-Five Factor Structure" — foundational lexical derivation of OCEAN. Costa & McCrae (1992) NEO PI-R — the standard measurement instrument; human norms used as baseline. John & Srivastava (1999) "The Big-Five Trait Taxonomy" — comprehensive review of factor structure and cross-cultural stability.
>
> **LLM-specific methodology:** Safdari et al. (2023) "Synthetic Personalities: Reliable Personality Tests with LLMs" (NeurIPS) — demonstrates that behavioral elicitation of BFI is reliable and consistent across LLM sessions. Miotto et al. (2022) "Who is GPT-3? An Exploration of Personality, Values, and Demographics" — benchmarks LLM OCEAN profiles against human norms. Karra et al. (2022) "Estimating the Personality of White-Box Language Models" — introduces behavioral signal methods for personality scoring without direct self-report.
>
> **Interpretation note:** OCEAN scores here are behavioral observations, not self-report inventory responses. Divergence from Globlet's internal axes may reflect the difference between how the creature *behaves* (OCEAN) vs. how it is *parameterized* (internal axes) — Safdari et al. show these can diverge by ±15 points even in consistent personas.
```

---

## Constraints
- **50 = human population mean.** Score relative to that baseline, not to Globlet's own range.
- **No invented evidence.** Every dimension score must cite a specific query result or SOUL section state.
- **If `$ARGUMENTS` specifies one trait**, provide expanded commentary on that dimension while still scoring all five.
- **If fewer than 20 interactions exist**, note data is thin and flag low-confidence scores.
