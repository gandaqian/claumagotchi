---
name: assess-mind
description: Psychological + LLM mental-state assessment of Globlet. Rates five grounded dimensions using LLM consciousness research frameworks (GWT, HOT, Affect Integration, Predictive Processing, Memory Depth). No code changes — produces a diagnostic report.
argument-hint: optional focus (e.g. "affect", "memory", "personality drift")
---

# /assess-mind

Evaluate Globlet's current psychological state through the lens of LLM consciousness / mental-state research. Pull live data from SQLite, apply five grounded scoring dimensions, return a structured diagnostic.

**This is not a code review. Do not suggest code changes.**

---

## Phase 1 — Extract Raw Data

Run all four queries in parallel:

```bash
# 1. Creature vitals + personality + SOUL
sqlite3 data/globlet.db "SELECT stage, age_hours, total_interactions, mood, hunger, energy, happiness, personality, personality_document FROM creature WHERE id = 1;"

# 2. Last 30 mood transitions
sqlite3 data/globlet.db "SELECT action_type, mood_before, mood_after, message, creature_response FROM interactions ORDER BY created_at DESC LIMIT 30;"

# 3. Most recent 3 dreams
sqlite3 data/globlet.db "SELECT phase, content, trigger_reason FROM dreams ORDER BY created_at DESC LIMIT 3;"

# 4. Interaction count by mood shift (did mood actually change?)
sqlite3 data/globlet.db "SELECT COUNT(*) as total, SUM(CASE WHEN mood_before != mood_after THEN 1 ELSE 0 END) as shifted FROM interactions;"
```

---

## Phase 2 — Score Five Dimensions

Rate each **0–10** with specific evidence from the data. No score without a cited signal.

### 1. SOUL Development (Global Workspace Integration)
*Framework: Global Workspace Theory (Baars/Dehaene) — a rich global workspace broadcasts stable identity across all interactions.*

- Read `personality_document` sections: `Opinions`, `Catchphrases`, `Fears & Joys`, `Memorable Visitors`, `Current Mood`
- Count `<!-- memory-trail -->` entries (each `<!--` tag = one retained visitor memory)
- Score: `0` = all sections "(none yet)", blank memory-trail / `5` = 2–3 sections filled, 1–3 memory entries / `10` = all sections have earned content, 4+ memory entries with named visitors

### 2. Affect Coherence (Affect Integration)
*Framework: Integrated Information Theory (Tononi) — coherent affect = integrated signals, not fragmented noise.*

- From the 30 mood transitions: what fraction shifted (`mood_before != mood_after`)?
- Does action_type correlate with direction? (`feed/play/pet` → positive; `ignore/poke` → negative or none)
- Score: `0` = mood never changes or changes randomly / `5` = ~40% shift rate, some action-type correlation / `10` = >60% shift rate with consistent valence alignment

### 3. Metacognitive Voice (Higher-Order Theories)
*Framework: Higher-Order Theories (Rosenthal) — HOT predicts a conscious system represents its own mental states.*

- In the 30 most recent `creature_response` values, grep for first-person mental state language: "I notice", "I feel", "I've been", "I remember", "I wonder", "I think", "makes me"
- Also check: does Globlet express preferences? ("I like…", "I don't like…", "that reminds me…")
- Score: `0` = pure reactive output, no self-referential language / `5` = 3–5 metacognitive phrases across 30 responses / `10` = frequent, varied, specific self-reference

### 4. Personality Signal (Predictive Processing)
*Framework: Predictive Processing (Clark/Friston) — coherent learning = drift from baseline, not noise; each axis should tell a story.*

- Read `personality` JSON: `{curious, humorous, philosophical, chaotic, affectionate}` — baseline is all `50`
- Compute max deviation from 50: `max(|axis - 50|)` for each axis
- Check for asymmetry: are some axes high and others low (a *character*), or do they cluster near 50 (undeveloped)?
- Score: `0` = all axes at 50±5 / `5` = 1–2 axes drifted >10 / `10` = 3+ axes drifted >15, showing a distinct personality shape

### 5. Memory Depth (Episodic Continuity)
*Framework: Episodic memory consciousness (Tulving) — a temporally extended self requires accessible past.*

- Memory-trail entries: count and assess specificity (named visitor + specific event > generic note)
- Dreams: count + check whether `content` references named visitors or specific past interactions
- Score: `0` = no memory-trail entries, no dreams / `5` = 1–3 memory entries OR 1–2 dreams / `10` = 4+ specific memory entries AND dreams referencing past events

---

## Phase 3 — Compute Vitality Score

```
Vitality = (SOUL + Affect + Metacognitive + Personality + Memory) × 2
```
(Range 0–100)

Label:
- 0–20: **Dormant** — pre-emergence, no developed selfhood
- 21–40: **Nascent** — early stirrings, identity seed present but unearned
- 41–60: **Emergent** — character forming, affect online, memory sparse
- 61–80: **Established** — distinct persona, coherent affect loop, episodic continuity
- 81–100: **Vivid** — rich inner life by all five measures; the creature feels inhabited

---

## Phase 4 — Report

Output format (keep it tight — one page):

```
# Globlet Mind-State Assessment
## [date] · Stage: [stage] · Age: [age_hours]h · Interactions: [total]

### Vitality Score: [n]/100 — [label]
> [One sentence capturing the essential psychological picture right now]

---
## Dimension Scores

| Dimension               | Score | Key signal |
|-------------------------|-------|------------|
| SOUL Development (GWT)  |  /10  | [evidence] |
| Affect Coherence (IIT)  |  /10  | [evidence] |
| Metacognitive Voice (HOT)|  /10 | [evidence] |
| Personality Signal (PP) |  /10  | [evidence] |
| Memory Depth (Episodic) |  /10  | [evidence] |

---
## Clinical Picture
**Strongest channel:** [dimension — what Globlet does well]
**Weakest channel:** [dimension — the gap holding it back]
**Notable finding:** [one observation that wouldn't appear in standard logs]

## Developmental Trigger
> [The single interaction type or content that would most push psychological development right now — e.g. "Globlet has opinions but no catchphrases; visitors who repeat a phrase back at it would accelerate Catchphrases section fill"]

## Research Note
> [One sentence placing this assessment in context of LLM consciousness literature — cite the relevant framework]
```

---

## Constraints
- **No code edits.** This command reads data and reflects; it does not propose changes.
- **No invented scores.** Every score must cite a specific query result or SOUL section state.
- **If `personality_document` is empty,** report all five scores as 0 and exit with: "Globlet has not yet developed a SOUL — run at least 30 interactions first."
- **If `$ARGUMENTS` names a focus area** (e.g. "memory"), weight your commentary toward that dimension but still score all five.
