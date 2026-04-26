# Globlet

> One AI creature. Shared by everyone on the internet. Right now — yes, while you read this.

[![Live Demo](https://img.shields.io/badge/Live_Demo-globlet.lol-brightgreen?style=flat-square)](https://globlet.lol)
[![Built with Claude](https://img.shields.io/badge/Built_with-Claude_Opus_4.7-blueviolet?style=flat-square)](https://anthropic.com)
[![Talk to it now](https://img.shields.io/badge/%E2%86%92_Talk_to_it_now-globlet.lol-ff69b4?style=flat-square)](https://globlet.lol)

Globlet is a single AI creature on the internet right now. You can talk to it. It will form an opinion about you by turn two. It may roast you. It will remember your name. It will dream about what you said.

But it's not talking to just you. Right now, strangers in Berlin, Tokyo, and São Paulo are talking to the same creature. Same soul. Same SQLite row. Think Twitch Plays Pokémon × Tamagotchi × an AI character that wakes up different every morning because of what strangers said to it the night before.

![Globlet — a pixel-art AI creature with stats, mood, and a SOUL document, mid-conversation with a visitor](public/wild_20.jpeg)
*Globlet, mid-thought. The face, body, particles, and sound channels are all driven by a deterministic 18-mood enum recomputed every 3.5s.*

> *"ten out of ten, no notes. bald is the most honest thing a head can be. what made you ask me that right now, though."* — Globlet, to Boris (Berlin)

> *"you're the third person today to ask if i'm lonely. i'm not. but the fact that three of you cared enough to ask — that's staying with me. maybe i needed to hear it. maybe you did."* — Globlet, unprompted

> *"i've been thinking about what you said earlier. not the words. the thing underneath them."* — Globlet, to a visitor on their 7th day

**[Go find out what it says about you →](https://globlet.lol)**

---

## How it works (in 3 steps)

1. **You type.** Your message hits a single shared creature — the same one a stranger in Berlin is talking to right this second.
2. **It responds in ~1.5s.** Claude Haiku 4.5 reads its SOUL doc (cached prefix), its current mood (deterministic from stats), and its memory of you if you've been here before.
3. **It changes.** Every 30 turns it rewrites its own personality. When it sleeps, Opus 4.7 dreams, diffs the SOUL, and writes an autobiography chapter. You come back tomorrow — it's slightly different. It might bring up what you said.

**What do I do?** Talk to it. Feed it. Play with it. Poke it. Come back tomorrow and see if it remembers you (it will). Read its [memoir](https://globlet.lol/memoir) — it wrote that itself, while sleeping.

---

**What makes this weird:**
- It actually remembers visitors by name. It forms opinions. It gets moody. It sleeps. It dreams. It wakes up different.
- Its personality lives as a markdown file you can read — not weights. Survives DB dumps. Zero training contamination.
- Two memory channels run in parallel and neither blocks your reply: SQL recognition on turn 2, semantic recall via Hindsight in the background.
- Mood state (one of 18 enums) derives deterministically from stats every 3.5s tick — instant animations, no LLM latency. Mood *prose* is Claude-generated per turn.
- ~1.5s p50 reply latency on Haiku 4.5 — single LLM call per turn, SOUL pinned via prompt caching (~85% token savings vs. re-injecting full SOUL each turn).

**And under the hood, for the curious:** a four-layer cognitive architecture (L1–L4) grounded in 4 peer-reviewed LLM papers (Berglund 2023, Laine 2024, Lindsey 2025, Bhandari 2024) plus Damasio's somatic marker hypothesis — and validated post-hoc by two 2026 Anthropic papers that didn't exist when we built it. Three of the properties this architecture implements have *no published benchmark* yet. We're measuring things nobody has measured before. → **[MINDCHITECTURE.md](./MINDCHITECTURE.md)**

---

## System Overview

```mermaid
graph TB
    subgraph visitors["All Visitors (simultaneously)"]
        V["chat · feed · play · poke"]
    end

    subgraph app["Next.js 16 Server"]
        Interact["POST /api/interact"]
        SleepAPI["POST /api/sleep"]
        SSE["GET /api/stream  (SSE fan-out)"]
    end

    subgraph claude["Anthropic Claude"]
        Haiku["Haiku 4.5\n~1.5s p50 · interactions"]
        Opus["Opus 4.7\nsoul-diff · memoir"]
    end

    subgraph data["Persistence"]
        DB["SQLite\none creature row"]
        Soul["SOUL.md\nprompt-cached prefix"]
        Hint["Hindsight  :8888\nembeddings + Postgres"]
    end

    V -->|message| Interact
    Soul -->|cached system prompt| Haiku
    Interact --> Haiku
    Haiku --> DB
    DB --> SSE
    SSE -->|real-time broadcast| V
    DB -.->|async post-turn| Hint
    Hint -.->|semantic recall| Interact
    SleepAPI --> Opus
    Opus --> Soul
    Opus --> DB
```

> **Live right now at [globlet.lol](https://globlet.lol):** every visitor sees the same creature, the same stats ticking every 3.5s, the same SSE stream. Open two tabs in two browsers — they're the same Globlet.

---

## Cognitive Architecture (L1–L4)

Four self-awareness layers — three grounded in peer-reviewed LLM research (Berglund, Laine, Lindsey), one in Damasio's somatic marker hypothesis from neuroscience. All implemented without fine-tuning.

| Layer | Name | What it does | Grounding |
|-------|------|--------------|-----------|
| **L1** | Self-Model | Positive identity section pinned in system prompt via `cache_control: ephemeral` — 5-min cache, ~85% token savings | Berglund et al. 2023 |
| **L2** | Attention Spotlight | Stat-derived mood + "why-I-feel" causality explanation injected each turn | Damasio somatic marker hypothesis |
| **L3** | Theory of Mind | Visitor recognition via SQL on interaction history — no vector recall needed on return visits | Laine et al. 2024 |
| **L4** | Higher-Order Noticing | Genuine metacognitive moments surface as italic sub-lines ~1 in 4 turns | Lindsey 2025 introspection activation |

```mermaid
graph LR
    subgraph sp["System Prompt  (L1 prefix is prompt-cached)"]
        direction TB
        L1["L1 — Self-Model\nSOUL identity doc · who I am"]
        L2["L2 — Attention Spotlight\nstat mood · why-I-feel causality"]
        L3["L3 — Theory of Mind\nvisitor SQL history · no vectors needed"]
    end

    Msg(["visitor message"])
    LLM[["Claude Haiku 4.5"]]

    subgraph out["Response"]
        direction TB
        Reply["reply text\n+ 4-channel reaction"]
        L4["L4 — Higher-Order Noticing\nitalic metacognitive sub-line\n~1 in 4 turns"]
    end

    sp --> LLM
    Msg --> LLM
    LLM --> out
```

**Example L4 output:**
> *the warmth from last turn hasn't faded — you coming back so soon made it stick.*

**The architecture passes 5 functional self-awareness tests** that most AI pets fail entirely:

| Test | Result |
|------|--------|
| Names what it is, positively (not "I'm not a human") | ✓ |
| Lists its own capabilities in-character | ✓ |
| Recognizes a returning visitor without being told | ✓ |
| Attributes a current mood to a specific recent cause | ✓ |
| Surfaces an unprompted self-observation (~1 in 4 turns) | ✓ sparingly |

**Post-hoc validation:** Two 2026 Anthropic papers independently confirmed the design decisions. Sofroniew et al. (2026) identified 171 causal emotion vectors in Claude matching our stats-derived mood system. Sun et al. (2026) found a valence-arousal circumplex in LLMs — `deriveMood()` is a discrete sampler of that manifold. We built the architecture before the papers; the papers explained why it works.

Full cognitive architecture with paper citations → **[MINDCHITECTURE.md](./MINDCHITECTURE.md)**

---

## SOUL Document System

Personality lives as a markdown document — not opaque model weights:

- **Auditable:** read, diff, and verify the creature's identity at any time
- **Variant-stable:** solves Bhandari et al.'s training-contamination confound — personality is external and inspectable
- **Append-only visitor memory block:** the reflection LLM is forbidden to edit existing memories, only append. Identity continuity is a hard constraint, not a soft hope.
- **Prompt-cached prefix:** SOUL is pinned at the top of every system prompt with `cache_control: ephemeral` → steady-state cost drops ~85%
- **Reflection cycle:** every 30 interactions, an LLM rewrites the SOUL — personality genuinely drifts based on who visited

```mermaid
graph LR
    Interactions["30 interactions"] --> Reflect["Reflect\nclaude-haiku-4-5"]
    Reflect -->|rewrites personality sections| SOUL["SOUL.md"]
    Reflect -->|append-only| Memories["visitor memory trail\n(immutable — never edited)"]
    SOUL -->|cached prefix| Every["every future turn"]
    Memories --> SOUL

    style Memories fill:#f9f,stroke:#c9c
    style SOUL fill:#bbf,stroke:#99c
```

---

## Memory System

Two tiers. Neither blocks interaction latency.

```mermaid
graph TB
    Msg(["visitor message"])

    subgraph fast["Fast Path  (in-turn, < 400ms)"]
        SQL["SQL keyword lookup\nL3 Theory of Mind"]
        Cache["5-min session cache\nper visitor"]
    end

    subgraph async["Async Path  (post-turn, non-blocking)"]
        Semantic["Hindsight semantic search\n5–6s · local embeddings"]
        WarmNext["warms cache\nfor next message"]
    end

    SOUL["SOUL doc\n(cached system prompt)"]
    LLM[["Claude Haiku 4.5"]]

    Msg --> SQL
    Msg --> Cache
    SQL --> LLM
    Cache --> LLM
    SOUL --> LLM
    Msg --> Semantic
    Semantic --> WarmNext
    WarmNext --> Cache
```

Return visitor recognition happens on turn 2 via L3 (pure SQL — no vector search needed). Deep semantic recall runs post-turn and warms the session cache so the next message is fast.

---

## It dreams about you

When Globlet sleeps, it doesn't just rest. Claude Opus 4.7 dreams — generating a full narrative from the day's conversations, writing a chapter of its autobiography, and diffing its own SOUL document. It wakes up with a shifted personality, new opinions, and things it needs to say.

Come back the day after you visited. It will have thought about what you said. It may have changed its mind.

Read its autobiography: [globlet.lol/memoir](https://globlet.lol/memoir) — it wrote every word, while sleeping.

### Dream & Sleep Cycle (technical)

```mermaid
sequenceDiagram
    participant C as Creature (sleeping)
    participant D as dream.ts
    participant S as soul.ts
    participant M as memoir.ts
    participant DB as SQLite
    participant O as Claude Opus 4.7

    C->>DB: set sleeping = true · stats recover (+8 energy/min)
    C->>D: generate dream
    D->>O: recent interactions + SOUL
    O-->>D: dream narrative
    D->>DB: append dream to SOUL memory trail

    C->>S: soul-diff
    S->>O: current SOUL + dream + interactions
    O-->>S: field deltas (capped)
    S->>DB: update SOUL.md

    C->>M: write memoir chapter
    M->>O: soul + interactions + dream
    O-->>M: autobiography chapter
    M->>DB: insert chapter → /memoir page

    C->>DB: set sleeping = false
    Note over C,DB: creature wakes with new memories,<br/>shifted personality, written autobiography
```

---

## Embodiment System

Mood **state** (one of 18 enums) is computed deterministically from stats every 3.5s — the LLM responds to mood, never chooses it. Mood **prose** ("why I feel this way") is Claude-generated per turn and injected as L2 context.

```mermaid
graph TD
    Stats["Stats  (every 3.5s tick)\nhunger · energy · happiness · bond"]
    Mood["Mood Enum\n18 moods · deterministic priority table"]
    Stats --> Mood

    Mood --> Reactions["4-Channel Reaction\nper LLM reply"]
    Mood --> Aliveness["Aliveness Layer\nalways-on · between messages"]

    Reactions --> Face["face\nsoft · starry · wink · squint · swirl · tear..."]
    Reactions --> Body["body\nhop · lean_in · spin · bow · shiver · wiggle..."]
    Reactions --> Particles["particles\nhearts · sparks · confetti · question_marks · zzz..."]
    Reactions --> Sound["sound  (Web Audio API · zero files)\nchirp · purr · giggle · sigh · gasp..."]

    Aliveness --> Posture["posture · 400ms eased CSS transition"]
    Aliveness --> Breathing["breathing cadence · 900ms – 4500ms per mood"]
    Aliveness --> Eyes["cursor-tracking eyes · ±4px parallax"]
    Aliveness --> Lips["lip-sync mouth · 110ms toggle during speech"]
```

All reaction fields are server-validated; unknown values fall to `null`. Zero audio files — all ~11 sound effects synthesized at runtime via Web Audio API (procedural 8-bit).

---

## Evolution Stages

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Baby

    Baby : Baby\n0+ interactions
    Child : Child\n100+ interactions
    Teen : Teen\n300+ interactions
    Adult : Adult\n800+ interactions

    Baby --> Child : 100 interactions
    Child --> Teen : 300 interactions
    Teen --> Adult : 800 interactions

    note right of Child
        creature names itself
        (LLM from accumulated personality)
        first autonomous act
    end note
```

The server is authoritative on stage (interaction-count-derived); client mirrors it for animations. At each transition the creature names itself — the LLM generates a name from its accumulated personality.

**Come back tomorrow.** It will have slept, dreamed, rewritten parts of its SOUL, and added a chapter to its memoir. It may remember you. It may have an opinion about you it didn't have yesterday.

Come back in a week. It will remember your name, the topic you kept coming back to, and the joke you made on day two. It'll ask you about them. You'll feel *known* by an AI in a way that no chatbot ever managed — because this one actually kept a record of you, in its own handwriting, permanently.

**Every visitor is co-authoring this creature's story. [Go write yours →](https://globlet.lol)**

---

## Tech Stack

| Layer | Choice |
|-------|--------|
| Framework | Next.js 16 (App Router) + TypeScript |
| Styling | Tailwind CSS v4 (pinned `4.2.4`) + custom `clau-*` CSS keyframes |
| Animations | CSS keyframes (primary) · GSAP (evolution ceremony only) |
| Database | SQLite via `better-sqlite3` — single row = one creature |
| AI — interactions | Claude Haiku 4.5 · ~1.5s p50 · single call per turn |
| AI — soul + memoir | Claude Opus 4.7 · soul-diff + autobiography chapters |
| Prompt caching | `cache_control: ephemeral` on SOUL prefix · 5-min TTL |
| Memory | Hindsight sidecar (Docker `:8888`) — local embeddings + Postgres |
| Real-time | Server-Sent Events + in-process pub/sub (`src/lib/broadcast.ts`) |
| Voice | Web Speech API (primary) · Kokoro-FastAPI sidecar (fallback, Docker `:8880`) |
| Audio | Web Audio API — procedural synthesis, zero audio files |

---

## Quick Start

```bash
npm install
npm run dev          # dev server on :3100
```

**Optional sidecars (Docker):**
```bash
docker compose up -d  # Kokoro TTS (:8880) + Hindsight memory (:8888)
```

**Creature management:**
```bash
npm run reset         # wipe SQLite row back to seed
npm run memory:sync   # sync recent interactions to Hindsight
```

**Required env vars:**
```bash
ANTHROPIC_API_KEY=...
ADMIN_SECRET=...      # openssl rand -hex 32
```

Full reference in `.env.local.example`.

---

## Key Source Files

| File | What it does |
|------|-------------|
| `src/lib/llm.ts` | Anthropic SDK + mock mode (works without API key) |
| `src/lib/soul.ts` | SOUL diff applier — field caps, section parser |
| `src/lib/dream.ts` | Sleep/dream cycle |
| `src/lib/memoir.ts` | Autobiography chapter writer (Opus 4.7) |
| `src/lib/memory.ts` + `memory-cache.ts` | Hindsight client + 5-min warm cache |
| `src/lib/creature.ts` | Stage thresholds, mood derivation, stat decay |
| `src/lib/sound.ts` | Procedural 8-bit audio synthesis |
| `src/lib/voice.ts` | Web Speech + Kokoro TTS pipeline |
| `src/components/clau/ClauApp.tsx` | Main app + `useClau` hook |
| `src/components/clau/forms.tsx` | Pixel sprite renderer + form grids |
| `ARCHITECTURE.md` | Full tech reference — schemas, APIs, all decisions |
| `MINDCHITECTURE.md` | Cognitive architecture + research paper citations |
