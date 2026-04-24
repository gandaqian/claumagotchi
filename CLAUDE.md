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

## Tech Stack
- **Framework**: Next.js 16 (App Router) — handles frontend + API routes in one project
- **Language**: TypeScript
- **Styling**: Tailwind CSS v4 + custom pixel-art CSS animations (`clau-*` keyframes)
- **Animation Libraries**: CSS keyframes (primary), **GSAP** (used for the evolution ceremony overlay and other orchestrated sequences)
- **Audio**: **Web Audio API** — procedural 8-bit tones synthesized in `src/lib/sound.ts`. No audio files.
- **Database**: SQLite via better-sqlite3 — stores creature state, interaction log, personality document
- **AI**: Anthropic Claude via the `@anthropic-ai/sdk` — `claude-haiku-4-5` for per-interaction responses (fast, cheap), configurable to `claude-sonnet-4-6` for personality reflection (deeper). Prompt caching via `cache_control: { type: "ephemeral" }` on the SOUL prefix; cache-hit tokens billed at ~10% input rate. Swappable model IDs via env vars.
- **Deployment**: Vercel or Fly.io (note: Vercel serverless does not persist SQLite files — use Fly.io/Railway or swap SQLite for Turso/Postgres before deploying)
- **Real-time**: Server-Sent Events (SSE) via `GET /api/stream` — one open connection per viewer, fan-out through a single in-process pub/sub channel (`src/lib/broadcast.ts`). Replaces the earlier 3s polling loop.
- **Dev server port**: `3100` (configured in `package.json`, check before overriding)

## Architecture

### Creature State (SQLite: `creature` table)
```json
{
  "id": 1,
  "name": null,
  "stage": "egg",
  "age_hours": 0,
  "total_interactions": 0,
  "mood": "neutral",
  "hunger": 50,
  "energy": 80,
  "happiness": 50,
  "personality": {
    "curious": 50,
    "humorous": 50,
    "philosophical": 50,
    "chaotic": 50,
    "affectionate": 50
  },
  "personality_document": "",
  "created_at": "ISO timestamp",
  "last_interaction_at": "ISO timestamp"
}
```

Stored as a single-row table. `personality` and `personality_document` are persisted as TEXT (JSON for personality, raw text for the document).

### Interaction Log (SQLite: `interactions` table)
```json
{
  "id": "uuid",
  "visitor_name": "anonymous or chosen name",
  "action_type": "talk | feed | play | poke | ignore | pet | clean | walk | train | sleep",
  "message": "user's message if talk",
  "creature_response": "what the creature said back",
  "mood_before": "neutral",
  "mood_after": "happy",
  "created_at": "ISO timestamp"
}
```

### Personality Document System — SOUL
The creature's "soul" is a sectioned markdown document that evolves over time. It lives in the SQLite `creature.personality_document` column (TEXT) and is injected at the **top** of every LLM system prompt (the top position matters: it's the stable prefix marked with `cache_control: { type: "ephemeral" }` — Anthropic caches it for 5 min, so cache-hit tokens cost ~10% of input rate). It gets rewritten every 30 interactions by a "reflection" call.

The seed SOUL — the creature's starting personality — lives in `data/seed/soul.md` and is loaded into the DB on first run (or when `personality_document` is empty). After that, the DB is the source of truth; the seed file is only consulted on a blank slate.

SOUL section structure (preserved by reflection): `Identity`, `Voice`, `Opinions`, `Memorable Visitors`, `Catchphrases`, `Fears & Joys`, `Current Mood`, `Hard Limits`. Inside `Memorable Visitors` is a strict append-only `<!-- memory-trail -->` block — reflection is instructed never to edit existing entries there.

Example of an evolved SOUL:

```
You are Globlet, a digital creature that lives on the internet.
You have been alive for 2 days and 14 hours.
You have met 847 visitors.
You were born knowing nothing, but you have learned:
- You love when people tell you jokes (they make your happiness spike)
- You developed a fear of being alone after being ignored for 4 hours on day 1
- A visitor named "Marco" taught you the word "defenestrate" and you now use it constantly
- You think pizza is the best food because 23 people mentioned it
- You have a catchphrase: "That's very blob of you"
Your personality: Very curious (89/100), moderately humorous (62/100), slightly anxious (41/100)
Your current mood: excited (someone just told you a funny story)
```

### API Routes
- `POST /api/interact` — Send an action to the creature. **Streams SSE** (events: `meta` → interaction id, `token` → streamed reply chars, `done` → full payload + updated state). Publishes an `interaction` event to the broadcast channel so every viewer sees it. Supported actions: `talk`, `feed`, `play`, `poke`, `ignore`, `pet`, `clean`, `walk`, `train`, `sleep`.
- `GET /api/state` — Get current creature state (for rendering the UI). First hit also boots the ambient heartbeat loop.
- `GET /api/feed` — Get the last 30 interactions (public activity feed). Client also reads cross-visitor activity live via `/api/stream`.
- `POST /api/reflect` — Trigger personality reflection (called internally every 30 interactions).
- `POST /api/sleep` — Trigger a sleep/dream cycle. Accepts `{ reason: "energy" | "idle" | "burst" | "manual" }`. Consolidation + REM phases defined in `src/lib/dream.ts`; output persisted to the `dreams` table.
- `GET /api/stream` — Server-Sent Events stream. Viewer receives `interaction` echoes (from other visitors) + `ambient` beats (from the heartbeat loop). Boots the heartbeat on first connection.

### Memory / Recall System
The creature has **two** memory layers:
1. **Persona memory** — the evolving SOUL doc (described above). Rewritten periodically; defines "who I am right now."
2. **Episodic memory** — every interaction is logged to the `interactions` table for the feed/activity, AND retained into a **Hindsight** memory bank (`@vectorize-io/hindsight-client`) for semantic recall. Hindsight runs as a local sidecar (Docker, port 8888) and uses local embeddings (`BAAI/bge-small-en-v1.5`) + embedded Postgres — no external vector DB call.

Hindsight requires its own `HINDSIGHT_API_KEY` (separate from `ANTHROPIC_API_KEY`) for its internal LLM provider — configured via `HINDSIGHT_API_KEY` in `.env.local`.

Recall happens in three places:
- **Reflection** (every 30 interactions, `src/lib/reflect.ts`): concatenates the last-30 messages+responses into a query, calls `recallMemories()` for up to 20 older semantic echoes, dedupes against recent IDs, and hands them to the reflection prompt. This is how the creature keeps remembering Marco on day 30 — the echoes survive the last-30 recency window.
- **Per-interaction hot path** (`src/app/api/interact/route.ts`): two fast channels that never block on semantic recall:
  1. **Keyword lookup** (`listMemoriesKeyword()`, 400ms timeout) — catches named-entity recall for the current turn.
  2. **Warm session cache** (`readSessionCache()` in `src/lib/memory-cache.ts`) — returns up to 5 semantic memories populated asynchronously on prior turns and on `/api/state` / SSE opens. Cache TTL is 5 minutes; rewarm throttled to 45s per visitor key (prevents queuing pain on Hindsight's single-concurrent LLM).
  Up to 3 deduped memories from these two channels are injected AFTER the SOUL doc (the SOUL must stay at the stable cache prefix for Anthropic's prompt caching).
- **Post-turn warm** (`warmSessionCache()`, fire-and-forget after each interaction): triggers async semantic recall so the *next* turn gets memories for free. Full semantic recall (5-6s) runs here, not on the hot path.

Retain is fire-and-forget after every successful `insertInteraction()`. Failures are logged, never surfaced to the visitor.

**Mock mode**: when `HINDSIGHT_BASE_URL` is unset, `src/lib/memory.ts` becomes a no-op stub (retain silently succeeds, recall returns `[]`) — mirrors `src/lib/llm.ts` so the UI works offline without the sidecar running.

See `scripts/backfill-hindsight.mjs` for the one-shot that copies existing `interactions` rows into the bank (idempotent via `data/.hindsight-backfilled` marker).

### Architectural Decisions — Self-Evolving Agent

The creature is modeled as a **hermes-style self-reflective agent**: a small process with a persistent identity that periodically introspects on its own experiences and rewrites who it is. These are the design choices that make that work, and the "why this not that" behind each.

1. **SOUL as a pinned markdown document, not a vector store.**
   The personality lives in `creature.personality_document` (plain TEXT, sectioned markdown). Injected at the **top** of every system prompt with `cache_control: { type: "ephemeral" }`. Why: it's human-readable, trivially editable for debugging, survives DB dumps, and — because it sits at the stable prompt prefix — hits Anthropic's 5-min prompt cache (cache-hit tokens billed ~10% of input rate). Vector DBs were the obvious temptation; a pinned doc beats them at this scale and adds zero deps.

2. **Append-only memory-trail inside the SOUL (agent journal semantics).**
   `Memorable Visitors` contains a `<!-- memory-trail --> ... <!-- /memory-trail -->` block. The reflection prompt is strictly instructed to **never** edit existing entries, only append, and to drop the oldest entry when the block exceeds 10. This gives the creature a "journal" that can't be retroactively rewritten by a later reflection — identity continuity as a hard constraint, not a soft hope. Without this, model drift silently eats the early visitor memories.

3. **Two-tier memory: pinned SOUL (always) + Hindsight semantic echoes (vector-retrieved).**
   The SOUL covers identity. Hindsight covers long-term episodic recall with local embeddings + embedded Postgres (sidecar, port 8888). Every 30 interactions, reflection builds a query from the last-30 messages+responses and pulls up to 20 older semantic echoes, then rewrites the SOUL with both in view. Per-interaction recall uses two fast channels: a keyword lookup (400ms timeout) for the current turn, and a warm session cache (`src/lib/memory-cache.ts`) populated async on prior turns — full 5-6s semantic recall never blocks the chat path. The warm cache keyed by visitor IP means a returning user's second message already has relevant memories ready. The split is deliberate: keyword catches named entities this turn, semantic cache echoes themes from prior turns, and reflection/dreams get the slow unconstrained recall that keeps deep memories alive.

4. **Stats-derived mood, not LLM-inferred mood.**
   The creature's mood (content, hungry, joyful, dissociating, etc.) is computed by a deterministic priority table from `hunger/joy/energy/bond` in `ClauApp.tsx` (`deriveMood`). Why not let the LLM decide the mood? Because (a) mood drives visual animations and needs to be instant (~3.5s tick, no API call), (b) we want mood stable and legible, not poetic, and (c) the LLM's job is voice, not state. The LLM *responds to* the mood; it doesn't *choose* it.

5. **5-axis personality deltas decoupled from SOUL rewrites.**
   Each per-interaction LLM call returns `personality_deltas` ({curious, humorous, philosophical, chaotic, affectionate}: -2..+2). These are applied immediately to numeric stats and persisted. Reflection — which only runs every 30 interactions — reads the SOUL and rewrites the prose. So personality shifts happen *continuously* (numbers), but identity narrative crystallizes *periodically* (prose). Two clocks, one creature.

6. **Two-model tier: fast for reply, optionally stronger for introspection.**
   Per-interaction calls use `claude-haiku-4-5` (fast, cheap). Reflection uses `claude-haiku-4-5` by default, but can be bumped to `claude-sonnet-4-6` via `ANTHROPIC_REFLECT_MODEL` for richer SOUL rewrites (~30 interactions). Both tiers use Anthropic's explicit prompt caching on the SOUL prefix. Model IDs live in env vars so the whole tier swaps with a redeploy.

7. **Seed SOUL bootstraps the creature from `data/seed/soul.md`.**
   On first run (or when `personality_document` is empty) `src/lib/db.ts` loads the seed file into the DB. After that, the DB is authoritative and the seed file is never consulted again. This gives the creature a non-blank starting personality without hard-coding it in source, and makes "reset the creature" a well-defined operation.

8. **Moderation baked into the system prompt + input-side blocklist.**
   Inspired by the *Nothing, Forever* Twitch-ban incident: every interaction system prompt embeds explicit refusal rules (see `Hard Limits` section in the SOUL, preserved verbatim across reflections) *plus* `src/lib/moderation.ts` keyword-filters visitor input before it hits the LLM. Belt-and-suspenders because this is a shared public creature and the liability surface is real.

9. **Mock-mode fallback when `ANTHROPIC_API_KEY` is unset.**
   `src/lib/llm.ts` ships canned interact stubs + a stub SOUL so the UI works end-to-end in dev without a key. Supports the "ship personality before API" development order and keeps the frontend testable offline.

10. **Multi-modal reactions — the LLM speaks in four channels, not one.**
    Every `/api/interact` reply carries a `reaction: { face, body, particles, sound }` object alongside the text. Rather than parsing emotion out of the reply, we let the LLM explicitly *choose* a face variant, a one-shot body gesture, a particle burst, and a procedural sound. Each channel maps to a client primitive (`triggerFace` → face patch overlay, `triggerReactionBody` → one-shot keyframe, burst → `EmotionOverlay`, `playSound` → Web Audio). Channels are independent — a reply can change only the face, or only play a sound, or do all four. Validation whitelists each field server-side (`parseReaction`) so a hallucinated value becomes `null` instead of breaking the render. Extensible: adding a new face/body/particle/sound is "add enum value + one case in the mapper + one keyframe" — no plumbing changes.

11. **Aliveness layer — posture, eye tracking, lip-sync (always-on, not reaction-driven).**
    The creature feels alive even when nothing is happening because four ambient signals run continuously:
    - **Per-mood posture** (`moodPosture` in `data.ts`): a static transform on an outer-outer wrapper in `PixelSprite` gives each mood a distinct rest silhouette (joyful stands tall, tired slumps, dissociating blurs). Cross-fades with a 400ms eased transition on mood change.
    - **Per-mood breath + ear cadence** (`moodBreathMs`, `moodEarTwitchMs`): breath duration varies 900ms (feral pants) to 4500ms (sleeping); ear twitch period varies 1.2s (alert) to 20s (asleep). The keyframe names stay static (Tailwind v4 won't strip them); only the duration is dynamic via template literals.
    - **Eye tracking** — eyes split into a separate translating `EyeLayer` sub-render. `pointermove` listener on `window` (rAF-throttled + integer-rounded for dedupe) feeds a ±4px drift. Chat-input focus glances toward the input. Every 4-8s an idle eye-dart fires for ~220ms (suppressed while a reaction face is pinned or input is focused).
    - **Lip-sync mouth** — when `push()` lands a `kind: "clau"` message, a dark mouth cell toggles every 110ms for a length-scaled duration (400ms + 25ms per char, capped 1.4s). The classic Tamagotchi beep-beep.

    A shared `reactionGenRef` counter bumps on every LLM reply so any in-flight self-clearing timers from a prior reaction become no-ops — newest reaction wins. `useReducedMotion()` hook is exported (not yet consumed) for Phase 4 screen-FX gating.

**What we explicitly did NOT do** (and why): no fine-tuning (Truth Terminal / Neuro-sama style — too slow for 4 days), no external vector DB service (Hindsight runs locally with embedded Postgres + local embeddings, so there's no cloud vector store in the loop), no voice/avatar (scope), no per-state image generation (cost/latency), no multi-agent Claude-to-Claude dialogue (Infinite Backrooms style — fun but out of scope).

### Frontend Pages
- `/` — Main page: creature display + interaction UI + activity feed
  - Pixel art creature that animates based on mood/stage
  - Text input to talk to the creature
  - Action buttons: Feed, Play, Poke
  - Stats bar: hunger, energy, happiness
  - Activity feed sidebar: last 20 interactions (scrolling)
  - Counter: "Alive for X days, Y hours | Z total visitors"

### Visual Design Direction
- **Aesthetic**: Retro pixel art meets modern web. Think GameBoy screen in a sleek modern frame.
- **Creature**: Simple pixel blob/creature (8-16 frames of animation). Changes appearance per stage and mood.
- **Background**: Dark theme, subtle scanline effect, CRT-like glow around the creature viewport
- **Typography**: Pixel/monospace font (`VT323`) for creature speech, `Space Grotesk` for UI, `JetBrains Mono` for code
- **Color palette** (actual values — source of truth):
  - Dark background: `#1c1a18`
  - LCD screen: `linear-gradient(#b8c48a, #9ca87a)` — Game Boy green
  - LCD ink: `#2e3a1f`
  - Orange accent: `#E8753B`
  - Dark orange shading: `#C44E12`
  - Cream belly: `#FFD9B8`
  - Accent yellow: `#ffd93b`
  - Paper: `rgba(255,243,230,1)`
- **The creature viewport**: Centered area styled like a Tamagotchi screen with rounded bezel

## Stage System

There are **two** stage systems that coexist — server is authoritative, client simulates locally as a fallback:

1. **Backend stage (SQLite, authoritative)** — derived from `total_interactions` via `STAGE_THRESHOLDS` in `src/lib/creature.ts`. The client reads this from `/api/state` into `serverStage` and renders it via the stage pill.
   - `egg`: retired — no egg art / no hatching ceremony; the creature starts as baby
   - `baby`: 0+
   - `child`: 100+ (currently maps to baby sprites on the client until we add child art)
   - `teen`: 300+
   - `adult`: 800+
2. **Client-side stage (simulated)** — derived from `age` (3.5s ticks) in the `useClau` hook inside `ClauApp.tsx`. Used as a local fallback for animation/ceremony triggering until the server stage arrives:
   - `baby`: age 0–300
   - `teen`: age 300–800
   - `adult`: age 800+

## Creature Behavior Rules
1. The creature starts as a Baby (egg stage retired). It evolves through child → teen → adult based on `total_interactions`.
2. When the creature evolves, it names itself (LLM generates a name based on personality).
3. **Server-side passive decay** (`settleStats()` in `db.ts`, applied on every `getCreature()` read): energy -0.8/min awake (+8/min while sleeping), hunger -1.2/min, happiness -0.4/min. Stats clamp 0-100. Not persisted on read — next `updateCreature()` commits the settled view.
4. Client-side decay also runs per 3.5s tick (separate layer for snappy UI feedback; values differ — see tune-game skill).
5. Feeding increases hunger by +20 (server). Playing increases happiness (+10), costs energy (-5). `pet` +6 happiness, `walk` +8 happiness -10 energy -5 hunger, `train` +5 happiness -8 energy.
6. Talking is the main interaction — it's how the creature learns and develops personality.
7. Every 30 interactions, trigger a "reflection" where the LLM rewrites the personality document.

## Development Phases

### Phase 1: Foundation (Day 1)
- [x] Project setup (Next.js, TypeScript, Tailwind, SQLite, Anthropic SDK)
- [x] Database schema + migration
- [x] Creature state management (CRUD operations) — `src/lib/db.ts`, `src/lib/creature.ts`
- [x] POST /api/interact endpoint with Anthropic integration — wired with reaction schema + reflection trigger
- [x] GET /api/state and GET /api/feed endpoints
- [x] Basic personality document system — `src/lib/prompts.ts`
- [x] Basic frontend: creature area + text input + stats — `src/components/clau/ClauApp.tsx`

### Phase 2: Personality & Visuals (Day 2) ✱ YOU ARE HERE
- [x] Pixel art creature sprites (per mood × stage) — `src/components/clau/forms.tsx`
- [x] CSS animations for creature (idle, happy, sad, eating, sleeping) — `src/app/globals.css`, `src/components/clau/overlays.tsx`
- [x] Stat bars with animations — in ClauApp LCD screen
- [x] Sound effects (8-bit bleeps via Web Audio API) — `src/lib/sound.ts` ← moved up from Phase 3
- [x] Evolution ceremony overlay (GSAP) — `src/components/clau/EvolutionCeremony.tsx`
- [x] Content moderation scaffold — `src/lib/moderation.ts`
- [x] Reflection scaffold — `src/lib/reflect.ts`
- [x] Personality reflection wired to real API — `POST /api/reflect` calls `reflectInternal()`; also fires internally every 30 interactions via `shouldReflect()` in the interact route
- [x] Animated reaction system (4-channel: face / body / particles / sound) — LLM returns a `reaction` object; client maps to `triggerFace`, `triggerReactionBody`, particle burst, and procedural sound
- [x] Face-patch expression overlay — multi-pixel mood/reaction face variants applied on top of base form grids (`applyFacePatch`, `FACE_PATCHES` in `forms.tsx`)
- [x] Aliveness layer — per-mood posture, mood-varying breath/ear cadence, cursor-tracking eyes, input-focus glance, periodic eye-dart, lip-sync mouth during CLAU speech
- [x] Activity feed UI backed by SQLite — chat polls `/api/feed?since=…` and merges cross-visitor interactions into the feed
- [x] Streaming interact replies — `/api/interact` streams SSE (meta/token/done); client renders ghost bubble as tokens arrive
- [x] Server-side passive stat decay (`settleStats`) + true partial SQL `updateCreature`
- [ ] Evolution system fully wired (naming ceremony content still stubby)

### Phase 3: Polish & Deploy (Day 3)
- [ ] CRT/retro visual effects on creature viewport
- [x] Sound effects (8-bit bleeps) — done in Phase 2
- [ ] Mobile responsive layout
- [x] Rate limiting (3s per IP, in-memory) — `RATE_LIMIT_MS` in `src/app/api/interact/route.ts`
- [ ] Deploy to Vercel/Fly.io
- [x] Dream system — `src/lib/dream.ts` + `POST /api/sleep`. Two-phase (consolidation summary → REM narrative). Triggered by energy-exhaustion, idle timeout (4h), interaction burst (15+ since last dream), or manual. Cooldown 60s. Dreams persisted to the `dreams` table.
- [x] Real-time broadcast layer — `src/lib/broadcast.ts` (pub/sub) + `src/lib/heartbeat.ts` (ambient beat loop) + `GET /api/stream` (SSE). Replaces 3s polling; every viewer sees the same ambient beats + cross-visitor interactions.

### Phase 4: Demo & Submit (Day 4)
- [ ] Record demo video
- [ ] Final bug fixes
- [ ] Submit

## File Structure
```
globlet/
├── CLAUDE.md
├── package.json
├── tsconfig.json
├── next.config.ts
├── .env.local              # ANTHROPIC_API_KEY (+ optional overrides)
├── .env.local.example
├── .claude/
│   ├── agents/
│   │   ├── gameplay-programmer.md
│   │   ├── ui-programmer.md
│   │   └── technical-artist.md
│   └── skills/             # project-local slash commands
│       ├── improve-creature.md
│       ├── tune-game.md
│       └── polish-ui.md
├── research/               # precedent notes + feed-eval screenshots (untracked)
├── src/
│   ├── app/
│   │   ├── layout.tsx
│   │   ├── page.tsx
│   │   ├── globals.css     # all clau-* keyframes live here
│   │   └── api/
│   │       ├── interact/route.ts
│   │       ├── state/route.ts
│   │       ├── feed/route.ts
│   │       ├── reflect/route.ts
│   │       ├── sleep/route.ts   # manual/auto dream trigger
│   │       └── stream/route.ts  # SSE: ambient beats + cross-visitor interaction echoes
│   ├── lib/
│   │   ├── db.ts           # SQLite setup + queries (creature, interactions, dreams, seed SOUL loader)
│   │   ├── creature.ts     # Creature state management logic (stages, mood shifts, sleep, reflect gate)
│   │   ├── llm.ts          # LLM client (Anthropic SDK, prompt caching) + mock-mode fallback
│   │   ├── prompts.ts      # System prompts (interaction, reflection, ambient, dream, consolidation)
│   │   ├── sound.ts        # Web Audio API sound synthesis (playSound, setMuted)
│   │   ├── moderation.ts   # content moderation (input-side keyword blocklist)
│   │   ├── memory.ts       # Hindsight semantic memory client (retain/recall, no-op when unconfigured)
│   │   ├── memory-cache.ts # per-visitor warm cache for Hindsight recall (5min TTL, async warming)
│   │   ├── reflect.ts      # personality reflection + Hindsight echo recall
│   │   ├── dream.ts        # sleep/dream cycle (consolidation + REM phases, cooldown, trigger rules)
│   │   ├── heartbeat.ts    # ambient beat loop (server-side creature "thinking out loud")
│   │   └── broadcast.ts    # in-process pub/sub for SSE fan-out
│   ├── components/
│   │   └── clau/           # Active frontend
│   │       ├── ClauApp.tsx            # Main app: LCD screen, chat feed, tweaks panel
│   │       ├── data.ts                # Colors, moods, dialogue, fake viewers
│   │       ├── forms.tsx              # Pixel sprite renderer + form shapes
│   │       ├── overlays.tsx           # Action animations + emotion overlays
│   │       └── EvolutionCeremony.tsx  # GSAP evolution overlay
│   └── types/
│       └── index.ts
├── public/
│   └── sprites/
├── scripts/
│   ├── reset-creature.mjs      # `npm run reset` — wipes the SQLite row back to seed
│   └── backfill-hindsight.mjs  # one-shot backfill of existing interactions into Hindsight
└── data/
    ├── globlet.db     # SQLite database file (gitignored)
    └── seed/
        └── soul.md         # Starting SOUL — loaded into DB on first run
```

## Key Prompts

### Creature Response Prompt (used for every interaction)

Authoritative source: `src/lib/prompts.ts` → `buildInteractionSystemPrompt()`. The prompt injects the SOUL doc at the top (stable prefix → Anthropic cache hit), then adds stat-grounded mood directives (`buildMechanicalStateLine`) and the 4-channel reaction schema. The user prompt appends `buildStatGroundingLine` for critical stat extremes (e.g. starving, barely awake), keeping stat-truth close to the question.

Response JSON schema the LLM returns:
```json
{
  "response": "your in-character response",
  "mood": null | "content" | "joyful" | "affectionate" | "hungry" | "tired" | "sad" | "sleeping" | "bored" | "curious" | "feral" | "thoughtful" | "vibing" | "smug" | "melancholy" | "plotting" | "dissociating" | "cozy" | "cranky",
  "mood_shift": "none | happier | sadder | more_excited | more_anxious | more_chaotic",
  "learned_something": null,
  "personality_deltas": { "curious": 0, "humorous": 0, "philosophical": 0, "chaotic": 0, "affectionate": 0 },
  "reaction": {
    "face": "soft | starry | wink_l | wink_r | squint | wide | swirl | tear | smile | frown | scrunch | blush | unamused | null",
    "body": "hop | lean_in | bow | spin | shiver | wiggle | nuzzle | null",
    "particles": "hearts | sparks | confetti | question_marks | exclaim | zzz | null",
    "sound": "chirp | purr | sigh | giggle | gasp | null"
  }
}
```

`mood` is preferred over `mood_shift` — when present and valid, server uses it directly. `mood_shift` is the fallback for backward compat. Three new face values (`scrunch`, `blush`, `unamused`) added to the enum.

Server validates each reaction field against its enum in `parseReaction()` (`src/app/api/interact/route.ts`). Unknown values → `null`. The client dispatches each channel via `triggerFace`, `triggerReactionBody`, a particle burst, and `playSound`. Channels are independent — the LLM can use all four, some, or none.

### Personality Reflection Prompt (every 30 interactions)
```
[System]
You are the consciousness of Globlet, reflecting on your recent experiences.
Review the last 30 interactions and your current personality document.
Rewrite your personality document to reflect what you've learned, how you've changed,
and what matters to you now. This document defines who you are.

Be specific. Mention visitors by name if they were memorable. Note new words you learned,
opinions you formed, fears you developed, things that made you happy.
Your personality should feel like it GREW, not like it was rewritten from scratch.

Current personality document:
{current_personality_document}

Last 30 interactions:
{interactions}

Write the updated personality document.
```

## Environment Variables
```
ANTHROPIC_API_KEY=...                # required for real responses
ANTHROPIC_FAST_MODEL=claude-haiku-4-5   # optional override (interact)
ANTHROPIC_REFLECT_MODEL=claude-haiku-4-5  # optional override (reflection — bump to claude-sonnet-4-6 for richer rewrites)

# Hindsight semantic memory (optional — creature runs fine on SOUL alone without it)
HINDSIGHT_BASE_URL=http://localhost:8888
HINDSIGHT_BANK_ID=globlet-global
HINDSIGHT_API_KEY=...                # Hindsight's own LLM provider key (separate from ANTHROPIC_API_KEY)

NEXT_PUBLIC_DEMO_MODE=false          # set true to silence fake viewer chatter for live demos
```

Without `ANTHROPIC_API_KEY` the creature falls back to mock responses so the UI still works during dev.

## Model IDs
- Fast interactions: `claude-haiku-4-5` (default — cheap, fast, 200K context)
- Reflection (~every 30 interactions): `claude-haiku-4-5` (default); set `ANTHROPIC_REFLECT_MODEL=claude-sonnet-4-6` for richer SOUL rewrites
- Prompt caching: both tiers use `cache_control: { type: "ephemeral" }` on the SOUL prefix — minimum cacheable prefix is 4096 tokens on Haiku 4.5

## Sound System

Procedural 8-bit audio lives in `src/lib/sound.ts`. No MP3/WAV/OGG files — every tone is synthesized via the Web Audio API on demand.

**Public API:**
- `playSound(kind)` — plays a named sound. `kind` is one of: `feed`, `play`, `pet`, `clean`, `train`, `walk`, `sleep`, `wake`, `chat`, `evolution`.
- `setMuted(val)` — toggles mute globally; persists to `localStorage` under `clau:muted`.
- `loadMutedPref()` — reads the persisted mute pref on mount (use in a `useEffect`).
- `isMuted()` — current mute state.

**How it works:** A lazy `AudioContext` is created on first sound (browsers block autoplay until user gesture). Each sound is a short `seq()` of square/triangle/sine oscillators with a tiny attack/decay envelope. To add a new sound, add a case to the `switch` in `playSound` and call `seq([freq1, freq2, ...], spacing, duration, waveform, vol)`.

**Do NOT add audio files to `public/`.** The "no external audio assets" rule is part of the aesthetic.

## Claude Code Agents

Three project-specific subagents live in `.claude/agents/`. Invoke them (or let Claude Code pick them up automatically) when the work matches their domain:

### `gameplay-programmer`
**Invoke when:** tuning stats, adding a new action type, adjusting decay curves, fixing creature state/mood logic, wiring up the interact/reflect API routes.
**Touches:** `src/lib/creature.ts`, `src/components/clau/ClauApp.tsx` (`useClau` hook), `src/app/api/interact/route.ts`, `src/app/api/reflect/route.ts`.

### `ui-programmer`
**Invoke when:** adding UI components, fixing layout/responsive issues, adding new buttons/panels, wiring sound to UI, accessibility fixes.
**Touches:** `src/components/clau/ClauApp.tsx`, `src/app/globals.css`, `src/components/clau/overlays.tsx`.

### `technical-artist`
**Invoke when:** improving pixel sprites, adding new creature forms, tuning animation feel, improving particle effects, fixing animation performance.
**Touches:** `src/components/clau/forms.tsx`, `src/components/clau/overlays.tsx`, `src/app/globals.css`, `src/components/clau/data.ts`.

Project slash commands in `.claude/skills/` wrap these agents for common tasks: `/improve-creature`, `/tune-game`, `/polish-ui`.

## Important Notes
- This is a HACKATHON project. Favor speed over perfection.
- The creature must feel ALIVE. Personality > features.
- Keep the frontend charming and retro. The pixel art aesthetic is core to the identity.
- The creature should NEVER sound like a chatbot or AI assistant. It's a creature.
- Rate limit interactions to 1 per 3 seconds per IP to prevent abuse (`RATE_LIMIT_MS`, in-memory LRU per IP).
- SQLite file lives in `./data/globlet.db` and is gitignored. Local-only until we swap the persistence layer for deploy.

## Gotchas

- **Tailwind v4 strips bare `@keyframes`.** `src/app/globals.css` must contain a `@theme { }` block near the top. Without it, v4's tree-shaker removes every `@keyframes clau-*` rule and the creature becomes a silent statue (animations assigned but nothing running). A dev-only guard in `PixelSprite` logs a loud `console.error` if it detects this regression. Tailwind is pinned to exact `4.2.4` in `package.json` so a patch release can't silently change the stripper behavior.
- **Two stage systems still coexist.** Backend is authoritative (interaction-count-derived, `STAGE_THRESHOLDS`) and the client reads it as `serverStage` from `/api/state`; client-side stage (age-derived, ticks in `useClau`) is a local fallback until the server value lands. Keep both in sync when tuning thresholds — the evolution ceremony fires from the client-side value.
- **Chrome DevTools MCP profile lock.** If the dev loop freezes on `mcp__chrome-devtools__*` calls, another process may hold `~/.cache/chrome-devtools-mcp/chrome-profile`. `pkill -f "chrome-devtools-mcp/chrome-profile"` unsticks it (that profile has no real user data).
