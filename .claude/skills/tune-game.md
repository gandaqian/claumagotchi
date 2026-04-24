---
name: tune-game
description: Invoke the gameplay-programmer agent to balance stats, add actions, adjust stage thresholds, or fix creature behavior. Use when the creature decays too fast/slow, moods don't change, or a new action is needed.
---

# /tune-game

Invoke the **`gameplay-programmer`** agent (defined in `.claude/agents/gameplay-programmer.md`) to tune Globlet's mechanics — stat curves, action effects, mood derivation, stage transitions.

## When to use
- Hunger / energy decays too fast or too slow
- Mood never changes, or changes too erratically
- A new action type is needed (e.g. `sing`, `scold`, `gift`)
- Stage transitions feel off (creature hits adult too fast)
- Sleep/wake behavior is broken or feels bad
- Rate limit / interaction lifecycle needs tweaking

## Files it touches
- `src/lib/creature.ts` — `STAGE_THRESHOLDS`, `nextStage`, `applyMoodShift`, `isAsleep`, `shouldReflect`, `applyPersonalityDeltas`
- `src/components/clau/ClauApp.tsx` — the `useClau` hook: `tick()`, `act()`, client-side stage derivation from `age`
- `src/app/api/interact/route.ts` — interaction lifecycle, mood updates, rate limit
- `src/app/api/reflect/route.ts` — triggers reflection every 30 interactions
- `src/app/api/sleep/route.ts` + `src/lib/dream.ts` — sleep/dream cycle thresholds (`BURST_THRESHOLD`, `IDLE_MINUTES`, `COOLDOWN_SECONDS`)
- `src/lib/heartbeat.ts` — ambient beat cadence (server-side creature idle loop)

## Key constants (current values — source of truth)

### Server-side passive decay (`settleStats()` in `db.ts`, applied on every `getCreature()` read)
| Stat      | Awake          | Sleeping       |
|-----------|---------------:|---------------:|
| energy    | -0.8/min       | +8/min (regen) |
| hunger    | -1.2/min       | -1.2/min       |
| happiness | -0.4/min       | -0.4/min       |

Rates: energy 100→0 in ~2h awake; sleeping regen 0→100 in ~12min; hunger 100→0 in ~80min.
Not persisted on read — committed by next `updateCreature()`.

### Client-side stat decay (`useClau` in `ClauApp.tsx`, per 3.5s tick)
| Stat   | Decay/tick | While sleeping |
|--------|-----------:|----------------|
| hunger | 0.7        | 0.25           |
| joy    | 0.35       | —              |
| energy | 0.45       | +2.2 (regen)   |
| bond   | never decays | —            |

### Action stat deltas (client-side)
| Action | hunger | joy | energy | bond |
|--------|-------:|----:|-------:|-----:|
| feed   | +28    | —   | —      | —    |
| play   | —      | +22 | -10    | +    |
| train  | —      | +10 | —      | +    |
| walk   | —      | +16 | -18    | +    |
| clean  | —      | +8  | —      | —    |
| chat   | —      | —   | —      | +    |
| pet    | —      | —   | —      | +    |

### Stage thresholds
- **Client-side (age ticks, in `ClauApp.tsx`):** baby 0–300, teen 300–800, adult 800+
- **Backend (total_interactions, in `creature.ts`, authoritative):** egg retired (kept in enum, unreachable), baby 0+, child 100+, teen 300+, adult 800+

### Dream/sleep thresholds (`src/lib/dream.ts`)
- `BURST_THRESHOLD = 15` interactions since last dream → auto-dream
- `IDLE_MINUTES = 240` (4h) idle → auto-dream
- `COOLDOWN_SECONDS = 60` between dreams (guards overlapping fire-and-forget triggers)

### Mood derivation priority (highest first)
`feral (<18 hunger)` > `hungry (<30)` > `joyful (joy>90 & bond>70)` > `cozy (bond>80)` >
`dissociating (energy<15)` > `tired (energy<25)` > `melancholy (joy<25)` > `bored (joy<40)` >
`affectionate (bond>65)` > `content`

### Reflection
- Fires every 30 interactions (`shouldReflect` in `creature.ts`).
- Rate limit: 1 interaction per 3 seconds per IP (`RATE_LIMIT_MS` in `src/app/api/interact/route.ts`).

## Example invocations
- `/tune-game hunger decays too fast — dial it back 30%`
- `/tune-game add a new "sing" action: +15 joy, +5 bond, no energy cost`
- `/tune-game the creature never reaches "joyful" — relax the joy>90 threshold`
- `/tune-game baby stage ends too quickly, push teen threshold to age 450`
- `/tune-game fix: creature wakes up with energy still 0`

## Constraints (strict)
- **All numeric thresholds live in named constants.** No magic numbers inline.
- **Stats clamp 0–100.** Never allow overflow/underflow.
- **Single shared global state.** SQLite row id=1 is the one creature — all visitors mutate it.
- **Ask the user before** shifting any decay curve by >20%, adding a new action (confirm stat deltas), or changing stage thresholds.

## How to test
1. Start dev server: `npm run dev` (**localhost:3100**).
2. In the chat, type `/stats` to print current stat values.
3. Let the creature sit idle and watch decay in real time (tick is 3.5s).
4. Trigger each affected action from the tweaks panel or quick commands; verify stat deltas match expected.
5. Force-age via the tweaks panel (if available) to confirm stage thresholds fire correctly.
6. For mood priority regressions: manually set stats via the tweaks panel and confirm the derived mood matches the priority table above.

## Handoff
Give the agent the user's request plus the current constant values you read. After the change, report the new values in a before/after table so the user can eyeball the impact.
