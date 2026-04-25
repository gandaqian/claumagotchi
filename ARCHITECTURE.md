# Globlet — Architecture Reference

> **Developer guide (how to work on this):** [CLAUDE.md](./CLAUDE.md)
> **Cognitive architecture (why it thinks the way it does):** [MINDCHITECTURE.md](./MINDCHITECTURE.md)

This document is the full technical reference for how Globlet is built. It covers data schemas, API contracts, memory architecture, system design decisions, visual design, and sound — the *what* and *how*.

---

## Tech Stack

| Layer | Technology | Why |
|---|---|---|
| Framework | Next.js 16 (App Router) | Frontend + API routes in one project; no separate backend needed |
| Language | TypeScript | Type safety across shared types (`src/types/index.ts`) |
| Styling | Tailwind CSS v4 (pinned `4.2.4`) + custom `clau-*` keyframes | v4 pinned exactly — patch releases can silently change keyframe tree-shaking behavior |
| Animations | CSS keyframes (primary) + GSAP (evolution ceremony overlay) | GSAP only for complex orchestrated sequences; CSS for all ambient animations |
| Audio | Web Audio API — procedural synthesis in `src/lib/sound.ts` | No audio files; every tone synthesized at runtime; matches pixel-art aesthetic |
| Database | SQLite via `better-sqlite3` | Single-file DB, zero infra; gitignored at `data/globlet.db` |
| AI | Anthropic SDK (`@anthropic-ai/sdk`) — `claude-haiku-4-5` per interaction, configurable to `claude-sonnet-4-6` for reflection | Haiku: ~1.5s p50 latency, cheap. Prompt caching via `cache_control: { type: "ephemeral" }` on SOUL prefix; cache-hit tokens billed ~10% of input rate |
| Semantic memory | Hindsight (`@vectorize-io/hindsight-client`) — local sidecar (Docker, port 8888) | Local embeddings (`BAAI/bge-small-en-v1.5`) + embedded Postgres; no external vector DB |
| Real-time | Server-Sent Events — `GET /api/stream` + in-process pub/sub (`src/lib/broadcast.ts`) | One open SSE connection per viewer; fan-out through a single broadcast channel |
| Dev server port | `3100` | Configured in `package.json`; do not change without updating all references |
| Deployment target | Fly.io or Railway (SQLite persists) | Vercel serverless does not persist SQLite — swap to Turso/Postgres before deploying there |

---

## Data Layer

### Database Location

`data/globlet.db` — gitignored. Created on first `npm run dev`. Reset with `npm run reset`.

### `creature` table — single row (id=1)

```sql
CREATE TABLE creature (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT,
  stage TEXT NOT NULL DEFAULT 'egg',
  age_hours INTEGER NOT NULL DEFAULT 0,
  total_interactions INTEGER NOT NULL DEFAULT 0,
  mood TEXT NOT NULL DEFAULT 'neutral',
  hunger INTEGER NOT NULL DEFAULT 50,
  energy INTEGER NOT NULL DEFAULT 80,
  happiness INTEGER NOT NULL DEFAULT 50,
  personality TEXT NOT NULL DEFAULT '{"curious":50,"humorous":50,"philosophical":50,"chaotic":50,"affectionate":50}',
  personality_document TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  last_interaction_at TEXT NOT NULL
);
```

`personality` is stored as JSON text. `personality_document` is the SOUL markdown doc.

### `interactions` table

```sql
CREATE TABLE interactions (
  id TEXT PRIMARY KEY,
  visitor_name TEXT NOT NULL,
  action_type TEXT NOT NULL,   -- talk | feed | play | poke | ignore | pet | clean | walk | train | sleep
  message TEXT,                -- present on talk only
  creature_response TEXT,
  mood_before TEXT NOT NULL,
  mood_after TEXT NOT NULL,
  created_at TEXT NOT NULL
);
```

### `dreams` table

```sql
CREATE TABLE dreams (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  phase TEXT NOT NULL,               -- "consolidation" | "rem"
  content TEXT NOT NULL,
  trigger_reason TEXT NOT NULL,      -- "energy" | "idle" | "burst" | "manual"
  inspired_by_interaction_ids TEXT   -- JSON array of interaction IDs
);
```

---

## Personality Document System — SOUL

The creature's identity lives in `creature.personality_document` (TEXT) — a sectioned markdown document injected at the **top** of every LLM system prompt with `cache_control: { type: "ephemeral" }`. Anthropic caches this prefix for 5 min; cache-hit tokens cost ~10% of input rate.

**Section structure** (preserved across reflections):

```
## Identity       — who the creature is, positive self-knowledge
## Voice          — how it speaks
## Opinions       — formed views (starts empty, fills over time)
## Memorable Visitors
  <!-- memory-trail -->
  <!-- /memory-trail -->  ← append-only block; reflection is forbidden to edit existing entries
## Catchphrases   — phrases that stuck
## Fears & Joys   — formed from interactions
## Current Mood   — narrative description of current emotional state
## Hard Limits    — content rules, preserved verbatim across reflections
```

**Seed SOUL:** `data/seed/soul.md` — loaded into the DB once on first run (when `personality_document` is empty). After that, the DB is authoritative and the seed file is never consulted again. "Reset the creature" = clear `personality_document`, run `npm run reset`.

**Reflection:** fires every 30 interactions (`shouldReflect()` in `src/lib/creature.ts`). Calls `src/lib/reflect.ts` which pulls up to 20 semantic echoes from Hindsight, rewrites the SOUL, and persists it. Reflection model configurable via `ANTHROPIC_REFLECT_MODEL`.

---

## API Reference

### `POST /api/interact`

Streams SSE (events: `meta` → interaction id; `token` → streamed reply chars; `done` → full JSON payload + updated state).

Supported `action` values: `talk`, `feed`, `play`, `poke`, `ignore`, `pet`, `clean`, `walk`, `train`, `sleep`.

Request body:
```json
{ "action": "talk", "message": "hello", "visitor_name": "Marco" }
```

`done` event payload:
```json
{
  "interactionId": "uuid",
  "response": "...",
  "mood": "affectionate",
  "reaction": { "face": "smile", "body": "hop", "particles": "hearts", "sound": "purr" },
  "noticing": "the warmth from last turn hasn't faded.",
  "personality_deltas": { "curious": 1, "humorous": 0, "philosophical": 0, "chaotic": 0, "affectionate": 2 },
  "updatedState": { ...creature fields... }
}
```

Rate limit: 1 request per 3 seconds per IP (`RATE_LIMIT_MS` in `src/app/api/interact/route.ts`).

Publishes an `interaction` event to the broadcast channel so every SSE viewer receives it.

### `GET /api/state`

Returns current creature state. Also boots the ambient heartbeat loop on first call.

### `GET /api/feed`

Returns last 30 interactions. Accepts `?since=ISO_TIMESTAMP` for incremental polls.

### `POST /api/reflect`

Manually triggers personality reflection. Called internally every 30 interactions.

### `POST /api/sleep`

Triggers a sleep/dream cycle.

```json
{ "reason": "energy" }   // "energy" | "idle" | "burst" | "manual"
```

Two-phase cycle defined in `src/lib/dream.ts`: consolidation (factual summary) → REM (surreal narrative). Output persisted to `dreams` table.

### `GET /api/stream`

Server-Sent Events stream. Each viewer gets:
- `interaction` events — cross-visitor interactions in real time
- `ambient` events — heartbeat loop outputs (creature "thinking aloud")

Boots the heartbeat on first connection.

### `GET /api/tts` / `POST /api/tts`

Proxies to the Kokoro-FastAPI sidecar. `GET ?text=...` is the hot path used by `<audio src=...>`; `POST { text }` is for debugging. Returns `audio/mpeg` (chunked) or `503 { "error": "tts_unavailable" }` when the sidecar is unreachable. Rate-limited at 3s per IP. Server trims input to the first sentence (or 80 chars) before synthesis — see `trimForVoice()` in `src/app/api/tts/route.ts`. Voice / speed / model / format are env-tunable (`KOKORO_VOICE`, `KOKORO_SPEED`, `KOKORO_MODEL`, `KOKORO_FORMAT`).

---

## Memory System

The creature has two memory layers:

### 1. Persona Memory — SOUL doc
Who the creature *is*. Rewrites every 30 interactions via reflection. See SOUL section above.

### 2. Episodic Memory — Hindsight
What the creature *remembers*. Every successful interaction is retained fire-and-forget into the Hindsight bank (`retainMemory()` in `src/lib/memory.ts`). Failures are logged, never surfaced.

**Recall happens in three places:**

#### Per-interaction hot path (`src/app/api/interact/route.ts`)
Two fast channels, never blocking on full semantic recall:
1. **Keyword lookup** (`listMemoriesKeyword()`, 400ms timeout) — named-entity recall for the current turn
2. **Warm session cache** (`readSessionCache()` in `src/lib/memory-cache.ts`) — up to 5 semantic memories pre-populated async on prior turns. TTL: 5 min. Rewarm throttled to 45s per visitor key (prevents Hindsight's single-concurrent LLM from queuing).

Up to 3 deduped memories from both channels are injected *after* the SOUL prefix (the SOUL must stay first for Anthropic's cache hit).

#### Post-turn warm (`warmSessionCache()`, fire-and-forget)
Full semantic recall (5-6s) runs here, populating the cache for the *next* turn. The chat path is never blocked.

#### Reflection (every 30 interactions, `src/lib/reflect.ts`)
Concatenates the last-30 messages+responses into a query, calls `recallMemories()` for up to 20 older semantic echoes, dedupes against recent IDs, hands them to the reflection prompt. This is how the creature keeps remembering a visitor from week 1 on week 4.

**Mock mode:** when `HINDSIGHT_BASE_URL` is unset, `src/lib/memory.ts` becomes a no-op stub (retain silently succeeds, recall returns `[]`). The UI works offline without the sidecar.

---

## Real-Time Layer (Broadcast / SSE)

**`src/lib/broadcast.ts`** — in-process pub/sub. Topics: `interaction`, `ambient`. Fan-out to all open SSE connections in the same process.

**`src/lib/heartbeat.ts`** — ambient beat loop. Runs server-side, generates creature "thinking aloud" messages on a timer. Calls the LLM with a lightweight ambient prompt every N seconds. Broadcasts `ambient` events. Boots on first `GET /api/stream` call (or `GET /api/state`).

**`GET /api/stream`** — one SSE connection per viewer. Client sends `?visitor_name=X` to get personalized context. Connection closes on client disconnect.

---

## Creature Logic

### Stage System

Two coexisting systems — server is authoritative:

**Backend (authoritative)** — derived from `total_interactions` via `STAGE_THRESHOLDS` in `src/lib/creature.ts`:
| Stage | Threshold |
|---|---|
| egg | *retired — never reached; creature starts as baby* |
| baby | 0+ |
| child | 100+ |
| teen | 300+ |
| adult | 800+ |

**Client-side (local fallback)** — derived from `age` ticks in `ClauApp.tsx`:
| Stage | Ticks |
|---|---|
| baby | 0–300 |
| teen | 300–800 |
| adult | 800+ |

The evolution ceremony fires from the client-side value. Keep both in sync when tuning thresholds.

### Stat Decay (Server-side)

`settleStats()` in `src/lib/db.ts` — applied on every `getCreature()` read. Not persisted until next `updateCreature()` call.

| Stat | Awake | Sleeping |
|---|---|---|
| energy | -0.8/min | +8/min |
| hunger | -1.2/min | -1.2/min |
| happiness | -0.4/min | -0.4/min |

Rates: energy 100→0 in ~2h awake; sleeping regen 0→100 in ~12min; hunger 100→0 in ~80min.

### Stat Decay (Client-side)

`useClau` in `ClauApp.tsx`, per 3.5s tick:

| Stat | Decay/tick | While sleeping |
|---|---|---|
| hunger | 0.7 | 0.25 |
| joy | 0.35 | — |
| energy | 0.45 | +2.2 (regen) |
| bond | never decays | — |

### Action Stat Deltas (Client-side)

| Action | hunger | joy | energy | bond |
|---|---|---|---|---|
| feed | +28 | — | — | — |
| play | — | +22 | -10 | + |
| train | — | +10 | — | + |
| walk | — | +16 | -18 | + |
| clean | — | +8 | — | — |
| chat | — | — | — | + |
| pet | — | — | — | + |

### Mood Derivation

Priority table (highest first), computed deterministically from `hunger/joy/energy/bond` every 3.5s tick in `ClauApp.tsx` (`deriveMood()`):

`feral (<18 hunger)` > `hungry (<30)` > `joyful (joy>90 & bond>70)` > `cozy (bond>80)` >
`dissociating (energy<15)` > `tired (energy<25)` > `melancholy (joy<25)` > `bored (joy<40)` >
`affectionate (bond>65)` > `content`

**The LLM responds to the mood; it does not choose it.** Mood drives visual animations and needs to be instant — no API call.

### Dream / Sleep Thresholds (`src/lib/dream.ts`)

| Constant | Value |
|---|---|
| `BURST_THRESHOLD` | 15 interactions since last dream → auto-dream |
| `IDLE_MINUTES` | 240 (4h) idle → auto-dream |
| `COOLDOWN_SECONDS` | 60 between dreams |

### Personality Deltas

Each LLM interaction response includes `personality_deltas: {curious, humorous, philosophical, chaotic, affectionate}: -2..+2`. Applied immediately and persisted. Reflection (every 30 interactions) rewrites the SOUL narrative from the accumulated numeric state.

---

## LLM Integration

### Model Configuration

| Use case | Default | Override env var |
|---|---|---|
| Per-interaction | `claude-haiku-4-5` | `ANTHROPIC_FAST_MODEL` |
| Reflection | `claude-haiku-4-5` | `ANTHROPIC_REFLECT_MODEL` (set to `claude-sonnet-4-6` for richer SOUL rewrites) |

Both tiers use `cache_control: { type: "ephemeral" }` on the SOUL prefix. Minimum cacheable prefix on Haiku 4.5: 4096 tokens.

### Interaction Response Schema (LLM output)

```json
{
  "response": "string — in-character reply",
  "mood": "content|joyful|affectionate|hungry|tired|sad|sleeping|bored|curious|feral|thoughtful|vibing|smug|melancholy|plotting|dissociating|cozy|cranky|null",
  "mood_shift": "none|happier|sadder|more_excited|more_anxious|more_chaotic",
  "learned_something": null,
  "personality_deltas": { "curious": 0, "humorous": 0, "philosophical": 0, "chaotic": 0, "affectionate": 0 },
  "noticing": "string|null — higher-order self-observation, ~1 in 4 turns",
  "reaction": {
    "face": "soft|starry|wink_l|wink_r|squint|wide|swirl|tear|smile|frown|scrunch|blush|unamused|null",
    "body": "hop|lean_in|bow|spin|shiver|wiggle|nuzzle|null",
    "particles": "hearts|sparks|confetti|question_marks|exclaim|zzz|null",
    "sound": "chirp|purr|sigh|giggle|gasp|null"
  }
}
```

`mood` is preferred over `mood_shift`. Server validates each reaction field against its enum in `parseReaction()` (`src/app/api/interact/route.ts`). Unknown values → `null`. The `noticing` field (L4 higher-order noticing) renders as a faint italic sub-line under the reply bubble.

### Prompt Architecture

1. **SOUL doc** (cached prefix, top of system prompt) — stable identity; Anthropic cache hits on this
2. **Stat-grounded mood directive** (`buildMechanicalStateLine()` in `src/lib/prompts.ts`) — attention spotlight + why-I-feel; ~50 tokens
3. **Visitor context** (`buildVisitorContextBlock()`) — returning visitor recognition; injected in uncached slot so it never invalidates the SOUL prefix
4. **Recalled memories** (up to 3, injected after SOUL) — from keyword lookup + warm session cache
5. **User message** — with stat-grounding line appended for critical extremes (starving, barely awake)

---

## Frontend Architecture

### Key Components

| File | Responsibility |
|---|---|
| `src/components/clau/ClauApp.tsx` | Main app: LCD screen, chat feed, tweaks panel, `useClau` hook (tick loop, act, stat derivation) |
| `src/components/clau/forms.tsx` | Pixel sprite renderer (`PixelSprite`), form grids, `applyFacePatch`, `FACE_PATCHES`, eye tracking |
| `src/components/clau/overlays.tsx` | `EmotionOverlay` (ambient + one-shot particles), `ActionAnim` |
| `src/components/clau/data.ts` | `moodBodyAnim()`, `moodPosture()`, `moodBreathMs()`, `moodEarTwitchMs()`, `MOOD_FACES`, dialogue data |
| `src/components/clau/MemoryPill.tsx` | Memory recall indicator pill |
| `src/components/clau/EvolutionCeremony.tsx` | GSAP evolution overlay |
| `src/app/globals.css` | All `clau-*` keyframes; requires `@theme {}` block (see Gotchas in CLAUDE.md) |

### Pixel Sprite Layer Nesting (do not flatten)

1. **Posture wrapper (outermost)** — static per-mood transform from `moodPosture(mood)`; 400ms eased transition on mood change
2. **Outer wrapper** — mood body animation from `moodBodyAnim(mood)`; replaced by `actionBodyAnim(kind)` or `reactionBodyAnim(body)` during reactions
3. **Inner body div** — breath / hop-squash; duration varies by mood via `moodBreathMs(mood)` (900–4500ms); `transform-origin: 50% 100%`
4. **Mouth cell** — rendered only when `mouthOpen` prop is true; toggles every 110ms for lip-sync during CLAU speech
5. **Eye layer** — split from body render; cursor-tracking (±4px), input-focus glance, idle dart every 4–8s
6. **Ear div** — micro twitch, period from `moodEarTwitchMs(mood)` (1.2s–20s)
7. **Face patches** — `applyFacePatch()` rewrites eye/mouth cells in the grid before rendering; blink always wins

### Visual Design Direction

**Aesthetic:** Retro pixel art meets modern web. GameBoy screen in a sleek modern frame.

**Color palette (source of truth — do not introduce new colors without discussion):**

| Token | Value | Use |
|---|---|---|
| Dark background | `#1c1a18` | Page background |
| LCD screen gradient | `linear-gradient(#b8c48a, #9ca87a)` | Creature viewport |
| LCD ink | `#2e3a1f` | Pixel cells, text on LCD |
| Orange body | `#E8753B` | Creature primary |
| Dark shading | `#C44E12` | Creature shadow/depth |
| Cream belly | `#FFD9B8` | Creature belly |
| Accent yellow | `#ffd93b` | Highlights, joy particles |
| Paper | `rgba(255,243,230,1)` | Card backgrounds |

**Typography:** `VT323` (pixel/monospace, creature speech) · `Space Grotesk` (UI) · `JetBrains Mono` (code)

---

## Sound System

Procedural 8-bit audio. No MP3/WAV/OGG files — all tones synthesized via Web Audio API. `src/lib/sound.ts`.

**Public API:**

```ts
playSound(kind: SoundKind): void  // 'feed'|'play'|'pet'|'clean'|'train'|'walk'|'sleep'|'wake'|'chat'|'evolution'
setMuted(val: boolean): void       // persists to localStorage 'clau:muted'
loadMutedPref(): void              // call in useEffect on mount
isMuted(): boolean
```

**Implementation:** Lazy `AudioContext` created on first sound (browser autoplay policy). Each sound is a short `seq()` of square/triangle/sine oscillators with attack/decay envelope. To add a sound: add a case to the switch in `playSound`, call `seq([freq1, freq2, ...], spacing, duration, waveform, vol)`.

---

## Voice / TTS

`src/lib/voice.ts` (client) + `src/app/api/tts/route.ts` (server). Two-tier fallback: Kokoro-FastAPI primary, Web Speech API fallback when Kokoro 503s.

**Public client API:**

```ts
speak(text: string): void          // sanitize → cancel previous → /api/tts
cancelSpeech(): void                // pause + clear src + speechSynthesis.cancel()
resetKokoroProbe(): void            // clear sticky 503 probe
```

**Firing rule.** Voice fires *only* on chat-reply done frames (per-visitor SSE). Ambient heartbeat beats SSE-broadcast to every connected viewer, so they're rendered as text + face/body/particles/sound but **never** spoken — speaking them would put all viewer tabs into chorus mode.

**Latency model.** Kokoro buffers the entire MP3 then emits it; first body byte arrives at synthesis-end, despite `stream: true`. Latency therefore scales linearly with input length. The proxy (`src/app/api/tts/route.ts`) trims to the first sentence or 80 chars in `trimForVoice()` before forwarding to Kokoro — that bounds typical replies at ~1.6–2.1s on Mac Docker (~half on Linux VPS). The full reply still renders silently in the chat bubble.

**Mute integration.** Same `clau:muted` localStorage key drives `playSound` and `speak`. `setMuted(true)` calls `window.speechSynthesis.cancel()` defensively; `cancelSpeech()` (wired to mute toggle in `ClauApp.tsx`) pauses the active `<audio>` and revokes its src.

**Sidecar.** `docker-compose.yml` runs `ghcr.io/remsky/kokoro-fastapi-cpu` on port 8880 (ONNX, ~85MB model, ~350–500MB RAM). Healthcheck pings `/v1/models`. Without the sidecar, `voice.ts` falls back to `SpeechSynthesisUtterance` (rate 0.95, pitch 1.25, prefers Samantha/Karen/Google UK Female).

---

## Architectural Decisions — Self-Evolving Agent

The full rationale for the 11 key design choices:

**1. SOUL as a pinned markdown document, not a vector store.**
The personality lives in `creature.personality_document` (plain TEXT, sectioned markdown). Injected at the top of every system prompt with `cache_control: { type: "ephemeral" }`. Why: human-readable, trivially editable for debugging, survives DB dumps, and hits Anthropic's 5-min prompt cache. Vector DBs add zero advantage at this scale.

**2. Append-only memory-trail inside the SOUL (agent journal semantics).**
The `<!-- memory-trail --> ... <!-- /memory-trail -->` block inside `Memorable Visitors` is strictly append-only — reflection is instructed never to edit existing entries, only to append, and to drop the oldest when the block exceeds 10. Identity continuity as a hard constraint, not a soft hope. Without this, model drift silently eats early visitor memories.

**3. Two-tier memory: pinned SOUL (always) + Hindsight semantic echoes (vector-retrieved).**
SOUL covers identity. Hindsight covers long-term episodic recall. Every 30 interactions, reflection builds a query from the last-30 interactions and pulls up to 20 older semantic echoes, then rewrites the SOUL with both in view. Per-interaction recall uses two fast channels that never block: keyword lookup (400ms timeout) and warm session cache. Full 5-6s semantic recall runs post-turn.

**4. Stats-derived mood, not LLM-inferred mood.**
Mood is computed by a deterministic priority table from `hunger/joy/energy/bond`. The LLM responds to the mood; it doesn't choose it. Reasons: (a) mood drives visual animations and needs instant (~3.5s tick, no API call); (b) we want mood stable and legible, not poetic; (c) the LLM's job is voice, not state.

**5. 5-axis personality deltas decoupled from SOUL rewrites.**
Each per-interaction LLM call returns `personality_deltas` (-2..+2). Applied immediately. Reflection rewrites the SOUL prose every 30 interactions. Two clocks: personality shifts continuously (numbers), identity narrative crystallizes periodically (prose).

**6. Two-model tier: fast for reply, optionally stronger for introspection.**
Per-interaction: `claude-haiku-4-5` (fast, cheap). Reflection: `claude-haiku-4-5` by default, bumpable to `claude-sonnet-4-6` via env var. Both tiers use explicit prompt caching on the SOUL prefix.

**7. Seed SOUL bootstraps from `data/seed/soul.md`.**
On first run (or blank `personality_document`), `src/lib/db.ts` loads the seed file into the DB. After that, the DB is authoritative. "Reset the creature" = `npm run reset`. The seed gives the creature a non-blank starting personality without hard-coding it in source.

**8. Moderation baked into system prompt + input-side blocklist.**
Inspired by the *Nothing, Forever* Twitch-ban incident: every interaction system prompt embeds explicit refusal rules (Hard Limits section in SOUL, preserved verbatim across reflections) plus `src/lib/moderation.ts` keyword-filters visitor input before it hits the LLM.

**9. Mock-mode fallback when `ANTHROPIC_API_KEY` is unset.**
`src/lib/llm.ts` ships canned interact stubs + a stub SOUL so the UI works end-to-end in dev without a key. Supports "ship personality before API" development order.

**10. Multi-modal reactions — 4-channel embodiment.**
Every reply carries `reaction: { face, body, particles, sound }`. The LLM *chooses* each channel explicitly rather than having emotion parsed from text. Each channel maps to a client primitive. Unknown values → `null` (server-side `parseReaction()` whitelist). Adding a new face/body/particle/sound = "add enum value + one case + one keyframe" — no plumbing changes.

**11. Always-on aliveness layer.**
Four ambient signals run continuously regardless of interaction: per-mood posture (static transform, 400ms eased transition), per-mood breath/ear cadence (breath 900ms–4500ms, ear twitch 1.2s–20s), cursor-tracking eyes (±4px, rAF-throttled), lip-sync mouth (110ms toggle, length-scaled duration). The creature feels alive between messages, not just during them.
