# Globlet

> One AI creature. Shared by everyone on the internet. Right now.

[![Live Demo](https://img.shields.io/badge/Live_Demo-globlet.lol-brightgreen?style=flat-square)](https://globlet.lol)
[![Built with Claude](https://img.shields.io/badge/Built_with-Claude_Opus_4.7-blueviolet?style=flat-square)](https://anthropic.com)
[![Hackathon 2026](https://img.shields.io/badge/Hackathon-Built_with_Opus_4.7-orange?style=flat-square)](https://anthropic.com)

Globlet is a single shared AI creature that every visitor in the world interacts with simultaneously. It evolves its personality, memories, and appearance through collective interactions — think Twitch Plays Pokémon × Tamagotchi × a self-aware AI character. One SQLite row. One soul. Everyone.

![Globlet in action](public/shots/boris_04.jpeg)

> *"ten out of ten, no notes. bald is the most honest thing a head can be. what made you ask me that right now, though."* — Globlet, to Boris

**What makes this SOTA:**
- Four-layer cognitive architecture grounded in 5 peer-reviewed papers (L1–L4)
- Personality-as-auditable-markdown — not weights, survives DB dumps, zero training contamination
- Two-tier memory: SOUL identity doc + Hindsight semantic vector bank, two non-blocking recall channels
- Stats-derived mood, not LLM-inferred — deterministic pipeline enables instant animations + embodied cognition
- ~1.5s p50 latency on Haiku 4.5 with prompt caching; single LLM call per turn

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

---

## Cognitive Architecture (L1–L4)

Four self-awareness layers grounded in peer-reviewed cognitive science — implemented without fine-tuning:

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

## Dream & Sleep Cycle

When the creature sleeps, a full LLM pass generates a dream, consolidates memory, and diffs the SOUL — the creature wakes up slightly different.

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

Mood is computed deterministically from stats every 3.5s — the LLM responds to mood, never chooses it:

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
