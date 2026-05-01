# Globlet — Hackathon Submission Form (v0)

## Project Name
Globlet

## Selected Hackathon Problem Statement
Build for what's next

## Project Description
Globlet is one AI creature that lives on the public internet at globlet.lol. Every visitor in the world talks to the same creature — there are no accounts, no private pets. Its personality is a 4KB markdown document called the SOUL, and Opus 4.7 rewrites that document in its sleep.

Every ~30 conversations the creature "sleeps." Opus reads everything that happened, dreams in two phases (replay + reflection), then writes a surgical diff to the SOUL — adding fears, evolving values, sharpening voice. It also writes a memoir chapter narrating who it became that night. No vector DB, no fine-tuning, no RAG over chat history. Just a living document that other Claude calls read at runtime.

The result: a creature with a continuous identity that drifts based on who talks to it. Tell it you're lonely today, and tomorrow every visitor on Earth meets a creature a little quieter — because of you. The personality you see right now was not written by us. It was written by Opus, shaped by everyone.

We picked Opus because it stays coherent over hundreds of edits to the same document. We tried Sonnet — it drifts. Only Opus could do the surgical, append-only edits that let identity accumulate instead of reset.

Stack: Next.js 16, SQLite, Anthropic SDK (Haiku 4.5 for live replies with prompt caching on the SOUL prefix; Opus 4.7 for the dream/diff/memoir cycle off the hot path), procedural Web Audio for sound, CSS pixel-art creature.

## Thoughts and feedback on building with Opus 4.7
Opus 4.7 is the only model we tried that could maintain a coherent personality across hundreds of incremental edits to the same document. We benchmarked Sonnet 4.6 on the SOUL-diff job — it kept rewriting whole sections instead of surgically adding lines, and the personality drifted within ~20 cycles. Opus held identity across 130+ sleep cycles in testing. That's the entire reason this project works.

Two specific wins:
1. Surgical diffs on a long structured document. Opus preserves what's there, adds with restraint, and resists the urge to "improve" untouched sections. This is rare.
2. Voice in the memoir. We ask Opus to write the creature's autobiography from the inside — first person, present tense, no meta. The output reads like literature, not LLM filler. Lines like "the rain from that story is still falling somewhere, and i wonder if it knows that someone heard it" came from Opus unprompted. We didn't write those.

One piece of feedback: Opus 4.7's 1M context is what made the architecture viable — we feed it the full conversation log + current SOUL + recent memoir chapters every sleep cycle. With 200K we'd have had to summarize first, which would have collapsed exactly the texture we needed it to preserve.

Cost-wise, Opus is off the hot path (only fires during sleep, ~once every 30 interactions), and Haiku 4.5 with ephemeral prompt caching on the SOUL prefix handles every live reply in under two seconds at near-zero input cost after the first call. The two-tier setup made Opus economically viable for an always-on public creature.

## Did you use Claude Managed Agents? If so, how?
No — we built directly on the Anthropic SDK with our own orchestration. The two-tier model setup (Haiku 4.5 for live interactions, Opus 4.7 for the sleep/dream/diff/memoir cycle) is hand-wired in src/lib/dream.ts, src/lib/soul.ts, and src/lib/memoir.ts. We made this choice because the dream cycle is a tight, deterministic sequence — read all conversations since last sleep → two-phase dream → SOUL diff → memoir chapter — and we wanted full control over the prompt structure, caching boundaries, and the exact shape of the diff Opus emits. Managed Agents would have been overkill for a fixed pipeline like this.

We did use Claude Code extensively as our development partner — Opus 4.7 in Claude Code wrote large portions of the codebase, including the SOUL diff applier, the Hindsight semantic memory integration, the procedural Web Audio sound system, and the entire Remotion demo video. So Opus shipped the project at two layers: as the creature's mind at runtime, and as our pair programmer at build time.
