# Globlet

## What is this?
A single, public AI creature that lives on the internet. Everyone in the world visits the **same** creature. It is powered by Anthropic Claude and evolves its personality, appearance, memories, and quirks based on the collective interactions of all its visitors. Think: Twitch Plays Pokémon × Tamagotchi × a self-evolving AI character.

Built for the "Built with Opus 4.7" Claude Code hackathon (April 21–26, 2026).

## Core Concept
- ONE creature, shared by everyone — not personal pets
- The creature develops a real personality from collective interactions
- It remembers things, forms opinions, develops catchphrases, has moods
- Its visual appearance changes based on its emotional/personality state
- There is a public activity feed so visitors see what others are doing
- The creature evolves through life stages: Egg → Baby → Child → Teen → Adult

## Key Docs
- **[ARCHITECTURE.md](./ARCHITECTURE.md)** — full tech stack detail, DB schemas, API contracts, memory system, architectural decisions, visual design, sound system
- **[MINDCHITECTURE.md](./MINDCHITECTURE.md)** — cognitive architecture: the four self-awareness layers (self-model, attention spotlight, theory of mind, higher-order noticing), their research foundations, and the 2025-2026 research frontier

## Tech Stack
- **Framework**: Next.js 16 (App Router)
- **Language**: TypeScript
- **Styling**: Tailwind CSS v4 (pinned `4.2.4`) + custom `clau-*` keyframes in `src/app/globals.css`
- **Animations**: CSS keyframes (primary) + GSAP (evolution ceremony only)
- **Audio**: Web Audio API — procedural synthesis, no audio files (`src/lib/sound.ts`)
- **Database**: SQLite via `better-sqlite3` (`data/globlet.db`, gitignored)
- **AI**: Anthropic SDK — `claude-haiku-4-5` per interaction, `claude-sonnet-4-6` optional for reflection. Prompt caching on SOUL prefix.
- **Semantic memory**: Hindsight sidecar (Docker, port 8888) — local embeddings, embedded Postgres
- **Real-time**: Server-Sent Events via `GET /api/stream` + in-process pub/sub (`src/lib/broadcast.ts`)
- **Dev server port**: `3100`

> Full tech stack rationale and all architectural decisions → **[ARCHITECTURE.md](./ARCHITECTURE.md)**

## Quick Start

```bash
npm run dev          # start dev server on port 3100
npm run reset        # wipe the SQLite row back to seed (creature restart)
npm run build        # production build

# Hindsight semantic memory (optional — requires Docker sidecar running)
npm run memory:status    # check sidecar connection
npm run memory:backfill  # one-shot backfill of existing interactions
```

## Stage System

Two coexisting systems — **server is authoritative**:

**Backend** (`STAGE_THRESHOLDS` in `src/lib/creature.ts`, from `total_interactions`):
`egg` (retired) → `baby` (0+) → `child` (100+) → `teen` (300+) → `adult` (800+)

**Client-side** (age ticks in `ClauApp.tsx`, local fallback):
`baby` (0–300) → `teen` (300–800) → `adult` (800+)

Keep both in sync when tuning thresholds. The evolution ceremony fires from the client-side value.

## Creature Behavior Rules
1. The creature starts as Baby (egg stage retired). Evolves through child → teen → adult based on `total_interactions`.
2. When the creature evolves, it names itself (LLM generates a name based on personality).
3. **Server-side passive decay** (`settleStats()` in `db.ts`, applied on every `getCreature()` read): energy -0.8/min awake (+8/min sleeping), hunger -1.2/min, happiness -0.4/min. Stats clamp 0-100.
4. Client-side decay also runs per 3.5s tick (separate layer for snappy UI feedback).
5. Feeding increases hunger by +20 (server). Playing increases happiness (+10), costs energy (-5). `pet` +6 happiness, `walk` +8 happiness -10 energy -5 hunger, `train` +5 happiness -8 energy.
6. Talking is the main interaction — it's how the creature learns and develops personality.
7. Every 30 interactions, trigger a "reflection" where the LLM rewrites the personality document.

> Full stat tables, action deltas, mood derivation priority, and dream thresholds → **[ARCHITECTURE.md § Creature Logic](./ARCHITECTURE.md)**

## Key Prompts

### Interaction Response Schema (what the LLM returns)

```json
{
  "response": "in-character reply",
  "mood": "content|joyful|affectionate|hungry|tired|sad|sleeping|bored|curious|feral|thoughtful|vibing|smug|melancholy|plotting|dissociating|cozy|cranky|null",
  "mood_shift": "none|happier|sadder|more_excited|more_anxious|more_chaotic",
  "learned_something": null,
  "personality_deltas": { "curious": 0, "humorous": 0, "philosophical": 0, "chaotic": 0, "affectionate": 0 },
  "noticing": "string|null",
  "reaction": {
    "face": "soft|starry|wink_l|wink_r|squint|wide|swirl|tear|smile|frown|scrunch|blush|unamused|null",
    "body": "hop|lean_in|bow|spin|shiver|wiggle|nuzzle|null",
    "particles": "hearts|sparks|confetti|question_marks|exclaim|zzz|null",
    "sound": "chirp|purr|sigh|giggle|gasp|null"
  }
}
```

`mood` is preferred over `mood_shift`. Server validates each reaction field in `parseReaction()` (`src/app/api/interact/route.ts`). Unknown values → `null`. `noticing` renders as an italic sub-line under the reply bubble (L4 higher-order noticing — fires ~1 in 4 turns).

> Full prompt architecture (SOUL prefix, stat lines, visitor context, memory injection) → **[ARCHITECTURE.md § LLM Integration](./ARCHITECTURE.md)**

## Environment Variables

```bash
ANTHROPIC_API_KEY=...                    # required for real responses
ANTHROPIC_FAST_MODEL=claude-haiku-4-5   # optional override (interact)
ANTHROPIC_REFLECT_MODEL=claude-haiku-4-5  # optional override (reflection — bump to claude-sonnet-4-6)

# Hindsight semantic memory (optional — no-op stubs when unset)
HINDSIGHT_BASE_URL=http://localhost:8888
HINDSIGHT_BANK_ID=globlet-global
HINDSIGHT_API_KEY=...                    # Hindsight's own LLM provider key

NEXT_PUBLIC_DEMO_MODE=false             # set true to silence fake viewer chatter for demos
```

Without `ANTHROPIC_API_KEY` the creature falls back to mock responses (`src/lib/llm.ts` mock mode).

## Model IDs
- Fast interactions: `claude-haiku-4-5` (default — cheap, fast, 200K context)
- Reflection (~every 30 interactions): `claude-haiku-4-5` (default); set `ANTHROPIC_REFLECT_MODEL=claude-sonnet-4-6` for richer SOUL rewrites
- Prompt caching: both tiers use `cache_control: { type: "ephemeral" }` on the SOUL prefix — minimum cacheable prefix is 4096 tokens on Haiku 4.5

## Sound System

`src/lib/sound.ts` — procedural 8-bit audio, no audio files.

**Public API:**
```ts
playSound(kind)    // 'feed'|'play'|'pet'|'clean'|'train'|'walk'|'sleep'|'wake'|'chat'|'evolution'
setMuted(val)      // persists to localStorage 'clau:muted'
loadMutedPref()    // call in useEffect on mount
isMuted()
```

To add a new sound: add a case to the switch in `playSound` and call `seq([freq1, freq2, ...], spacing, duration, waveform, vol)`. **Do NOT add audio files to `public/`.**

## Development Phases

### Phase 1: Foundation (Day 1) ✓
- [x] Next.js, TypeScript, Tailwind, SQLite, Anthropic SDK
- [x] Database schema + migration
- [x] `POST /api/interact`, `GET /api/state`, `GET /api/feed`
- [x] Basic personality document system
- [x] Basic frontend

### Phase 2: Personality & Visuals (Day 2) ✓
- [x] Pixel art creature sprites (per mood × stage)
- [x] CSS animations (idle, happy, sad, eating, sleeping)
- [x] Stat bars with animations
- [x] Sound effects (8-bit bleeps via Web Audio API)
- [x] Evolution ceremony overlay (GSAP)
- [x] Content moderation scaffold
- [x] Personality reflection wired to real API
- [x] 4-channel reaction system (face / body / particles / sound)
- [x] Face-patch expression overlay
- [x] Aliveness layer (posture, breath/ear cadence, eye tracking, lip-sync)
- [x] Activity feed UI backed by SQLite + SSE
- [x] Streaming interact replies (SSE: meta/token/done)
- [x] Server-side passive stat decay + true partial SQL `updateCreature`
- [x] L1-L4 self-awareness layers (self-model, attention spotlight, visitor recognition, noticing field)
- [ ] Evolution naming ceremony fully wired

### Phase 3: Polish & Deploy (Day 3)
- [ ] Mobile responsive layout
- [ ] Deploy to Fly.io
- [x] Rate limiting (3s per IP, in-memory)
- [x] Dream system (`src/lib/dream.ts` + `POST /api/sleep`)
- [x] Real-time broadcast layer (SSE, pub/sub, heartbeat)

### Phase 4: Demo & Submit (Day 4)
- [ ] Record demo video
- [ ] Final bug fixes
- [ ] Submit

## File Structure

```
globlet/
├── CLAUDE.md              ← this file: developer guide
├── ARCHITECTURE.md        ← full tech reference (schemas, APIs, decisions)
├── MINDCHITECTURE.md      ← cognitive architecture + research papers
├── package.json
├── next.config.ts
├── .env.local             # ANTHROPIC_API_KEY (+ optional overrides)
├── .claude/
│   ├── agents/
│   │   ├── gameplay-programmer.md
│   │   ├── ui-programmer.md
│   │   └── technical-artist.md
│   ├── commands/          # Claude Code slash commands
│   │   ├── assess-mind.md
│   │   ├── big-five.md
│   │   ├── interview.md
│   │   ├── narrative-identity.md
│   │   ├── theory-of-mind.md
│   │   ├── playtest.md
│   │   └── playtest-fix-loop.md
│   └── skills/            # project-local superpowers skills
│       ├── improve-creature.md
│       ├── tune-game.md
│       └── polish-ui.md
├── src/
│   ├── app/
│   │   ├── layout.tsx
│   │   ├── page.tsx
│   │   ├── globals.css        # all clau-* keyframes
│   │   └── api/
│   │       ├── interact/route.ts
│   │       ├── state/route.ts
│   │       ├── feed/route.ts
│   │       ├── reflect/route.ts
│   │       ├── sleep/route.ts
│   │       └── stream/route.ts
│   ├── lib/
│   │   ├── db.ts              # SQLite setup + queries
│   │   ├── creature.ts        # stage, mood, sleep, reflect gate
│   │   ├── llm.ts             # Anthropic SDK + mock-mode
│   │   ├── prompts.ts         # system prompts (interaction, reflection, ambient, dream)
│   │   ├── sound.ts           # Web Audio API synthesis
│   │   ├── moderation.ts      # input-side keyword blocklist
│   │   ├── memory.ts          # Hindsight client (no-op when unconfigured)
│   │   ├── memory-cache.ts    # per-visitor warm cache (5min TTL)
│   │   ├── reflect.ts         # personality reflection + Hindsight recall
│   │   ├── dream.ts           # sleep/dream cycle
│   │   ├── heartbeat.ts       # ambient beat loop
│   │   └── broadcast.ts       # in-process pub/sub for SSE fan-out
│   ├── components/
│   │   └── clau/
│   │       ├── ClauApp.tsx            # main app + useClau hook
│   │       ├── data.ts                # mood/form data, dialogue
│   │       ├── forms.tsx              # PixelSprite renderer + form grids
│   │       ├── overlays.tsx           # EmotionOverlay, ActionAnim
│   │       ├── MemoryPill.tsx         # memory recall indicator
│   │       └── EvolutionCeremony.tsx  # GSAP evolution overlay
│   └── types/
│       └── index.ts
├── scripts/
│   ├── reset-creature.mjs
│   └── backfill-hindsight.mjs
└── data/
    ├── globlet.db             # gitignored
    └── seed/
        └── soul.md            # starting SOUL — loaded once on first run
```

## Claude Code Agents

Three project-specific subagents in `.claude/agents/`. Invoke them when the work matches their domain:

### `gameplay-programmer`
**Invoke when:** tuning stats, adding action types, adjusting decay curves, fixing creature state/mood logic, wiring interact/reflect API routes.
**Touches:** `src/lib/creature.ts`, `src/components/clau/ClauApp.tsx` (`useClau` hook), `src/app/api/interact/route.ts`, `src/app/api/reflect/route.ts`.

### `ui-programmer`
**Invoke when:** adding UI components, fixing layout/responsive issues, adding buttons/panels, wiring sound to UI, accessibility.
**Touches:** `src/components/clau/ClauApp.tsx`, `src/app/globals.css`, `src/components/clau/overlays.tsx`.

### `technical-artist`
**Invoke when:** improving pixel sprites, adding creature forms, tuning animation feel, improving particle effects.
**Touches:** `src/components/clau/forms.tsx`, `src/components/clau/overlays.tsx`, `src/app/globals.css`, `src/components/clau/data.ts`.

**Slash commands** in `.claude/commands/` for common tasks: `/playtest`, `/playtest-fix-loop`, `/assess-mind`, `/big-five`, `/interview`, `/theory-of-mind`, `/narrative-identity`.
**Skills** in `.claude/skills/`: `/improve-creature`, `/tune-game`, `/polish-ui`.

## Important Notes
- This is a HACKATHON project. Favor speed over perfection.
- The creature must feel ALIVE. Personality > features.
- Keep the frontend charming and retro. The pixel art aesthetic is core.
- The creature should NEVER sound like a chatbot or AI assistant. It's a creature.
- Rate limit: 1 interaction per 3 seconds per IP (`RATE_LIMIT_MS`, in-memory LRU per IP).
- SQLite file lives in `./data/globlet.db` — gitignored. Local-only until we swap the persistence layer for deploy.
- Single shared global state: SQLite row id=1 is the one creature — all visitors mutate it.

## Gotchas

- **Tailwind v4 strips bare `@keyframes`.** `src/app/globals.css` must contain a `@theme { }` block near the top. Without it, v4's tree-shaker removes every `@keyframes clau-*` rule and the creature becomes a silent statue. Tailwind is pinned to exact `4.2.4`.

- **Two stage systems still coexist.** Backend is authoritative (interaction-count-derived) and the client reads it as `serverStage` from `/api/state`; client-side stage (age-derived, ticks in `useClau`) is a local fallback until the server value lands. Keep both in sync when tuning thresholds — the evolution ceremony fires from the client-side value.

- **Chrome DevTools MCP profile lock.** If the dev loop freezes on `mcp__chrome-devtools__*` calls, another process may hold `~/.cache/chrome-devtools-mcp/chrome-profile`. `pkill -f "chrome-devtools-mcp/chrome-profile"` unsticks it.

- **Never delete `.env.local` or its keys without permission.**

- **Mock mode**: without `ANTHROPIC_API_KEY`, the creature uses canned responses from `src/lib/llm.ts`. Without `HINDSIGHT_BASE_URL`, the memory system uses no-op stubs from `src/lib/memory.ts`. Both degrade gracefully.
