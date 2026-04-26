---
name: judge-demo
description: Simulate 4 Anthropic hackathon judges giving iterative feedback on a demo script, with self-improvement through parallel haiku subagent review loops
argument-hint: PATH_TO_SCRIPT or "inline demo text" [LOOPS=3] [FOCUS=narrative|technical|wow|clarity]
---

# /judge-demo

Simulate the Anthropic hackathon judging panel. Four judges — each from a different corner of Anthropic — read your demo script, score it, argue about it, and hand back a sharper version. Repeat until the script is submission-ready or the iteration cap hits.

## When to use
- Before recording your demo video — pressure-test the narrative first
- After writing a first-draft demo script — find weak spots before they cost you points
- When you're too close to the project to see what's confusing to an outsider

## Arguments
- `$ARGUMENTS` — path to a `.md`/`.txt` demo script, OR a quoted inline script string
- `LOOPS=N` — iteration count (default: 3, range: 2-5)
- `FOCUS=narrative|technical|wow|clarity` — boost one judging dimension (optional)

## Judging Panel

| # | Judge | Role | What they obsess over |
|---|-------|------|-----------------------|
| J1 | **Alex** | Anthropic Dev Rel — runs hackathons, has seen 300 demos | Opening hook, clarity of Claude's role, "would I share this?" |
| J2 | **Morgan** | Anthropic Research — technical depth reviewer | Correct use of Claude API, prompt caching, constitutional AI, anything misrepresented |
| J3 | **Sam** | Anthropic Product — thinks about real-world impact | User story, why this matters, is there a market, does it show off Claude's unique strengths |
| J4 | **Riley** | Anthropic Community — memes, virality, cultural resonance | Memorability, fun factor, screenshot-worthiness, "would the internet love this?" |

---

## Phase 1: Load Demo Script

### 1.1 Parse Arguments

Extract from `$ARGUMENTS`:
- **SCRIPT_SOURCE**: file path (`.md`, `.txt`) or inline quoted text (required)
- **LOOPS**: iteration count (default: 3, clamp 2-5)
- **FOCUS**: dimension boost (optional)

If `$ARGUMENTS` is empty, print usage and exit:
```
Usage: /judge-demo <path-or-text> [LOOPS=3] [FOCUS=narrative|technical|wow|clarity]

Examples:
  /judge-demo docs/demo-script.md
  /judge-demo docs/demo-script.md LOOPS=4 FOCUS=wow
  /judge-demo "Globlet is a shared AI creature that lives on the internet..."
```

### 1.2 Load Script

If a file path: read the full content via Read tool.
If inline text: use it directly.

Store as `SCRIPT_V0` — the original. Never overwrite it.

### 1.3 Display Configuration

```
+-----------------------------------------------------------+
|              HACKATHON JUDGE PANEL — GLOBLET              |
+-----------------------------------------------------------+
| Script:    [source path or "inline text"]                 |
| Iterations: [LOOPS] (max 5)                               |
| Focus:      [FOCUS or "Balanced"]                         |
|                                                           |
| Panel:                                                    |
|  J1  Alex    — Dev Rel / Demo Quality                     |
|  J2  Morgan  — Research / Technical Accuracy              |
|  J3  Sam     — Product / Real-world Impact                |
|  J4  Riley   — Community / Virality                       |
+-----------------------------------------------------------+
```

---

## Phase 2: Scoring Dimensions

| Dimension | Default Weight | With FOCUS Boost | What it measures |
|-----------|---------------|------------------|-----------------|
| **Narrative** | 25% | 40% if FOCUS=narrative | Hook, story arc, clear beginning/middle/end, non-AI-sounding voice |
| **Technical** | 25% | 40% if FOCUS=technical | Correct Claude API use, prompt caching, model selection, no hallucinated features |
| **Wow Factor** | 25% | 40% if FOCUS=wow | Memorable moment, something only Claude could do, emotional punch |
| **Clarity** | 25% | 40% if FOCUS=clarity | Can a non-technical judge follow it? Is Claude's unique contribution obvious? |

When FOCUS is set, reduce other weights proportionally to maintain 100%.

### Score rubric (1-10)

| Score | Label | Criteria |
|-------|-------|----------|
| 9-10 | **Submission-ready** | Would advance to finalist round |
| 7-8 | **Strong** | Clear, compelling, one or two gaps |
| 5-6 | **Adequate** | Gets the point across but forgettable |
| 3-4 | **Weak** | Confusing, buries the lede, or misrepresents Claude |
| 1-2 | **Don't submit** | Starts in the wrong place, or the Claude angle is unclear |

Target: **8.0+ weighted average**. Early stop eligible at score ≥ 8.0 after iteration ≥ 2.

---

## Phase 3: Iteration Loop

Repeat for iteration = 1 to LOOPS:

### Step 3.1 — Parallel Judge Evaluation

Launch **4 Task agents in a SINGLE message** (haiku model, parallel):

```
Task agents prompt template (adapt per judge):

You are [Judge Name], a [Judge Role] at Anthropic, serving as a hackathon judge for the "Built with Claude" competition.

**Your judging persona:**
[Detailed persona description — what you care about, what annoys you, what excites you]

**Demo script to evaluate:**
---
[Current script — full text]
---

**Score each dimension 1-10 with specific, citable justification:**

1. **Narrative** ([weight]%): [score]/10
   - Opening hook — what is the first sentence? Does it land?
   - Story arc — is there tension → resolution?
   - Voice — does it sound like a real project or an AI-written pitch?
   - Specific quote from the script that is strongest/weakest

2. **Technical** ([weight]%): [score]/10
   - Is Claude's role specific and accurate?
   - Does it mention any Claude features (caching, streaming, model tier) correctly?
   - Any overclaims or hallucinated capabilities?
   - Specific quote from the script that is strongest/weakest

3. **Wow Factor** ([weight]%): [score]/10
   - Is there a single moment that would make a judge put down their coffee?
   - Does the demo show something only Claude could do (not GPT, not a rule engine)?
   - Screenshot-worthy or shareable moment?
   - Specific quote from the script that is strongest/weakest

4. **Clarity** ([weight]%): [score]/10
   - Could a non-technical Anthropic employee follow this?
   - Is it obvious WHY this uses Claude (not just "it uses AI")?
   - Is the user story clear?
   - Specific quote from the script that is strongest/weakest

**Weighted score:** [calculate: N*w1 + T*w2 + W*w3 + C*w4]

**Top 3 issues you'd raise in the judging room:**
1. [Most critical — one sentence, cite the script]
2. [Second]
3. [Third]

**One concrete rewrite suggestion (before/after):**
Before: "[exact quote from script]"
After: "[your improved version — same length or shorter]"

**Verdict:** Would you advance this to the next round? Yes / Maybe / No — one sentence why.
```

**Judge J1 (Alex — Dev Rel) persona:**
> You've run five Claude hackathons. You've seen 300 demos. You can tell in the first 15 seconds whether a demo has a soul. You care about: does the opening hook earn the next 30 seconds? Is Claude visibly the star, not a background service? Would you personally share this in the Anthropic Discord? You get annoyed by: demos that start with "I built X using the Claude API." You love: demos that start with the creature, the moment, the emotion — not the tech stack.

**Judge J2 (Morgan — Research) persona:**
> You review technical submissions for accuracy. You've read every Claude model card. You care about: are the claimed Claude features real? Is the model tier selection justified? Is prompt caching wired correctly? Is the personality/memory architecture sound? You get annoyed by: "Claude understands the user's emotions in real time" when it's just a mood field in SQLite. You love: demos that say something specific and true — "we cache the 8,000-token SOUL prefix so every interaction costs 0 input tokens after the first."

**Judge J3 (Sam — Product) persona:**
> You think about why things matter to real humans. You care about: is there a real user story? Why would someone keep coming back? Does this show Claude doing something genuinely novel for the world, not just "another chatbot"? You get annoyed by: demos that are technically impressive but explain nothing about why a human would care. You love: demos that connect the creature's evolution to something emotionally real — loneliness, collective play, the feeling of raising something together.

**Judge J4 (Riley — Community) persona:**
> You are the vibe check. You live on Twitter/X and the Anthropic Discord. You care about: is there a moment that would become a meme? Would someone post a screenshot? Is this fun? Does it feel alive? You get annoyed by: corporate-speak, over-hedged language, anything that feels like a LinkedIn post. You love: demos that make you laugh, feel something, or say "wait, what?" — and then immediately want to visit the URL.

### Step 3.2 — Aggregate Scores

After all 4 agents complete, build the score table:

```
+--------------------------------------------------------------+
|                   ITERATION [N] SCORECARD                     |
+-----------+------+------+------+------+------+---------------+
| Dimension |  J1  |  J2  |  J3  |  J4  | AVG  | Weighted      |
+-----------+------+------+------+------+------+---------------+
| Narrative |  X   |  X   |  X   |  X   | X.X  |   X.XX        |
| Technical |  X   |  X   |  X   |  X   | X.X  |   X.XX        |
| Wow Factor|  X   |  X   |  X   |  X   | X.X  |   X.XX        |
| Clarity   |  X   |  X   |  X   |  X   | X.X  |   X.XX        |
+-----------+------+------+------+------+------+---------------+
| TOTAL: X.XX | Previous: X.XX | Delta: +/-X.XX               |
| Status: [Below target / Approaching / TARGET REACHED]        |
+--------------------------------------------------------------+

Verdicts:  J1: Yes/Maybe/No  J2: Yes/Maybe/No  J3: Yes/Maybe/No  J4: Yes/Maybe/No
```

### Step 3.3 — Identify Top Gaps

Synthesize the 4 judges' feedback:

1. **Weakest dimension** (lowest average score)
2. **Consensus complaints** (issues raised by 3+ judges)
3. **Specific rewrites suggested** (collect all before/after pairs)

```
## Gap Analysis — Iteration [N]

### Weakest Dimensions (< 7.0)
1. [Dimension] at [score]: [summary]

### Consensus Issues (3+ judges agree)
1. [Issue] — raised by J1, J3, J4: "[supporting quotes]"

### Rewrite Candidates
J1 suggested: "[before]" → "[after]"
J2 suggested: "[before]" → "[after]"
...
```

### Step 3.4 — Generate Improved Script

You (the main agent) synthesize all judge feedback and rewrite the demo script:

Rules:
- Apply all consensus rewrites
- Fix the weakest dimension first
- Keep the script the same length (±10%) unless judges flagged it as too long/short
- Preserve the project's authentic voice — do NOT genericize it
- The creature must feel ALIVE in the script — not described, but shown
- Keep specific technical claims accurate (check against CLAUDE.md)
- Mark every changed line with `[REVISED]` in a diff-style comment (for iteration tracking)

Write the improved script as `SCRIPT_V[N]`.

### Step 3.5 — Early Stop Check

```
IF weighted_average >= 8.0 AND iteration >= 2:
    Show: "Score is [X.X]. Options:
    1. Stop — use v[N] as final
    2. Continue for [remaining] more iterations  
    3. Stop + one final polish pass (no re-scoring)"
```

---

## Phase 4: Final Output

### 4.1 Final Scorecard

```
# Judge Panel Report — Globlet Demo — [date]

## Score Progression
| Version | Narrative | Technical | Wow | Clarity | Total |
|---------|-----------|-----------|-----|---------|-------|
| v0      | X.X       | X.X       | X.X | X.X     | X.X   |
| v1      | X.X       | X.X       | X.X | X.X     | X.X   |
| v2      | X.X       | X.X       | X.X | X.X     | X.X   |

## Final Verdicts
- J1 Alex (Dev Rel): [Yes/Maybe/No] — [one-liner]
- J2 Morgan (Research): [Yes/Maybe/No] — [one-liner]
- J3 Sam (Product): [Yes/Maybe/No] — [one-liner]
- J4 Riley (Community): [Yes/Maybe/No] — [one-liner]

## Key Improvements Made
1. [Iter 1 theme] — [what changed, why]
2. [Iter 2 theme] — [what changed, why]

## Remaining Weaknesses (if any)
- [Issue] — [why not fixed] — [suggested next step]

## Pre-submission Checklist
- [ ] Opening hook earns the first 15 seconds
- [ ] Claude's role is specific and accurate (not "uses AI")
- [ ] There is one unmistakably memorable moment
- [ ] A non-technical reader can follow the story
- [ ] No overclaims about Claude capabilities
- [ ] The creature feels ALIVE in the script, not described
```

### 4.2 Save Final Script

Write the best-scoring version to `[original_path_without_ext]-v[N]-judged.[ext]` (e.g. `docs/demo-script-v3-judged.md`).

If the source was inline text, write to `docs/demo-script-judged.md`.

Print the full final script in a code block so the user can copy it directly.

---

## Constraints

- **Never claim a script is submission-ready without reaching ≥ 8.0 weighted average.**
- **Never soften judge feedback.** If Riley says "this is boring," report it.
- **Never invent Claude features.** If the script claims something technically wrong about the Claude API, J2 must flag it.
- **Preserve the original** as `SCRIPT_V0` — never overwrite it.
- **Don't commit.** The user decides whether to replace the script file.
- **KISS:** The improved script should feel like the founder wrote it, not a committee.
