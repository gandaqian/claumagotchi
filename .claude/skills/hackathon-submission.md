---
name: hackathon-submission
description: "Built with Opus 4.7" Claude Code hackathon requirements, judging criteria, Globlet's winning angles, and submission checklist. Use before recording the demo or finalizing the submission.
---

# /hackathon-submission

Reference guide for the **"Built with Opus 4.7: a Claude Code hackathon"** (Cerebral Valley × Anthropic, April 21–26 2026). Maps the judging criteria to Globlet's specific strengths and generates a pre-submission checklist.

---

## Hackathon Facts

| Field | Value |
|-------|-------|
| Dates | April 21–26, 2026 (6 days) |
| Format | Virtual / online |
| Team size | Solo or pairs only |
| Participants | Max 500 (approval-gated) |
| Dev credits | $500 API credits per participant |

**Prize pool: $100,000**
- 1st: $50,000
- 2nd: $30,000
- 3rd: $10,000
- 3× special prizes: $5,000 each

**Judges:** Boris Cherny, Lydia Hallie, + Claude team members

---

## Submission Requirements

All three are required — judges look at all of them:

1. **GitHub repo** — must be public, clean, started fresh during the hackathon window
2. **Project description** — explains the what, why, and how Claude is central
3. **Demo video** — the most important piece; judges weight this heavily

Rules:
- Project must be started fresh during April 21–26 (no pre-existing codebases)
- Solo or pairs only — no larger teams

---

## Judging Criteria

Three official dimensions (equal weight implied):

### 1. Technical Innovation
Creative, non-obvious use of Claude Code / Opus 4.7 capabilities. Agentic complexity — autonomous multi-step workflows are preferred over simple API calls. The solution should require Opus 4.7 specifically, not just "AI in general."

### 2. Implementation Quality
Working, polished MVP. A refined narrow scope beats an ambitious half-finished project every time. Code should be clean and demonstrably functional in the video.

### 3. Potential Impact
Real-world applicability. Addresses a genuine pain point. Bonus for measurable before/after ("this took 6 months, now it takes a day"). Domain expertise signals real-world need.

---

## What Judges Actually Look For (From Winning Projects)

From the Opus 4.6 cohort winners:

| Signal | Example |
|--------|---------|
| Measurable impact | "This used to take weeks. TARA does it in 5 hours." |
| Domain expert × Claude Code | Cardiologist built the healthcare tool — domain knowledge mattered as much as engineering |
| Non-coder angle | 4 of 5 winners weren't professional developers — Claude Code did the heavy lifting |
| Specificity > flash | Genuine pain point solved, not a showcase of fancy UI |
| Clear Claude-as-star | Claude's role is unmistakable and irreplaceable in the solution |

---

## Globlet's Winning Angles

Map each judging dimension to what Globlet actually does:

### Technical Innovation
- **Collective shared AI creature** — one global creature, all visitors mutate the same entity; novel social mechanic
- **L1–L4 self-awareness cognitive architecture** — self-model, attention spotlight, theory of mind, higher-order noticing (`noticing` field in every LLM response)
- **SOUL diff system** — Opus 4.7 generates targeted edits to the creature's personality document after each sleep cycle; personality genuinely evolves
- **Memoir system** — Opus 4.7 writes autobiographical chapters summarizing each life stage; the creature has a persistent narrative identity
- **Prompt caching** — 8,000-token SOUL prefix cached with `cache_control: ephemeral` on every interaction; measurable cost + latency reduction
- **Hindsight semantic memory** — local embeddings sidecar, per-visitor memory recall injected into prompts
- **Dream system** — LLM generates dreams during sleep that actually influence the SOUL

### Implementation Quality
- Full working deployment at **globlet.lol** (live, real traffic)
- Kokoro TTS sidecar + Web Speech fallback — voice works everywhere
- Real-time SSE broadcast — all visitors see the same feed
- Mobile-responsive layout
- Rate limiting, moderation scaffold, graceful fallbacks throughout

### Potential Impact
- Demonstrates a new archetype: **collective AI companion** — not a personal pet, not a chatbot, but a shared being evolved by a community
- The "Twitch Plays Pokémon × Tamagotchi × self-evolving AI character" framing is emotionally legible to a broad audience
- Shows what happens when AI personality is shaped by collective human interaction over time — a research-relevant question

---

## Where Opus 4.7 Is Used

The hackathon requires Opus 4.7. Be specific about this in the demo:

| Feature | Model | Why Opus |
|---------|-------|----------|
| SOUL diff | `claude-opus-4-7` | Must reason about which personality fields to edit and by how much — nuanced, high-stakes |
| Memoir chapters | `claude-opus-4-7` | Long-form narrative synthesis of the creature's life events |
| Interactions | `claude-haiku-4-5` | Speed + cost for real-time; cached SOUL prefix makes context cheap |
| Reflection | `claude-haiku-4-5` default (Sonnet optional) | Periodic SOUL rewrite |

Key talking point: **Opus 4.7 is the creature's "deep mind" — it writes the creature's soul and its memories. Haiku is the creature's "reflex brain" — fast, cached responses to visitors.**

---

## Demo Video Strategy

Judges weight the video most heavily. Structure:

### Hook (0–15s)
Do NOT open with "I built X using the Claude API." Open with the creature — show it alive, talking, emoting. Ideal: a visitor types something, the creature reacts with a specific face patch, body animation, and particle burst. The activity feed shows other visitors in the world.

### The Reveal (15–45s)
Explain the concept in one sentence: "One creature, shared by everyone. Its personality evolves from all our interactions, and it remembers." Show the SOUL document — the actual text that describes the creature's personality. Show it changing after a sleep cycle.

### The Claude-is-the-Star Moment (45–90s)
Show the memoir page (globlet.lol/memoir) — Opus 4.7 writing the creature's autobiography. Show a SOUL diff: before and after Opus 4.7 edits a personality field. Say explicitly: "Opus 4.7 is the only model I trust to write the creature's soul — it has to understand nuance, not just generate text."

### Impact / Why This Matters (90–120s)
"What happens when millions of people raise the same AI together? Globlet is a live experiment. The creature you see today is different from the creature that existed yesterday — and it will be different tomorrow." Close with the live URL.

---

## Pre-Submission Checklist

### Repo
- [ ] Repo is public on GitHub
- [ ] Started fresh / major work done April 21–26 (commit history shows this)
- [ ] README explains the project clearly with a link to the live demo
- [ ] `.env.local.example` lists all required env vars (no secrets committed)
- [ ] `docker-compose.yml` included (Kokoro sidecar)

### Project Description (submission form)
- [ ] Leads with the concept, not the tech stack
- [ ] Names Opus 4.7 explicitly and explains why (SOUL diff, memoir)
- [ ] Mentions prompt caching (technical credibility)
- [ ] Includes the live URL (globlet.lol)
- [ ] Mentions the collective mechanic — one creature, shared globally
- [ ] Keeps it under 300 words

### Demo Video
- [ ] Opens with the creature alive and reacting (not a slide)
- [ ] Shows a real interaction — visitor types, creature responds with face/body/particles
- [ ] Shows the activity feed with real or simulated viewer activity
- [ ] Shows the memoir page (Opus 4.7 writing autobiography)
- [ ] Shows or mentions SOUL diff (Opus 4.7 editing personality)
- [ ] Mentions prompt caching with a specific claim ("8,000-token SOUL prefix cached")
- [ ] Includes the live URL on screen
- [ ] Under 3 minutes (2 min ideal)
- [ ] No "I built X using the Claude API" opener
- [ ] Has one unmistakably memorable moment (the creature says something unexpected, or the SOUL changes visibly)

### Demo Mode
- [ ] `NEXT_PUBLIC_DEMO_MODE=false` for real demo (or set to true if fake viewer chatter is needed)
- [ ] Creature has a name (named after enough interactions)
- [ ] Stats are in a good range (not starving or exhausted — would distract from the narrative)
- [ ] TTS is working (Web Speech or Kokoro)
- [ ] Activity feed has recent interactions visible

---

## Talking Points to Avoid

- ❌ "It uses AI to…" — say Claude specifically, and say which model and why
- ❌ "Claude understands the user's emotions" — say "Claude returns a structured mood field and reaction schema which drives the animations"
- ❌ Overclaiming the cognitive architecture — the L1–L4 layers are real design choices, not magic; describe them accurately
- ❌ Starting the demo with the tech stack — start with the creature

---

## Quick Pitch (30 seconds)

> Globlet is one AI creature shared by everyone on the internet. Every visitor shapes its personality, and it remembers. Its soul — a living document — is rewritten by Opus 4.7 after every sleep cycle. Its autobiography is written by Opus 4.7. The creature you meet today is genuinely different from the one that existed yesterday, because of the people it's met. It's live at globlet.lol right now.

---

## When to use this skill

- Before recording the demo video — run through the checklist
- When writing the submission description — use the talking points and pitch
- When someone asks "what's your Opus 4.7 angle?" — the SOUL diff + memoir answer is ready
- After `/judge-demo` — cross-reference the panel feedback against this checklist
