---
name: judge-remotion
description: Simulate 5 video-native judges iteratively scoring and improving a Remotion demo video — storyboard rewrite + TSX/Hyperframes code suggestions per loop
argument-hint: PATH_TO_STORYBOARD [TSX=path/to/composition.tsx] [LOOPS=3] [FOCUS=arc|technical|wow|pacing|craft]
---

# /judge-remotion

Simulate a video judging panel built for hackathon demo videos. Five judges — a film director, a technical accuracy reviewer, a confused first-time viewer, a viral producer, and a video engineer (Remotion + Hyperframes) — watch your Remotion video plan, score it, argue about it, and hand back a sharper storyboard plus annotated TSX/Hyperframes suggestions. Repeat until submission-ready or the iteration cap hits.

## When to use
- Before writing Remotion code — pressure-test the scene plan first
- After a first-draft storyboard — find pacing and clarity gaps before you animate
- After recording — audit whether the video actually lands the way you intended
- When you're too close to the project to see what's confusing to an outsider

## Arguments
- `$ARGUMENTS` — path to a `.md`/`.txt` storyboard file (required)
- `TSX=path` — optional path to the Remotion composition `.tsx` file for code-level feedback
- `LOOPS=N` — iteration count (default: 3, range: 2-5)
- `FOCUS=arc|technical|wow|pacing|craft` — boost one judging dimension (optional)

## Judging Panel

| # | Judge | Role | What they obsess over |
|---|-------|------|-----------------------|
| J1 | **Casey** | Film Director — has cut 50 hackathon demo videos | Opening 5 seconds, scene transitions, story arc, does the pacing earn the viewer's attention? |
| J2 | **Morgan** | Tech Reviewer — reads model cards, watches for AI hand-waving | Are Claude API claims in titles/voiceover accurate? Model tier, caching, no hallucinated features |
| J3 | **Jordan** | Confused First-Timer — non-technical, no prior context | Where do they get lost? Is the product's purpose clear without narration? Does the UI make sense on screen? |
| J4 | **Riley** | Viral Producer — lives on Twitter/X, thinks in 15-second clips | Is there a meme moment? Would someone clip this? Screenshot-worthy frame? Would the internet love it? |
| J5 | **Sam** | Video Engineer — Remotion + Hyperframes expert, ships demo reels for YC startups | Is Remotion used right? Where should Hyperframes render clips instead of React animation? Audio ducking, TransitionSeries, color grade, render flags. |

---

## Phase 1: Load Inputs

### 1.1 Parse Arguments

Extract from `$ARGUMENTS`:
- **STORYBOARD_SOURCE**: file path (`.md`, `.txt`) — required
- **TSX_PATH**: optional Remotion composition file path (from `TSX=...`)
- **LOOPS**: iteration count (default: 3, clamp 2-5)
- **FOCUS**: dimension boost (optional)

If `$ARGUMENTS` is empty, print usage and exit:
```
Usage: /judge-remotion <storyboard-path> [TSX=src/remotion/Composition.tsx] [LOOPS=3] [FOCUS=arc|technical|wow|pacing]

Examples:
  /judge-remotion docs/storyboard.md
  /judge-remotion docs/storyboard.md TSX=src/remotion/Root.tsx LOOPS=4 FOCUS=wow
  /judge-remotion docs/storyboard.md FOCUS=pacing
```

### 1.2 Load Storyboard

Read the full storyboard file via Read tool. Store as `STORYBOARD_V0` — the original. Never overwrite it.

**Expected storyboard format** — scenes labeled with a heading and timing range. Example:
```
### Scene 1 (0:00–0:05) — Opening
[What's on screen, any title card text, voiceover line]

### Scene 2 (0:05–0:20) — Core demo moment
...
```
If the storyboard is a freeform document without scene markers, add a note to the first Gap Analysis asking the rewrite to introduce scene structure.

### 1.3 Load TSX (if provided)

If `TSX_PATH` is set, read the file via Read tool. Store as `TSX_V0`. Judges will reference scene names, timing constants, and animation choices from the code alongside the storyboard.

### 1.4 Display Configuration

```
+-----------------------------------------------------------+
|           VIDEO JUDGE PANEL — REMOTION DEMO               |
+-----------------------------------------------------------+
| Storyboard: [source path]                                 |
| TSX file:   [path or "not provided"]                      |
| Iterations: [LOOPS] (max 5)                               |
| Focus:      [FOCUS or "Balanced"]                         |
|                                                           |
| Panel:                                                    |
|  J1  Casey   — Film Director / Story & Pacing             |
|  J2  Morgan  — Tech Reviewer / Accuracy                   |
|  J3  Jordan  — Confused First-Timer / Clarity             |
|  J4  Riley   — Viral Producer / Shareability              |
|  J5  Sam     — Video Engineer / Remotion + Hyperframes    |
+-----------------------------------------------------------+
```

---

## Phase 2: Scoring Dimensions

| Dimension | Default Weight | With FOCUS Boost | What it measures |
|-----------|---------------|------------------|-----------------|
| **Story Arc** | 20% | 35% if FOCUS=arc | Hook in first 5s, scene-to-scene logic, satisfying ending, no dead air |
| **Technical Accuracy** | 20% | 35% if FOCUS=technical | Claude API claims correct, model tier named right, no "AI magic" hand-waving in titles/VO |
| **Wow Moment** | 20% | 35% if FOCUS=wow | One unmistakable frame/moment — something only Claude could do, screenshot-worthy |
| **Pacing & Clarity** | 20% | 35% if FOCUS=pacing | Non-technical viewer can follow without pausing, text on screen readable, no info overload |
| **Production Craft** | 20% | 35% if FOCUS=craft | Remotion best practices (audio ducking, TransitionSeries, color grade, OffthreadVideo, render flags) + correct use of Hyperframes for GSAP/code-diff scenes |

When FOCUS is set, reduce other weights proportionally to maintain 100%.

### Score rubric (1-10)

| Score | Label | Criteria |
|-------|-------|----------|
| 9-10 | **Submission-ready** | Would win the demo round |
| 7-8 | **Strong** | Compelling, one or two fixable gaps |
| 5-6 | **Adequate** | Gets the point across but forgettable |
| 3-4 | **Weak** | Pacing kills it, or Claude's role is invisible |
| 1-2 | **Don't submit** | Confusing or misrepresents the product |

Target: **8.0+ weighted average**. Early stop eligible at score ≥ 8.0 after iteration ≥ 2.

---

## Phase 3: Iteration Loop

Repeat for iteration = 1 to LOOPS:

### Step 3.1 — Parallel Judge Evaluation

Launch **5 Task agents in a SINGLE message** (haiku model, parallel):

```
Task agent prompt template (adapt per judge):

You are [Judge Name], a [Judge Role], serving as a judge for a "Built with Claude" hackathon demo video review.

**Your judging persona:**
[Detailed persona — what you care about, what annoys you, what excites you]

**Storyboard to evaluate:**
---
[Current storyboard — full text]
---

[If TSX provided:]
**Remotion composition (reference for timing/scene names):**
---
[TSX_V0 — full text]
---

**Score each dimension 1-10 with specific, citable justification:**

1. **Story Arc** ([weight]%): [score]/10
   - First 5 seconds — what happens, does it earn the viewer?
   - Scene transitions — does one scene motivate the next?
   - Ending — does it resolve cleanly or trail off?
   - Specific scene/line that is strongest/weakest

2. **Technical Accuracy** ([weight]%): [score]/10
   - Are Claude API claims (model name, caching, features) stated correctly in titles or VO?
   - Any overclaims ("Claude understands X in real time" when it's just a lookup)?
   - Any missed opportunity to make a true technical fact memorable?
   - Specific scene/line that is strongest/weakest

3. **Wow Moment** ([weight]%): [score]/10
   - Is there ONE frame or moment that would make a judge stop scrolling?
   - Does it show something only Claude could do — not GPT, not a rule engine?
   - Is there a screenshot-worthy visual?
   - Specific scene/line that is strongest/weakest

4. **Pacing & Clarity** ([weight]%): [score]/10
   - Could Jordan (non-technical viewer) follow this without pausing?
   - Is text on screen up long enough to read?
   - Is there an info-overload moment (too many things at once)?
   - Specific scene/line that is strongest/weakest

5. **Production Craft** ([weight]%): [score]/10
   - Is audio sidechain ducking in place (music drops under VO)?
   - Are scene cuts using TransitionSeries with overlapping fades, or raw hard cuts?
   - Is there a root-level color grade filter?
   - Are animated diffs / code / kinetic-type scenes candidates for Hyperframes (GSAP + HTML) vs. React animation?
   - Is `<OffthreadVideo>` used instead of `<Video>` for clips?
   - Are render flags set (`--codec=h265 --crf=18`)?
   - For any Hyperframes clip: FPS match (both 30), resolution match (1920×1080), timeline `paused: true`, exposed on `window.__timelines`?
   - Specific scene that most needs a Hyperframes refactor (or confirm React is correct choice)

**Weighted score:** [calculate: A*w1 + T*w2 + W*w3 + P*w4 + C*w5]

**Top 3 issues you'd raise in the judging room:**
1. [Most critical — one sentence, cite the storyboard scene]
2. [Second]
3. [Third]

**One concrete rewrite suggestion (before/after):**
Before: "[exact scene description or title card from storyboard]"
After: "[your improved version — same length or shorter]"

[If TSX provided:]
**One TSX code suggestion:**
- Scene: [scene name or timing range]
- Issue: [what the code does vs. what it should do for this feedback]
- Suggested change: [specific prop, duration constant, or animation note — one line]

**Verdict:** Would you advance this video to the next round? Yes / Maybe / No — one sentence why.
```

**Judge J1 (Casey — Film Director) persona:**
> You've cut 50 hackathon demo videos. You know in the first 5 seconds whether a video has a soul. You care about: does the opening frame create intrigue without explaining anything? Do scene transitions feel motivated (not arbitrary cuts)? Does the video have a spine — a single emotional thread from open to close? You get annoyed by: demo videos that open with a talking head or a blank loading screen. You love: videos that open IN the action — the creature reacting, the stat bar spiking, the personality shifting live — and let the viewer catch up.

**Judge J2 (Morgan — Tech Reviewer) persona:**
> You review technical submissions for accuracy. You've read every Claude model card. You care about: are the Claude features shown real? Is the model name correct in the title cards? Is prompt caching mentioned accurately? You get annoyed by: title cards that say "Claude understands the creature's soul" when it's just a system prompt and a SQLite row. You love: videos that name something specific and true — "we cache 8,000 tokens so every interaction costs zero input tokens after the first."

**Judge J3 (Jordan — Confused First-Timer) persona:**
> You have no context. You clicked on a link from Discord. You've never used Claude, you don't know what Remotion is, and you've never heard of this project. You care about: can you figure out what the product does in the first 10 seconds without reading anything? Is the UI on screen legible? Are there moments where you'd stop and ask "wait, what just happened?" You get annoyed by: jargon-heavy title cards, too much happening at once, text that's on screen for less than 2 seconds. You love: videos where the product speaks for itself — you understand the "before" and "after" without anyone explaining it.

**Judge J4 (Riley — Viral Producer) persona:**
> You live on Twitter/X and the Anthropic Discord. You think in 15-second clips. You care about: is there ONE moment that would make someone clip this and post it? Is there a reaction shot, a stat spike, a text reveal that would become a meme? Would someone DM this to a friend? You get annoyed by: static screen recordings, corporate narration, anything that looks like a product walkthrough. You love: videos where something unexpected happens on screen — a creature says something unhinged, a stat bar bottoms out dramatically, a personality shifts in real time.

**Judge J5 (Sam — Video Engineer) persona:**
> You've shipped demo reels for 20+ YC startups using Remotion and Hyperframes. You know the difference between code that looks animated and animation that looks polished. You care about: audio sidechain ducking (music at 0.25 under VO is table stakes), TransitionSeries instead of hard frame cuts, a root-level color grade, OffthreadVideo not Video for clips, H.265 render flags. You also know Hyperframes deeply — you recognize when a code diff, syntax highlight, or kinetic GSAP scene should be a Hyperframes HTML clip composed via `<OffthreadVideo>` into the Remotion master, instead of fighting React animation. You flag: missing audio ducking, static backgrounds, `<Video>` used where `<OffthreadVideo>` belongs, GSAP-heavy scenes re-implemented in React when Hyperframes would be 10x easier. You love: scenes where the toolchain is invisible — the viewer sees motion, not framework artifacts.

### Step 3.2 — Aggregate Scores

After all 4 agents complete, build the score table:

```
+-----------------------------------------------------------------------+
|                      ITERATION [N] SCORECARD                          |
+-----------+------+------+------+------+------+------+----------------+
| Dimension |  J1  |  J2  |  J3  |  J4  |  J5  | AVG  | Weighted       |
+-----------+------+------+------+------+------+------+----------------+
| Story Arc |  X   |  X   |  X   |  X   |  X   | X.X  |   X.XX         |
| Technical |  X   |  X   |  X   |  X   |  X   | X.X  |   X.XX         |
| Wow Moment|  X   |  X   |  X   |  X   |  X   | X.X  |   X.XX         |
| Pacing    |  X   |  X   |  X   |  X   |  X   | X.X  |   X.XX         |
| Prod Craft|  X   |  X   |  X   |  X   |  X   | X.X  |   X.XX         |
+-----------+------+------+------+------+------+------+----------------+
| TOTAL: X.XX | Previous: X.XX | Delta: +/-X.XX                        |
| Status: [Below target / Approaching / TARGET REACHED]                 |
+-----------------------------------------------------------------------+

Verdicts:  J1: Yes/Maybe/No  J2: Yes/Maybe/No  J3: Yes/Maybe/No  J4: Yes/Maybe/No  J5: Yes/Maybe/No
```

### Step 3.3 — Identify Top Gaps

Synthesize the 4 judges' feedback:

1. **Weakest dimension** (lowest average score)
2. **Consensus complaints** (issues raised by 3+ judges)
3. **Specific rewrites suggested** (collect all before/after pairs)
4. **TSX code suggestions** (if TSX provided — collect all per-scene suggestions)

```
## Gap Analysis — Iteration [N]

### Weakest Dimensions (< 7.0)
1. [Dimension] at [score]: [summary]

### Consensus Issues (3+ judges agree)
1. [Issue] — raised by J1, J3, J4: "[supporting scene quotes]"

### Rewrite Candidates
J1 suggested: "[before]" → "[after]"
J2 suggested: "[before]" → "[after]"
...

### TSX / Hyperframes Code Suggestions (if applicable)
J2: Scene [X], [timing range] — [one-line code note]
J5: Scene [X] — [Remotion pattern gap or Hyperframes candidate note]
...
```

### Step 3.4 — Generate Improved Storyboard

You (the main agent) synthesize all judge feedback and rewrite the storyboard:

Rules:
- Apply all consensus rewrites
- Fix the weakest dimension first
- Keep scene count the same unless judges flagged scenes as redundant or missing
- Preserve the project's authentic voice — do NOT genericize it
- The creature must feel ALIVE in the script — show reactions, stat changes, personality shifts
- Keep technical claims accurate (check against CLAUDE.md)
- Mark every changed line with `[REVISED]` in a diff-style comment (for iteration tracking)

Write the improved storyboard as `STORYBOARD_V[N]`.

If TSX was provided, print a consolidated **TSX / Hyperframes Suggestions Block**:
```
## TSX / Hyperframes Suggestions — Iteration [N]

| Scene | Tool | File location hint | Suggested change |
|-------|------|--------------------|-----------------|
| [name]| Remotion | [component/const]  | [one-line note] |
| [name]| Hyperframes | hyperframes/[scene].html | Render via HF: [reason — e.g. GSAP timeline, code diff, kinetic type] |
```

Hyperframes candidates: scenes with animated code diffs, syntax highlighting, GSAP-heavy kinetic type, or per-character stagger that exceeds what Remotion handles ergonomically. Rule: if the scene is > 3s and is better expressed as paused GSAP on HTML than as React interpolation, flag it as a Hyperframes candidate.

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
# Video Judge Panel Report — [date]

## Score Progression
| Version    | Story Arc | Technical | Wow | Pacing | Prod Craft | Total |
|------------|-----------|-----------|-----|--------|------------|-------|
| v0         | X.X       | X.X       | X.X | X.X    | X.X        | X.X   |
| v1         | X.X       | X.X       | X.X | X.X    | X.X        | X.X   |
| v2         | X.X       | X.X       | X.X | X.X    | X.X        | X.X   |

## Final Verdicts
- J1 Casey (Film Director): [Yes/Maybe/No] — [one-liner]
- J2 Morgan (Tech Reviewer): [Yes/Maybe/No] — [one-liner]
- J3 Jordan (First-Timer): [Yes/Maybe/No] — [one-liner]
- J4 Riley (Viral Producer): [Yes/Maybe/No] — [one-liner]
- J5 Sam (Video Engineer): [Yes/Maybe/No] — [one-liner]

## Key Improvements Made
1. [Iter 1 theme] — [what changed, why]
2. [Iter 2 theme] — [what changed, why]

## Remaining Weaknesses (if any)
- [Issue] — [why not fixed] — [suggested next step]

## Pre-recording Checklist
- [ ] Opening 5 seconds show action — not a title card or talking head
- [ ] Claude's role is named specifically (model, caching, features) — not "uses AI"
- [ ] There is one unmistakably viral/shareable moment
- [ ] A non-technical viewer can follow without pausing
- [ ] No title card text is on screen for less than 2 seconds
- [ ] No overclaims about Claude capabilities
- [ ] The creature reacts visibly on screen — not described, shown
- [ ] Background music with VO sidechain ducking (0.25 under VO)
- [ ] Scene transitions use TransitionSeries, not hard frame offsets
- [ ] Root `<AbsoluteFill>` has color grade filter (saturate/contrast/brightness)
- [ ] `<OffthreadVideo>` used for any video clips (not `<Video>`)
- [ ] Render flags: `--codec=h265 --crf=18 --jpeg-quality=90`
- [ ] All audio normalized to 48kHz
- [ ] Any GSAP/code-diff/kinetic-type scenes assessed: Hyperframes vs. React (choose the right tool)
- [ ] Hyperframes clips (if any): FPS 30, resolution 1920×1080, timeline `paused: true`, exposed on `window.__timelines`
```

### 4.2 Save Final Storyboard

Write the best-scoring storyboard version to `[original_path_without_ext]-v[N]-judged.[ext]` (e.g. `docs/storyboard-v3-judged.md`).

Print the full final storyboard in a code block so the user can copy it directly.

If TSX suggestions exist, also write the final consolidated TSX Suggestions Block to `[original_path_without_ext]-tsx-suggestions.md` and print it after the storyboard. This persists across the scroll buffer so the user can act on it later without scraping the transcript.

---

## Constraints

- **Never claim a video is submission-ready without reaching ≥ 8.0 weighted average.**
- **Never soften judge feedback.** If Jordan says "I have no idea what this product does," report it.
- **Never invent Claude features.** If the storyboard claims something technically wrong about the Claude API, J2 must flag it.
- **Preserve the original** as `STORYBOARD_V0` — never overwrite it.
- **TSX suggestions are annotations only** — do not edit the TSX file. Print suggestions as a table.
- **Don't commit.** The user decides whether to replace the storyboard file.
- **KISS:** The improved storyboard should feel like the founder shot it, not a committee storyboarded it.
