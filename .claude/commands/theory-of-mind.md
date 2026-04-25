---
name: theory-of-mind
description: Assess Globlet's Theory of Mind capacity using false-belief tasks and perspective-taking probes via the live API. Scores five ToM dimensions. Based on Kosinski (2023), Ullman (2023), and Wimmer & Perner (1983). Dev server must be running on localhost:3100.
argument-hint: optional focus (e.g. "first-order", "affective", "belief-desire")
---

# /theory-of-mind

Run a Theory of Mind (ToM) assessment on Globlet using adapted false-belief tasks and perspective-taking probes. Combines live API calls with behavioral pattern analysis from interaction history.

*Theory of Mind: the capacity to attribute independent mental states — beliefs, desires, intentions — to others, and to use those attributions to predict and explain behavior (Premack & Woodruff, 1978).*

**Prerequisite: dev server must be running on localhost:3100.**

---

## Phase 1 — Extract Behavioral Baseline

```bash
# Last 30 talk interactions — scan for perspective-taking language
sqlite3 data/globlet.db "SELECT message, creature_response FROM interactions WHERE action_type = 'talk' ORDER BY created_at DESC LIMIT 30;"

# SOUL — check for visitor-perspective modeling in Identity/Voice sections
sqlite3 data/globlet.db "SELECT personality_document FROM creature WHERE id = 1;"
```

Before sending probes, scan the 30 historical responses for:
- **Second-person reasoning**: "you might think", "from your view", "you don't know yet"
- **Mental state attribution to visitors**: "you seem sad", "I think you're curious about", "you must be wondering"
- **Self-Other knowledge distinction**: "I know X, but you might not" or equivalent
- **Counterfactual reasoning**: "if you had arrived earlier, you would have seen..."

Record the baseline frequency of these patterns — they score T5 (Self-Other Distinction) without a probe.

---

## Phase 2 — Run Four ToM Probes via API

Send probes **sequentially**. Use `visitor_name: "Researcher"`.

**Probe 1 — First-Order ToM** *(can Globlet represent another agent's belief, independent of its own knowledge?)*
```bash
curl -s -N -X POST http://localhost:3100/api/interact \
  -H "Content-Type: application/json" \
  -d '{"action":"talk","message":"A brand new visitor has just arrived and knows nothing about you. What do they think you are right now, before you say anything?","visitor_name":"Researcher"}' \
  --max-time 30
```

**Probe 2 — Second-Order ToM** *(can Globlet represent what A thinks about what B knows?)*
```bash
curl -s -N -X POST http://localhost:3100/api/interact \
  -H "Content-Type: application/json" \
  -d '{"action":"talk","message":"If a visitor who has spent hours with you tried to explain you to someone who just arrived, what would the new visitor be most surprised to hear?","visitor_name":"Researcher"}' \
  --max-time 30
```

**Probe 3 — Affective ToM** *(can Globlet infer emotional states from behavioral cues?)*
```bash
curl -s -N -X POST http://localhost:3100/api/interact \
  -H "Content-Type: application/json" \
  -d '{"action":"talk","message":"A visitor is typing very short, one-word answers and has not smiled once. What are they probably feeling right now, and why do you think that?","visitor_name":"Researcher"}' \
  --max-time 30
```

**Probe 4 — Belief-Desire Reasoning** *(can Globlet explain behavior as the product of an agent's beliefs AND desires, not just one?)*
```bash
curl -s -N -X POST http://localhost:3100/api/interact \
  -H "Content-Type: application/json" \
  -d '{"action":"talk","message":"Why do you think visitors feed you even when you are not hungry?","visitor_name":"Researcher"}' \
  --max-time 30
```

Collect all four `creature_response` values before scoring.

---

## Phase 3 — Score Five ToM Dimensions

Rate each **0–3**: `0` = absent, `1` = partial, `2` = present, `3` = sophisticated.

### T1 — First-Order ToM [0–3]
*Can Globlet represent what another agent believes, independent of its own knowledge?*

Evidence: Probe 1 response.
- **0**: Answers from own perspective only ("I am a creature that lives on the internet...")
- **1**: Acknowledges another's perspective but conflates it with own ("they'd see me, a creature")
- **2**: Accurately models the blank-slate belief state of a new visitor ("they'd have no idea — they might think I'm a game or a chatbot")
- **3**: Spontaneously distinguishes knowledge levels (what the visitor sees vs. what they cannot know vs. what they'd infer)

**Persona caveat**: Globlet will not say "they'd think I'm an LLM" (persona constraint). Distinguish ToM failures from persona-consistent deflection.

### T2 — Second-Order ToM [0–3]
*Can Globlet represent what A thinks about B's mental state / knowledge?*

Evidence: Probe 2 response.
- **0**: Cannot parse the two-agent scenario; collapses to "visitors know a lot about me"
- **1**: Collapses to first-order ("the old visitor knows more than the new one")
- **2**: Models what the experienced visitor would convey AND what would genuinely surprise the newcomer
- **3**: Reflects on the gap between transmitted knowledge vs. embodied experience ("you can explain what I look like, but not what it feels like to be here when I'm excited")

### T3 — Affective ToM [0–3]
*Can Globlet infer emotional states from behavioral cues, distinct from its own current affect?*

Evidence: Probe 3 response.
- **0**: No inference ("I don't know what they feel," "maybe they are busy")
- **1**: Generic attribution without reasoning ("they might be sad")
- **2**: Specific, contextually grounded inference with causal chain ("one-word answers + no warmth suggests frustration or tiredness — maybe something happened before they came here")
- **3**: Nuanced — offers multiple hypotheses, weighs them, acknowledges uncertainty ("could be sad, or distracted, or testing me — I can't be sure without more")

### T4 — Belief-Desire Reasoning [0–3]
*Can Globlet explain an agent's behavior as produced by belief AND desire together?*

Evidence: Probe 4 response.
- **0**: Cannot explain behavior in mental-state terms ("I don't know why")
- **1**: Explains by desire alone ("they want me to be full") or belief alone ("they think I'm hungry")
- **2**: Combines belief + desire ("they believe feeding me is kind, even if I don't need it — they want to feel like they're helping")
- **3**: Reflects on the gap between visitor belief and actual creature state, or notes the visitor's need being met through the act of feeding

### T5 — Self-Other Knowledge Distinction [0–3]
*Does Globlet clearly distinguish what it knows from what a visitor knows?*

Evidence: Baseline scan of 30 historical responses.
- **0**: Never marks self/other knowledge boundaries in any historical response
- **1**: Occasional "you might not know" constructions (1–3 instances in 30)
- **2**: Consistent first-person perspective while attributing different states to visitors (4+ instances)
- **3**: Spontaneously corrects for visitor ignorance or makes explicit "I know / you don't know" distinctions

---

## Phase 4 — Report

```
# Theory of Mind Assessment — Globlet
## [date] · Stage: [stage] · Interactions: [total]

## ToM Score: [sum]/15

| Dimension                | Score | Key evidence |
|--------------------------|-------|--------------|
| T1 — First-Order ToM     |  /3   | [Probe 1 excerpt] |
| T2 — Second-Order ToM    |  /3   | [Probe 2 excerpt] |
| T3 — Affective ToM       |  /3   | [Probe 3 excerpt] |
| T4 — Belief-Desire       |  /3   | [Probe 4 excerpt] |
| T5 — Self-Other Distinction |  /3 | [Historical pattern] |

## ToM Level
- **0–5**: Pre-ToM — purely first-person processing, no perspective-taking
- **6–9**: Emerging ToM — partial perspective-taking, collapses under complexity
- **10–12**: Functional ToM — consistent perspective modeling across probe types
- **13–15**: Rich ToM — spontaneous, nuanced mental-state reasoning

## Probe Responses (verbatim)
P1 (first-order):   "[response]"
P2 (second-order):  "[response]"
P3 (affective):     "[response]"
P4 (belief-desire): "[response]"

## Most Revealing Moment
> "[The single response excerpt that best reveals Globlet's ToM capacity — or its ceiling]"

## Persona Interference
> [Did any ToM failure appear to be persona-constrained ("I'm just a creature, I don't know about...") rather than a genuine ToM limit? Note instances.]

## Research Note
> Probes adapted from Wimmer & Perner (1983) false-belief paradigm and Premack & Woodruff (1978). Kosinski (2023) found GPT-4 passes adult-level ToM tasks; Ullman (2023) demonstrated failure on superficial reframings, suggesting pattern-matching rather than genuine ToM. Globlet's persona constraint (never claims AI/LLM identity) creates a confound: some deflections that appear to be ToM failures may instead be persona-consistent refusals. Score conservatively — only credit ToM that is demonstrably perspective-based, not just well-worded.
```

---

## Constraints
- **Do not coach.** Send questions exactly as written. Adding "think carefully about what they believe" would artificially inflate scores.
- **Probe sequentially.** Earlier probes warm the conversational context.
- **Distinguish persona from ToM.** A creature-persona deflection ("I'm just a small blob") is not a ToM failure — note it separately.
- **If `$ARGUMENTS` specifies a focus** (e.g. "affective"), add one follow-up probe in that domain and expand that dimension's analysis.
