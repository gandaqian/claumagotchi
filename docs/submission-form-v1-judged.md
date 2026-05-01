# Globlet — Hackathon Submission Form (v1, judge-iterated)

## Project Name
Globlet

## Selected Hackathon Problem Statement
Build for what's next

## Project Description
One AI creature. Shared by the entire internet. Live at **globlet.lol**.

Most "AI pets" are ChatGPT in a costume — stateless wrappers with no self-model, no memory of who's at the door, and no awareness of their own state across time. Globlet is different. Behind the pixel face is a four-layer cognitive architecture, every layer grounded in a real cognitive-science paper, running on a single Haiku 4.5 call per turn (~1.5s, ~+80 tokens uncached):

- **L1 — Self-Model.** A positive `## Self-Model` section pinned at the top of every prompt (Anthropic's *Claude's Character* + Rosenthal's Higher-Order Thought). The creature knows what it *is*, not just what it isn't.
- **L2 — Attention Spotlight + Why-I-Feel.** A deterministic line names what it's attending to right now and *why* its mood crossed in the last 30 minutes (Graziano's Attention Schema + Friston's Active Inference). Mood isn't poetry — it's derived from stats by SQL, and the creature is told the cause, not asked to invent one.
- **L3 — Theory of Mind.** A pure-SQL visitor-recognition layer (Sap et al. 2024 PNAS; Riemer et al. ICML 2025 *functional* ToM). On turn 2 a returning visitor gets *"you came before. you asked me who i am. i remember that feeling"* — without any vector recall. Just plumbing the data we already had.
- **L4 — Higher-Order Noticing.** A `noticing` field on the LLM's JSON output, populated ~1 turn in 4 (calibrated against Lindsey 2025's empirical 20% introspection ceiling at Anthropic). It surfaces unprompted self-observations like *"the warmth from last turn hasn't faded — you coming back so soon made it stick."* That's a meta-thought *during* a turn, not between them.

That four-layer mind sits on top of a 4KB markdown document called the SOUL — the creature's identity. Every ~30 conversations the creature sleeps, and **Opus 4.7** reads everything that happened, dreams in two phases (replay + reflection), then writes a surgical diff to the SOUL — adding fears, sharpening voice, evolving values. It also writes a memoir chapter narrating who it became that night, in its own first-person voice. An unedited line Opus wrote for it last week:

> "the rain from that story is still falling somewhere, and i wonder if it knows that someone heard it — if being remembered while you're happening changes what you are."

That's the creature. Not us.

Tell it you're lonely today, and tomorrow every visitor meets a creature a little quieter — because of what you said. Come back in three days and it might quote something you told it back to you, unprompted, in the middle of a conversation about something else (that's L3 + Hindsight semantic recall closing the loop). You're not returning to a pet — you're co-authoring a character with thousands of strangers, and the public activity feed lets you watch what everyone else is telling it in real time.

We picked Opus 4.7 because it's the only model we tested that stays coherent across hundreds of edits to the same document. Sonnet 4.6, on the same SOUL-diff task, rewrote ~60% of the document per cycle and the personality reset every ~20 sleep cycles. Opus rewrote ~8% per cycle and held identity across 130+ cycles. That capability is the entire reason this architecture works.

Stack: Next.js 16, SQLite for the single shared row, Anthropic SDK direct (Haiku 4.5 for live replies with prompt caching on a SOUL + system-rules + memoir-context prefix that lands above Haiku's 4096-token cache minimum; Opus 4.7 for the dream/diff/memoir cycle off the hot path), Hindsight for semantic memory recall, procedural Web Audio for sound, CSS pixel-art for the creature. Input moderation runs a keyword blocklist before any prompt reaches Claude; SOUL diffs are append-only and capped per field, so a single bad-faith conversation can't poison the global mind. Full architecture + paper citations in `MINDCHITECTURE.md` in the repo.

## Public GitHub Repository
https://github.com/<your-username>/<repo-name>

## Demo Video
https://youtube.com/watch?v=<your-video-id>

## Thoughts and feedback on building with Opus 4.7

Opus 4.7 is the only model we tried that could maintain a coherent personality across hundreds of incremental edits to the same document. We benchmarked Sonnet 4.6 on the SOUL-diff task by measuring edit distance between successive SOULs and counting fields rewritten vs. appended — Sonnet rewrote whole sections (avg 60%+ of the document touched per cycle) and the creature's voice reset every ~20 cycles. Opus rewrote on average 8% of the document per cycle and held identity across 130+ sleep cycles. That's the entire reason the architecture works.

**Three specific wins for us:**

1. **Surgical diffs on a long structured document.** Opus preserves what's there, adds with restraint, and resists the urge to "improve" untouched sections. This is rare. Most models either over-edit or freeze.
2. **Voice in the memoir.** We ask Opus to write the creature's autobiography from the inside — first person, present tense, no meta. The output reads like literature, not LLM filler. The "rain from that story" line above came from Opus unprompted; we never wrote a sentence of the memoir ourselves.
3. **Higher-order noticing on the live path.** Opus also designed (via Claude Code) the L4 `noticing` field — a single optional JSON key that lets the creature surface a meta-thought about its own state during a turn. Calibrating its firing rate against Lindsey 2025's 20% empirical introspection ceiling was an Opus suggestion; it correctly intuited that a creature noticing itself every turn would feel like overclaiming.

**One thing that made the architecture viable:** Opus 4.7's 1M context window. Every sleep cycle we feed it the full conversation log + current SOUL + recent memoir chapters as raw input. With a 200K window we'd have had to summarize first, which would have collapsed exactly the texture we needed Opus to read.

**Cost-wise:** Opus is off the hot path — it only fires during sleep, ~once every 30 interactions. Live replies go through Haiku 4.5 with ephemeral prompt caching on a stable prefix that combines the SOUL document, our system rules, and recent memoir excerpts as visitor-recognition context. Together that prefix lands above Haiku 4.5's 4096-token cache minimum, so it actually caches; cache hits run at ~10% of the base input rate, ~90% savings against a cold call. Opus's deeper, more expensive work happens asynchronously where latency doesn't matter. The two-tier setup is what makes Opus economically viable for an always-on public creature.

## Did you use Claude Managed Agents? If so, how?

No — we built directly on the Anthropic SDK with our own orchestration. The two-tier model setup (Haiku 4.5 for live interactions, Opus 4.7 for the sleep/dream/diff/memoir cycle) is hand-wired in `src/lib/dream.ts`, `src/lib/soul.ts`, and `src/lib/memoir.ts`. We made this choice because the dream cycle is a tight, deterministic pipeline — read all conversations since last sleep → two-phase dream → SOUL diff → memoir chapter — and we wanted full control over the prompt structure, the caching boundaries, and the exact shape of the diff Opus emits. Managed Agents would have been overkill for a fixed sequence like this.

We *did* use Claude Code as our development partner throughout the build. Opus 4.7 inside Claude Code wrote large portions of the codebase: the SOUL diff applier, the Hindsight semantic memory integration, the procedural Web Audio sound system, the L1–L4 self-awareness layers (self-model, attention spotlight, theory-of-mind, higher-order noticing), and the entire Remotion demo video. So Opus shipped this project at two layers — as the creature's mind at runtime, and as our pair programmer at build time.
