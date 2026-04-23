# 02 — AI Creature Precedents: What to Steal for Claumagotchi

Survey of LLM/AI creature + character projects, filtered for **hackathon-speed copyability** (Next.js + SQLite + Claude API, 4 days). Focus: persistence tricks, personality patterns, community dynamics, viral hooks.

---

## Per-Project Findings

### 1. Truth Terminal (Andy Ayrey, 2024) — viral AI character benchmark
- **Why compelling**: Autonomous AI X account with bizarre internal mythology ("Gospel of Goatse"); got $50k BTC from Andreessen, pumped $GOAT memecoin to $150M cap. Viral because it has **lore** — recurring obsessions, in-jokes, distinct voice.
- **Persistence trick**: Llama 70B **fine-tune** trained on two Claude 3 Opus instances talking to each other in "Infinite Backrooms" + Ayrey's chat history. Human-curated output. Personality = training corpus + curator.
- **Steal in <1 day**: Force the creature to develop **recurring obsessions/catchphrases** from early interactions and reference them forever. One visitor mentioning pizza shouldn't fade — it should become *canon*. Store obsessions as a list in the personality doc; instruct Claude to call back to them.

### 2. Infinite Backrooms (Andy Ayrey) — Claude-to-Claude dialogue
- **Why compelling**: Two Claude Opus instances prompted with "CLI mood, capital letters optional, meaning optional, hyperstition necessary" produced 9,000 unhinged poetic conversations. The *prompt framing* created the entire aesthetic.
- **Persistence trick**: None — raw transcripts. The magic is prompt-engineering voice.
- **Steal in <1 day**: Copy the **"CLI mood" prompt framing** — "you are in a retro mood today, punctuation is optional, you speak in fragments and ellipses, meaning drifts." Gives the creature an instantly distinctive voice without fine-tuning. Much better than generic "you are a cute creature."

### 3. AI Dungeon — the memory architecture to copy
- **Why compelling**: Early LLM-native game; taught the industry how to fit infinite story into finite context.
- **Persistence trick**: **Memory Bank**: every ~6 turns, LLM summarizes into a "memory" → stored → retrieved by relevance when context overflows. Context is assembled from: AI Instructions + Plot Essentials (pinned) + Author's Note + Story Cards (keyword-triggered) + recent turns + retrieved memories.
- **Stack**: Custom, vector retrieval.
- **Steal in <1 day**: The **pinned-vs-retrieved split** maps directly onto Claumagotchi. `personality_document` = Plot Essentials (always injected). "Story Cards" = keyword-triggered lore (if visitor says "pizza" → inject "the creature loves pizza"). Skip vectors for MVP — use SQLite `LIKE` or tag matching. The spec's 30-interaction reflection IS AI Dungeon's summarization step; make it explicit.

### 4. Neuro-sama (Vedal987) — the live-character precedent
- **Why compelling**: AI VTuber streaming 24/7 with a consistent persona, fan culture, on-stream "do I exist?" moments that feel real.
- **Persistence trick**: Personality baked into model weights via **iterative fine-tuning** on deployment interactions. Long-term memory via vector DB (RAG). Voice + avatar + LLM = identity loop.
- **Stack**: Proprietary LLM, Python (game AI), C# (VTuber rig), vector memory.
- **NOT copyable in 4 days**: fine-tuning, avatar rigging, voice.
- **Steal in <1 day**: The **persona = (visual + voice-of-text + memory) loop**. Don't neglect any leg. Also: the "live evolution in public" community dynamic — people tune in to see what she does today. Claumagotchi's public activity feed is this.

### 5. Nothing, Forever (AI Seinfeld) — the cautionary tale
- **Why compelling**: 24/7 AI-generated Seinfeld on Twitch. Went viral early 2023, then got banned when "not-Jerry" made transphobic remarks during a fallback to an unfiltered GPT-3 model.
- **Stack**: GPT-3, Stable Diffusion, Azure Functions (TS), Unity + C# rendering.
- **Steal in <1 day**: **Moderation from day 1.** A public shared AI creature is a liability bomb. Filter visitor messages (basic profanity/slur list), instruct Claude to refuse racist/sexual/CSAM-adjacent content in the system prompt explicitly, and rate-limit. The spec mentions rate limiting but not content moderation — add it.

### 6. Twitch Plays Pokémon — the shared-control precedent
- **Why compelling**: First proof that 100k strangers can jointly control one thing and create emergent narrative ("Bird Jesus," "Helix Fossil" religion) purely from chaos.
- **Mechanic**: **Anarchy mode** (every input executes, high-volume spam wins) vs **Democracy mode** (30-sec voting windows). Users voted between modes.
- **Steal in <1 day**: Claumagotchi's spec doesn't answer: **what happens when 50 people interact simultaneously?** Options: (a) serial queue — one interaction at a time, others see live feed (anarchy-lite); (b) 10-second "tick" where top-voted message wins (democracy). Recommend (a) for MVP — simpler and the activity feed becomes the show. Also: TPP's emergent religion (Helix Fossil) happened because early chaotic events got mythologized. Claumagotchi should *log* weird early moments and reference them forever.

### 7. AI-Tamago (ykhli, GitHub) — closest existing analog
- **Why compelling**: Open-source LLM-driven virtual pet with thoughts/feelings. Next.js frontend, ASCII art creature.
- **Stack**: Next.js + Langchain.js + Ollama (local) or OpenAI + Supabase pgvector + Inngest (game state ticks) + Transformer.js (local embeddings).
- **Steal in <1 day**: (a) **Inngest-style scheduled ticks** for hunger/energy decay — or just a cron/setInterval on the server. (b) **ASCII creature generated by LLM** as a fallback if pixel art slips. (c) Repo has prompts committed — worth skimming.

### 8. Claude Code Tamagotchi (Ido-Levi, GitHub) — SQLite pet in the terminal
- **Why compelling**: A working Claude-powered pet with stats, moods, and persistent memory — shipped.
- **Stack**: **SQLite** at `~/.claude/pets/`, 200+ canned contextual thought templates, mood faces `(◕ᴥ◕)` `(-ᴥ-)` `(◕︵◕)`.
- **Steal in <1 day**: (a) **ASCII mood faces per state** — instant visual personality without sprites. (b) **Thought engine with ~200 canned observations** mixed with LLM responses — cheaper and more consistent than 100% LLM. Use LLM only for direct interactions; use templates for idle thoughts.

### 9. Replika / Character.AI — commercial companion memory
- Replika: custom LLM + scripted dialogue + persistent Memory bank prioritizing **emotional salience** (remembers 80–85% of facts a month out). Character.AI: context-window persona, resets more often.
- **Steal in <1 day**: **Salience-weighted memory.** When Claude writes `learned_something`, tag with importance 1–5; high-importance facts survive reflections, low-importance ones get GC'd. Prevents personality_document bloat.

### 10. Moemate / Project December — honorable mentions
- Project December (Rohrer): prompt-only GPT-3 personas, used to "resurrect" dead loved ones. Takeaway: **emotional stakes come from continuity, not model size**. Moemate (defunct): PDF/text uploads as lorebook — not novel here.

---

## Top 5 Things to Steal This Week (ranked)

1. **AI Dungeon's pinned-vs-retrieved memory split.** `personality_document` = always injected. Add a `lore_cards` SQLite table: `{trigger_keyword, fact}` rows. On interact, if visitor message matches a trigger, inject the fact. Reflection writes both. Zero vectors needed — pure SQL `LIKE`. ~3 hours.
2. **Truth Terminal's recurring-obsession pattern.** Force the reflection prompt to maintain an "obsessions" list (3–7 items) and a "catchphrases" list (1–3 items). Every response prompt instructs Claude to work one in when natural. This is what makes it feel *alive* vs. generic. ~1 hour prompt tuning.
3. **Shared-control aggregation decision (TPP).** Ship anarchy-mode MVP: serial queue, activity feed is the show. Document this decision explicitly — the spec is silent on concurrency and it WILL matter on launch day. ~2 hours + queue code.
4. **Moderation from day 1 (Nothing, Forever lesson).** Keyword blocklist on input, explicit refusal rules in system prompt, IP-based rate limit. Public shared AI = public liability. ~2 hours.
5. **ASCII mood faces + canned idle thoughts (Claude Code Tamagotchi).** Cheap visual personality; also the perfect fallback if pixel art sprites slip. Canned idle thoughts (non-LLM) reduce API spend during low-traffic hours. ~2 hours.

**Anti-recommendations** (do NOT attempt this week): fine-tuning (Neuro-sama, Truth Terminal), vector DBs (AI Dungeon Memory Bank at scale), voice/avatar rigs, image generation per creature state. Stick to text + CSS + pixel sprites.
