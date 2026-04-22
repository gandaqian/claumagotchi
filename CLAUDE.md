# Claumagotchi

## What is this?
A single, public AI creature that lives on the internet. Everyone in the world visits the **same** creature. It is powered by Claude and evolves its personality, appearance, memories, and quirks based on the collective interactions of all its visitors. Think: Twitch Plays Pokémon × Tamagotchi × a self-evolving AI character.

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
- **Styling**: Tailwind CSS v4 + custom pixel-art CSS animations
- **Database**: SQLite via better-sqlite3 — stores creature state, interaction log, personality document
- **AI**: Anthropic SDK (@anthropic-ai/sdk) — `claude-sonnet-4-6` for per-interaction responses (fast/cheap), `claude-opus-4-7` for personality reflection (deeper, called ~every 30 interactions)
- **Deployment**: Vercel or Fly.io (note: Vercel serverless does not persist SQLite files — use Fly.io/Railway or swap SQLite for Turso/Postgres before deploying)
- **Real-time**: Server-Sent Events (SSE) for live activity feed (stretch goal)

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
  "action_type": "talk | feed | play | poke | ignore",
  "message": "user's message if talk",
  "creature_response": "what the creature said back",
  "mood_before": "neutral",
  "mood_after": "happy",
  "created_at": "ISO timestamp"
}
```

### Personality Document System
The creature's "soul" is a text document that evolves over time. It is injected into every Claude API call as part of the system prompt. It gets rewritten every 30 interactions by a "reflection" call made with Opus 4.7:

```
You are Claumagotchi, a digital creature that lives on the internet.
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
- `POST /api/interact` — Send an action (talk/feed/play/poke) to the creature. Returns creature response + updated state.
- `GET /api/state` — Get current creature state (for rendering the UI)
- `GET /api/feed` — Get the last 30 interactions (public activity feed)
- `POST /api/reflect` — Trigger personality reflection (called internally every 30 interactions)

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
- **Typography**: Pixel/monospace font for creature speech, clean sans-serif for UI
- **Color palette**: Dark background (#0a0a0a), green/teal creature viewport (#0d1117 with #00ff88 accents), warm accent for interactions
- **The creature viewport**: Centered, 400x400px area styled like a Tamagotchi screen with rounded bezel

## Creature Behavior Rules
1. The creature starts as an Egg. After 20 interactions, it hatches into a Baby.
2. Evolution thresholds: Baby→Child (100 interactions), Child→Teen (300), Teen→Adult (800)
3. When the creature evolves, it names itself (Claude generates a name based on personality)
4. Hunger decreases by 1 every 10 minutes. If it hits 0, mood becomes "sad" and happiness drops.
5. Energy decreases by 1 every 15 minutes. If it hits 0, creature falls asleep (won't respond until energy > 20).
6. Feeding increases hunger by 20. Playing increases happiness by 10 but decreases energy by 5.
7. Talking is the main interaction — it's how the creature learns and develops personality.
8. Every 30 interactions, trigger a "reflection" where Claude rewrites the personality document.

## Development Phases

### Phase 1: Foundation (Day 1) ✱ YOU ARE HERE
- [x] Project setup (Next.js, TypeScript, Tailwind, SQLite, Anthropic SDK)
- [x] Database schema + migration
- [ ] Creature state management (CRUD operations)
- [ ] POST /api/interact endpoint with Claude integration
- [ ] GET /api/state and GET /api/feed endpoints
- [ ] Basic personality document system
- [ ] Basic frontend: creature area + text input + stats

### Phase 2: Personality & Visuals (Day 2)
- [ ] Personality reflection system (every 30 interactions)
- [ ] Pixel art creature sprites (per mood × per stage)
- [ ] CSS animations for creature (idle, happy, sad, eating, sleeping)
- [ ] Evolution system (stage transitions with naming ceremony)
- [ ] Activity feed UI
- [ ] Stat bars with animations

### Phase 3: Polish & Deploy (Day 3)
- [ ] CRT/retro visual effects on creature viewport
- [ ] Sound effects (8-bit bleeps, optional/muted by default)
- [ ] Mobile responsive layout
- [ ] Rate limiting (prevent spam)
- [ ] Deploy to Vercel/Fly.io
- [ ] Dream system: every 6 hours creature "sleeps" and generates a dream narrative

### Phase 4: Demo & Submit (Day 4)
- [ ] Record demo video
- [ ] Final bug fixes
- [ ] Submit

## File Structure
```
claumagotchi/
├── CLAUDE.md
├── package.json
├── tsconfig.json
├── next.config.ts
├── .env.local              # ANTHROPIC_API_KEY
├── .env.local.example
├── src/
│   ├── app/
│   │   ├── layout.tsx
│   │   ├── page.tsx
│   │   ├── globals.css
│   │   └── api/
│   │       ├── interact/route.ts
│   │       ├── state/route.ts
│   │       ├── feed/route.ts
│   │       └── reflect/route.ts
│   ├── lib/
│   │   ├── db.ts           # SQLite setup + queries
│   │   ├── creature.ts     # Creature state management logic
│   │   ├── claude.ts       # Anthropic API wrapper
│   │   └── prompts.ts      # System prompts for creature personality
│   ├── components/
│   │   ├── CreatureView.tsx
│   │   ├── InteractionPanel.tsx
│   │   ├── StatsBar.tsx
│   │   ├── ActivityFeed.tsx
│   │   └── CreatureScreen.tsx
│   └── types/
│       └── index.ts
├── public/
│   └── sprites/
└── data/
    └── claumagotchi.db     # SQLite database file (gitignored)
```

## Key Prompts

### Creature Response Prompt (used for every interaction)
```
[System]
{personality_document}

You are responding to a visitor's interaction. Stay in character.
Your response must be short (1-3 sentences max). You are a small creature, not an AI assistant.
Express emotion. Be quirky. Use any catchphrases you've developed.
Never break character. Never mention being an AI, an LLM, or Claude.
If you're hungry, complain about it. If you're sleepy, yawn in your response.
If this visitor is being mean, react authentically (sad, confused, or defiant depending on your personality).

Respond in JSON:
{
  "response": "your in-character response",
  "mood_shift": "none | happier | sadder | more_excited | more_anxious | more_chaotic",
  "learned_something": null | "brief description of something new you learned from this interaction",
  "personality_deltas": { "curious": 0, "humorous": 0, "philosophical": 0, "chaotic": 0, "affectionate": 0 }
}
```

### Personality Reflection Prompt (every 30 interactions)
```
[System]
You are the consciousness of Claumagotchi, reflecting on your recent experiences.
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
ANTHROPIC_API_KEY=sk-ant-...
```

## Model IDs
- Fast interactions: `claude-sonnet-4-6`
- Reflection (~every 30 interactions): `claude-opus-4-7`
- Cheaper fallback (optional): `claude-haiku-4-5-20251001`

## Important Notes
- This is a HACKATHON project. Favor speed over perfection.
- The creature must feel ALIVE. Personality > features.
- Keep the frontend charming and retro. The pixel art aesthetic is core to the identity.
- The creature should NEVER sound like a chatbot or AI assistant. It's a creature.
- Rate limit interactions to 1 per 5 seconds per IP to prevent abuse.
- SQLite file lives in `./data/claumagotchi.db` and is gitignored. Local-only until we swap the persistence layer for deploy.
