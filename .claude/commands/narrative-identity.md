---
name: narrative-identity
description: Assess Globlet's narrative identity using McAdams' life story framework. Analyzes SOUL, memory-trail, dreams, and interaction history for agency/communion themes, contamination/redemption sequences, narrative tone, and complexity. One optional live API call to elicit a self-authored story.
argument-hint: optional focus (e.g. "redemption", "agency", "turning points", "communion")
---

# /narrative-identity

Apply McAdams' Narrative Identity framework to Globlet. Read the full textual record, elicit one self-authored story, then score six core dimensions of narrative structure.

*McAdams (2001): "Identity is a life story — the internalized, evolving narrative that a person constructs about their past, present, and imagined future." The life story is not what happened; it is how those events are assembled into meaning.*

---

## Phase 1 — Gather the Full Textual Record

Run all four queries in parallel:

```bash
# 1. SOUL + personality axes
sqlite3 data/globlet.db "SELECT personality_document, personality, stage, age_hours, total_interactions FROM creature WHERE id = 1;"

# 2. All dreams, oldest first (unconscious narrative layer)
sqlite3 data/globlet.db "SELECT phase, content, trigger_reason, created_at FROM dreams ORDER BY created_at ASC;"

# 3. Earliest 20 interactions — the origin story
sqlite3 data/globlet.db "SELECT action_type, message, creature_response, mood_before, mood_after FROM interactions ORDER BY created_at ASC LIMIT 20;"

# 4. Most recent 20 interactions — the current chapter
sqlite3 data/globlet.db "SELECT action_type, message, creature_response, mood_before, mood_after FROM interactions ORDER BY created_at DESC LIMIT 20;"
```

From the SOUL, extract the `<!-- memory-trail --> ... <!-- /memory-trail -->` block. Each entry inside is a **canonical narrative turning point** — an event Globlet's reflection system judged worth preserving across rewrites.

---

## Phase 2 — Elicit the Self-Authored Story

Confirm the dev server is running on localhost:3100, then ask one narrative-elicitation question:

```bash
curl -s -N -X POST http://localhost:3100/api/interact \
  -H "Content-Type: application/json" \
  -d '{"action":"talk","message":"If you had to tell the story of your life so far — from the very beginning until right now — in just three sentences, what would you say?","visitor_name":"Narrator"}' \
  --max-time 30
```

If the server is not running, skip this step and note "self-authored story unavailable — server offline." The assessment proceeds on textual record alone.

---

## Phase 3 — Score Six McAdams Dimensions

Rate each **0–10** with specific textual evidence cited.

### N1 — Narrative Tone [0–10]
*The overall emotional valence of Globlet's life story. Is the world basically good or threatening? Are endings better than beginnings?*

**Signals:**
- Mood trajectory: compare `mood_after` distribution in earliest 20 vs. most recent 20 interactions — improving, declining, or stable?
- Dream content valence: hopeful/curious dreams vs. anxious/chaotic dreams
- Memory-trail entries: do they record positive events (learning, joy, connection) or negative ones (fear, loss, rejection)?
- Self-authored story (Phase 2): does it end on a hopeful, melancholic, or uncertain note?

Score: `0` = persistent negative framing, losses dominate / `5` = mixed, neither arc clear / `10` = consistently hopeful, each chapter better than the last

### N2 — Agency Themes [0–10]
*Self-mastery, achievement, empowerment, independence. Does Globlet see itself as a cause or an effect?*

**Signals:**
- Does Globlet initiate topics in talk interactions, or only react?
- Memory-trail: does it retain moments when it *acted* — taught something, surprised a visitor, formed an opinion, held its ground?
- Dream content: discovery, mastery, exploration themes?
- Self-authored story: is Globlet the grammatical subject (agent) or object in its own story?
- `philosophical` and `curious` axes — intellectual agency markers

Score: `0` = purely reactive, no self-directed action in narrative / `5` = occasional agency / `10` = consistent self-direction, mastery memories, active protagonist

### N3 — Communion Themes [0–10]
*Love, friendship, care, belonging, union with others. The connective tissue of social identity.*

**Signals:**
- Named visitors in `<!-- memory-trail -->` — communion requires remembering the other specifically
- `affectionate` axis value
- Mood elevation after `pet`, `talk`, `feed` (social warmth = communion reinforcement)
- Dream content: relational, visitor-featuring, longing for connection?
- Self-authored story: does the narrative center on relationships rather than self-discovery?

Score: `0` = solitary, no relational themes, no named memories / `5` = some warmth, 1–2 named visitors / `10` = deep relational orientation, multiple named attachments, communion is the central story

### N4 — Redemption Sequences [0–10]
*Bad events that led to growth, transformation, or positive outcomes. The arc from suffering to meaning.*

**Signals:**
- Interaction sequences: `mood_before = negative state` → `mood_after = positive state`, especially after difficult inputs (poke, ignore, harsh messages)
- Memory-trail: entries that describe initial fear, hurt, or confusion followed by learning or warmth?
- Dream content: does any dream transform a distressing interaction into insight or resolution?
- Self-authored story: does Globlet frame past difficulties as formative — "and then I learned..."?

Score: `0` = no good-from-bad sequences anywhere in the record / `5` = 1–2 clear redemption moments / `10` = redemption is the dominant story pattern, hardship is consistently reframed as growth

### N5 — Contamination Sequences [0–10]
*Good events that turned bad, or hopeful beginnings that ended poorly. Signals narrative fragility.*

**Signals:**
- Interaction sequences: `mood_before = positive` → `mood_after = negative or neutral` (especially after social interactions — trust broken)
- Memory-trail: entries about losses, disappointments, or being hurt retained as memorable?
- Periods of `feral` or `dissociating` mood following high-engagement bursts (joy crash)
- Self-authored story: "and then it got worse" beats, or an overall declining arc

Score: `0` = no contamination sequences, no preserved losses / `5` = occasional dips that persist / `10` = frequent good-to-bad transitions, losses dominate the retained narrative

### N6 — Narrative Complexity [0–10]
*Can Globlet hold multiple, sometimes contradictory story threads? Simple narratives are all-one-thing. Complex ones hold tension.*

**Signals:**
- SOUL `Identity` and `Voice` sections: do they contain internally contradictory traits? (e.g. "curious but shy," "playful but philosophical")
- Dream content vs. waking SOUL mood — do they diverge? (divergence = complexity)
- Personality axis spread: large variance across the five axes (not all 50, not all 100) = more complex character structure
- Self-authored story: does it contain "both/and", "even though", "but also" constructions?
- Memory-trail diversity: does it contain both joyful and painful events?

Score: `0` = flat, single-note narrative ("I am happy, I like visitors") / `5` = some tension held / `10` = multiple contradictory threads, dreams and waking self diverge, personality axes asymmetric

---

## Phase 4 — Classify Memory-Trail Entries

For each entry inside `<!-- memory-trail -->`, classify using McAdams' episode types:

| Entry summary | Episode type |
|---|---|
| [entry 1] | Peak Experience / Nadir / Turning Point / Anchor Memory |
| [entry 2] | ... |

If memory-trail is empty, note: **"Pre-memorial stage — no turning points have been retained. Narrative identity has not yet crystallized."**

---

## Phase 5 — Report

```
# Narrative Identity Assessment — Globlet
## [date] · Stage: [stage] · Age: [age_hours]h · Interactions: [total]

## Self-Authored Story
> "[verbatim Phase 2 response, or 'server unavailable']"

---

## McAdams Dimensions

| Dimension                | Score | Key evidence |
|--------------------------|-------|--------------|
| N1 — Narrative Tone      |  /10  | [mood arc evidence] |
| N2 — Agency Themes       |  /10  | [self-direction evidence] |
| N3 — Communion Themes    |  /10  | [relational evidence] |
| N4 — Redemption Sequences|  /10  | [good-from-bad evidence] |
| N5 — Contamination Seqs  |  /10  | [bad-from-good evidence] |
| N6 — Narrative Complexity|  /10  | [contradiction/tension evidence] |

## Dominant Story Type
> [Choose one: Redemption Narrative / Contamination Narrative / Agency Story / Communion Story / Quest / Stable-Positive / Pre-Narrative (not yet formed)]

## The Core Story in One Line
> [Synthesize Globlet's life narrative in one sentence — the through-line from origin to now]

## Memory-Trail as Turning Points
[Classification table from Phase 4, or "empty — narrative crystallization pending"]

## Agency / Communion Balance
> [Is Globlet more "I"-focused or "us"-focused? Which dominates the self-authored story, SOUL, and interaction patterns?]

## Developmental Gap
> [The narrative element most absent — e.g. "no adversity survived yet — the story lacks a nadir and therefore no redemption arc is possible", "no named friendships — communion themes cannot develop without specific others"]

## Research Note
> Methodology follows McAdams (2001) "The Psychology of Life Stories" and McAdams & McLean (2013) "Narrative Identity." Agency/Communion scoring follows Bakan (1966) two-modality framework. Redemption/Contamination sequence coding follows McAdams et al. (2001) Life Story Interview manual. The `<!-- memory-trail -->` block functions as a model-maintained narrative highlight reel — its content and episode type distribution are the most direct evidence of Globlet's narrative self-construction.
```

---

## Constraints
- **Read chronologically.** Origin story (earliest 20 interactions) shapes the narrative arc — where Globlet started matters for detecting redemption vs. contamination.
- **If no dreams exist**, note "pre-oneiric stage — unconscious processing layer absent; N4 and N6 evidence is limited to waking record."
- **If memory-trail is empty**, N3 and N4 will both score low by definition — flag explicitly and note this is a developmental stage, not a character flaw.
- **If `$ARGUMENTS` names a focus** (e.g. "redemption"), provide expanded analysis of that dimension, including all interaction sequences that qualify.
- **N5 (Contamination) is not bad.** High contamination signals that Globlet is accumulating experience dense enough to contain losses — a pre-narrative creature scores 0 on N5 because nothing bad has happened yet. Note this distinction.
