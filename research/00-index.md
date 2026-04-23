# Claumagotchi — Research Index

Hackathon window: 4 days. Stack locked: Next.js 16 + SQLite + Anthropic SDK (Sonnet 4.6 / Opus 4.7). This folder is intel, not a plan — synthesized from three parallel research passes.

## Files
- `01-claude-code-buddy.md` — what the `/buddy` slash command was, why it's not useful to us.
- `02-ai-creature-precedents.md` — 10 AI/LLM creature projects, ranked "Top 5 things to steal."
- `03-pixel-ui-tech.md` — concrete Day-2 visual stack (render, CRT, fonts, assets).

## TL;DR for the team

### 1. Ship personality before pixels
Truth Terminal and AI Dungeon are the two case studies that matter. Neither won on visuals — they won on a **believable, persistent voice**. Our `personality_document` + 30-interaction reflection loop is already the right primitive. What we're missing:
- **Lore cards table** (AI Dungeon pattern): `{trigger_keyword, fact}` matched via SQL `LIKE` on visitor input, injected into the prompt. No vector DB needed.
- **Explicit obsessions + catchphrases lists** maintained by the reflection pass. Every response tries to weave one in. This is the Truth Terminal trick — it's what makes the creature feel *like a person with a history*, not a chatbot.

### 2. Two spec gaps that will bite us in public
Flagging both because we launch to the internet:
- **Concurrency.** What happens when 50 people hit `/api/interact` at once? Twitch Plays Pokémon answered with anarchy/democracy modes. We need at minimum a serial queue per creature so state updates don't race.
- **Moderation.** Nothing, Forever got Twitch-banned within weeks for transphobic output. A public shared AI creature needs a keyword blocklist + explicit refusal rules in the system prompt **from day 1**, not as a post-launch patch.

### 3. Prior art we should skim (not clone)
- **ykhli/AI-tamago** — LLM-driven pet, Next.js. Prompts are committed; closest architectural sibling.
- **Ido-Levi/claude-code-tamagotchi** — SQLite + ASCII mood faces `(◕ᴥ◕)`. Steal the hybrid pattern: ~200 canned idle thoughts + LLM only on real interactions. Cuts API cost dramatically.

### 4. Day-2 visual stack — single opinionated pick per layer
Drop-in from `03-pixel-ui-tech.md`:
- **Render:** CSS sprite sheets + `steps()` animation, `transform: scale(8)`, `image-rendering: pixelated`. No canvas, no Phaser, no PixiJS.
- **UI library:** NES.css for buttons / speech bubbles / stat bars. Load *after* Tailwind v4.
- **CRT effect:** 20-line CSS (scanline `repeating-linear-gradient` + outer `box-shadow` glow + `@keyframes flicker`). Overlay must be `pointer-events: none`.
- **Fonts:** VT323 body + Press Start 2P headings (force `text-transform: uppercase` — no lowercase glyphs).
- **Assets:** free itch.io slime/blob pack, recolor 5 stages in Piskel (~30 min). Skip AI sprite generators.
- **Evolution transition:** white-flash + scale-pop sprite swap, no library.

### 5. ASCII mood-face fallback
Before we have sprites, mood faces `(◕ᴥ◕) (╥﹏╥) (¬_¬)` give us instant personality. Ship this today — it means the creature is alive the moment the API works, independent of the pixel art timeline.

### 6. Non-goals this week
Do NOT attempt: fine-tuning, vector DBs, per-state image generation, voice/avatar rigs, custom sprite generators. Neuro-sama and Replika are aspirational, not copyable in 4 days.

## Next actions (suggested)
1. Add `lore_cards` table + retrieval in `lib/creature.ts` before the reflection system.
2. Extend the reflection prompt to emit `obsessions[]` and `catchphrases[]` into the personality document.
3. Drop ASCII mood faces into `CreatureView.tsx` as a sprite-free interim state.
4. Write the moderation system prompt addendum + profanity/hate blocklist now, before any public URL exists.
5. Add a serial per-request queue (or at least an advisory lock on the creature row) on `/api/interact`.

Sources and links live in each numbered file.
