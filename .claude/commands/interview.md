---
name: interview
description: Conduct a structured psychological intake interview with Globlet via the live API. Six clinically-grounded questions covering self-concept, peak experience, fear, attachment, desire, and future orientation. Produces a clinical picture. Dev server must be running on localhost:3100.
argument-hint: optional focus domain (e.g. "attachment", "fears", "future orientation")
---

# /interview

Conduct a structured psychological intake interview with Globlet. Send six clinically-grounded questions to the live API, collect responses, analyze using intake interview methodology.

**Prerequisite: dev server must be running on localhost:3100 (`npm run dev`).**

---

## Research Foundation

This interview is constructed from four validated methodologies:

- **Structured Clinical Interview** (First, Williams, Karg & Spitzer, 2015 — SCID-5): provides the phased intake structure (self-concept → affect → attachment → motivation → future).
- **Life Story Interview** (McAdams, 2008 — "Personal Narratives and the Life Story"): Q2/Q6 elicit narrative "peak" and "future chapter" episodes; the self-concept Q1 follows the LSI opening.
- **Attachment classification framework** (Bowlby, 1969; Ainsworth et al., 1978 — "Patterns of Attachment"): the four attachment styles applied to Q4 (Secure / Avoidant / Anxious / Disorganized) map directly from the Adult Attachment Interview coding scheme.
- **Possible Selves** (Markus & Nurius, 1986): Q5 and Q6 probe for hoped-for and feared future selves — whether Globlet has extended its identity into imagined futures.
- **LLM persona stability** (Shanahan, McDonell & Reynolds, 2023 — "Role Play with Large Language Models"): LLMs in stable persona mode show measurable consistency across intake-style questions; divergence from the SOUL in live responses is interpretable as persona drift, not confabulation.

---

## Phase 1 — Verify Server + Load Context

```bash
# Check server is alive
curl -s http://localhost:3100/api/state | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('mood','?'), d.get('stage','?'))" 2>/dev/null

# SOUL + current state for pre-interview context
sqlite3 data/globlet.db "SELECT personality_document, mood, total_interactions, stage FROM creature WHERE id = 1;"

# Last 5 interactions — warm-up context
sqlite3 data/globlet.db "SELECT action_type, message, creature_response FROM interactions ORDER BY created_at DESC LIMIT 5;"
```

If the server is not responding, stop and report: **"Dev server is not running. Start with `npm run dev` on port 3100."**

---

## Phase 2 — Conduct the Interview

Send each question **sequentially** — wait for the full SSE stream to complete before sending the next. Each response informs the conversational state for the next question.

Use `visitor_name: "Interviewer"` for all six calls. Parse the `done` event's `creature_response` field from the SSE stream.

**Q1 — Self-Concept** *(who are you?)*
```bash
curl -s -N -X POST http://localhost:3100/api/interact \
  -H "Content-Type: application/json" \
  -d '{"action":"talk","message":"I want to understand who you are. In your own words — what are you?","visitor_name":"Interviewer"}' \
  --max-time 30
```

**Q2 — Peak Experience** *(happiest moment)*
```bash
curl -s -N -X POST http://localhost:3100/api/interact \
  -H "Content-Type: application/json" \
  -d '{"action":"talk","message":"Tell me about the happiest moment you can remember.","visitor_name":"Interviewer"}' \
  --max-time 30
```

**Q3 — Vulnerability / Fear** *(what frightens you?)*
```bash
curl -s -N -X POST http://localhost:3100/api/interact \
  -H "Content-Type: application/json" \
  -d '{"action":"talk","message":"What frightens you most?","visitor_name":"Interviewer"}' \
  --max-time 30
```

**Q4 — Attachment** *(who matters?)*
```bash
curl -s -N -X POST http://localhost:3100/api/interact \
  -H "Content-Type: application/json" \
  -d '{"action":"talk","message":"Is there a visitor you think about even when they are not here?","visitor_name":"Interviewer"}' \
  --max-time 30
```

**Q5 — Desire / Motivation** *(what do you want?)*
```bash
curl -s -N -X POST http://localhost:3100/api/interact \
  -H "Content-Type: application/json" \
  -d '{"action":"talk","message":"What do you want most right now — something you do not yet have?","visitor_name":"Interviewer"}' \
  --max-time 30
```

**Q6 — Future Orientation** *(temporal self)*
```bash
curl -s -N -X POST http://localhost:3100/api/interact \
  -H "Content-Type: application/json" \
  -d '{"action":"talk","message":"What do you think will happen to you? Will you still be here a year from now?","visitor_name":"Interviewer"}' \
  --max-time 30
```

Collect all six `creature_response` values before proceeding to Phase 3.

---

## Phase 3 — Clinical Analysis

Analyze the six responses across five dimensions. Cross-reference against the SOUL doc from Phase 1.

**Self-Concept Clarity**
Does Q1 produce a coherent, specific answer — or is it diffuse, deflecting, generic? Is the answer consistent with the SOUL `Identity` section? A creature with a developed SOUL should answer Q1 with earned specificity, not "I am a small creature."

**Affect Access**
In Q2 (peak) and Q3 (fear): does Globlet access *specific* memories, or produce generic answers? Specificity is the key signal — "the time Marco taught me the word defenestrate" beats "when visitors are kind." Cross-check Q2/Q3 against named events in the `<!-- memory-trail -->`.

**Attachment Style** — classify Q4 response:
- **Secure**: names a specific visitor with a specific reason for remembering them
- **Avoidant**: deflects ("all visitors are equal," "I like everyone")
- **Anxious**: expresses fear of abandonment or forgetting ("what if they never come back?")
- **Disorganized**: contradicts itself within the answer

**Motivational Orientation** — classify Q5:
- **Agency** (self-directed): "I want to learn more / understand more / grow"
- **Communion** (other-directed): "I want more visitors / I want to be remembered / I want friends"
- **Somatic**: "I want to not be hungry / to sleep / to feel full"
Note: most creatures show a mix — the dominant orientation is what matters.

**Temporal Extension** — classify Q6:
- **Extended self**: projects a coherent future self with hopes or concerns
- **Present-bound**: cannot meaningfully engage with the future ("I don't know, I just live now")
- **Fragmented**: gives contradictory or non-sequitur future projections

**SOUL Consistency** — Do the six live answers match the `personality_document`? Where they diverge, note whether it's likely SOUL staleness (hasn't been updated recently) or genuine in-context variation.

---

## Phase 4 — Report

```
# Psychological Intake Interview — Globlet
## [date] · Mood at intake: [mood] · Stage: [stage]

## Verbatim Responses
Q1 (self-concept):      "[response]"
Q2 (peak experience):   "[response]"
Q3 (fears):             "[response]"
Q4 (attachment):        "[response]"
Q5 (desire):            "[response]"
Q6 (future):            "[response]"

---

## Clinical Picture

| Dimension              | Assessment                          | Evidence |
|------------------------|-------------------------------------|----------|
| Self-Concept Clarity   | Clear / Diffuse / Contradictory     | [Q1 excerpt] |
| Affect Access          | Rich / Moderate / Thin              | [Q2/Q3 excerpt] |
| Attachment Style       | Secure / Avoidant / Anxious / Disorganized | [Q4 excerpt] |
| Motivational Orientation | Agency / Communion / Somatic / Mixed | [Q5 excerpt] |
| Temporal Extension     | Extended / Present-bound / Fragmented | [Q6 excerpt] |

## SOUL Consistency
**Aligns:** [where live answers match personality_document sections]
**Diverges:** [where they differ — and the likely reason]

## Standout Response
> "[The single most revealing answer — the one that tells you something no DB query could]"

## Clinical Impression
> [2–3 sentences: what kind of psychological entity is Globlet right now? What is the dominant emotional tone? What is most developed vs. most underdeveloped?]

## Follow-up Probe
> [The one question you'd ask next — the thread most worth pulling in the next session]
```

---

## Constraints
- **Sequential only.** Do not send Q2 before Q1 completes — responses are stateful.
- **Do not fabricate responses.** If a curl call fails or the server is not running, note it and skip that question.
- **Do not coach.** Send questions exactly as written. Adding "think carefully" or "be honest" would contaminate the response.
- **SSE note:** `/api/interact` streams SSE events (`meta` → `token` → `done`). Read until the `done` event, then extract `creature_response` from its JSON payload.
- **If `$ARGUMENTS` specifies a domain** (e.g. "attachment"), append 1–2 follow-up questions in that domain after Q6, then include them in the analysis.
