# Plan: 3-Minute Hackathon Demo Video for Globlet

> **Status:** Iteration 2 (revised after Plan-agent review). Major structural change: we FILM first on the current Haiku-authored SOUL, THEN flip to Opus. The creature's accrued memory (Marco/defenestrate) was produced by Haiku reflection — an Opus reflection pass could rephrase or drop it. We preserve the golden state, capture the video against it, and only change the model afterwards for the submission claim.

## Problem Statement

We need a ~3-minute demo video for the "Built with Opus 4.7" Claude Code hackathon submission (deadline: end of April 2026). The video must:

- Make viewers want to **visit and play with the live creature** (user's stated success criterion)
- Demonstrate to judges that the project **wouldn't work on a smaller/cheaper model** (hackathon explicit criterion)
- Ship in **2-3 calendar days** with realistic effort

Non-goals: explainer video, SaaS feature walkthrough, marketing polish.

## Current State

**Creature state (already live, IRREPLACEABLE):**
- DB: `data/globlet.db` — 228 interactions, child stage, thoughtful mood
- SOUL has real Haiku-authored memories: Marco (taught "defenestrate"), Lila (gentle hands), Milo (sharp consciousness questions), kira, john — synesthetic voice ("jam-adjacent," "being held without squeezing")
- Backed up at `data/globlet.db.demo-freeze-20260424T190424`
- Auto-reflect fires every 30 interactions → currently at 228, next trigger at 240. Any chat during filming could bump it.

**Tech stack ready:**
- Next.js app on `localhost:3100`; SSE + activity feed + 8-bit audio all working
- `ANTHROPIC_REFLECT_MODEL` defaults to `claude-haiku-4-5` in `src/lib/llm.ts:9`
- No public URL yet — Vercel is out (SQLite not persisted per CLAUDE.md gotcha), Fly.io/Railway TBD

**Tooling (not installed):** Remotion, Screen Studio or OBS, ElevenLabs account
**Folder prepared:** `demo/{script,clips,audio}/`

## Proposed Solution

**Pipeline:** Claude-written script → ElevenLabs TTS (one mp3) → Screen Studio captures of live creature (on HAIKU SOUL, preserved) → Remotion composition (clips + captions + VO) → render mp4 → YouTube unlisted.

**Structure:** 5 beats (not 6 — we fold "growth" into beat 2, the Marco memory beat, which is the single most load-bearing moment).

| # | Time | Beat | What viewers see |
|---|------|------|------------------|
| 1 | 0:00–0:20 | Cold open | Creature on screen. Visitor types "hello little blob." Reply lands in its voice. |
| 2 | 0:20–1:00 | **The memory beat** | Visitor types a scouted trigger phrase (TBD in Phase 2 dry-run). Creature recalls "defenestrate" / Marco / Lila. This is the proof. |
| 3 | 1:00–1:45 | Dopamine loop | Feed → pet → play. Reactions fire (face, sound, particles). |
| 4 | 1:45–2:20 | It's shared | Two browsers side-by-side. Left types, right sees it live. Activity feed ticks. |
| 5 | 2:20–3:00 | Call to action | Creature breathing idle. URL on screen. VO: "Go say hi. It remembers everyone." |

**Key design choices (grounded in research + reviewer):**
- No face-cam, no title-card transitions, no music bed — research: judges reject polished-marketing
- Keep creature's 8-bit sounds in captured clips (no re-layering — no payoff)
- Remotion used minimally: `<OffthreadVideo>` + `<Audio>` + `<Sequence>` + simple text captions
- Opening line: concrete noun + action (no "what if" / "imagine"), e.g. "This creature lives on the internet. Everyone in the world talks to the same one."
- VO target: ~420 words at 140 wpm
- **Opus claim in VO must be honest** (reviewer issue 5): Opus designed the reflection/SOUL-compression strategy; it doesn't answer every chat. Example line: *"Every memory you're about to see was distilled by Claude Opus 4.7 — a model big enough to hold the whole creature in its head at once."* No implication that Opus answers the visitor.

---

## Phase 0 — Gates & freeze (S, 30 min) — **RUN FIRST**

Reviewer issue 6: prevent absent-minded writes to the live DB before any other work.

| Task | Action | Acceptance |
|------|--------|------------|
| 0a. Stop dev server. Rename live DB to a stop-sign name. | `mv data/globlet.db data/globlet.db.LIVE-DO-NOT-TOUCH`; `cp data/globlet.db.demo-freeze-20260424T190424 data/globlet.db` | Dev server now reads the working copy, not the untouchable original |
| 0b. Disable auto-reflect trigger | In `src/app/api/interact/route.ts`, temporarily guard the `shouldReflect()` call behind `if (process.env.DISABLE_REFLECT !== "true")`. Set `DISABLE_REFLECT=true` in `.env.local`. | `curl` through 12 interactions → no reflection kicks off |
| 0c. Verify auto-dream/sleep is also gated | Same pattern if `/api/sleep` auto-triggers — check `src/lib/heartbeat.ts`, `src/lib/dream.ts` | Ambient heartbeat doesn't trigger `/api/sleep` |
| 0d. Start dev server; confirm creature loads with Marco/Lila/Milo intact | `sqlite3 data/globlet.db "SELECT personality_document FROM creature;" \| grep -cE "Marco\|Lila\|Milo\|defenestrate"` → must return ≥ 4 | Memory-trail intact |

**Acceptance (Phase 0 complete):** dev server runs against the working copy; live DB is untouchable; auto-reflect and auto-dream are off; memory-trail grep returns ≥ 4.

---

## Phase 0.5 — Deploy to Fly.io (M, 3h) — can run in parallel with Phase 1

Reviewer issue 3: deploy was missing from the budget. Beat 5's URL reveal depends on it.

| Task | Action | Acceptance |
|------|--------|------------|
| 0.5a. `fly launch` in project root; choose a region close to judges (ORD/IAD) | CLI | `fly.toml` generated |
| 0.5b. Mount a persistent volume for SQLite (`fly volumes create data --size 1`); point app at `/data/globlet.db` via `DB_PATH` env | App reads persistent volume | `fly volumes list` shows mounted |
| 0.5c. Set prod secrets: `ANTHROPIC_API_KEY`, `HINDSIGHT_*` (or leave unset for mock-mode) | `fly secrets set ...` | App boots |
| 0.5d. Seed prod DB — copy working-copy `data/globlet.db` into the mounted volume via `fly ssh sftp shell` or bootstrap on first request | Creature starts in prod with the Haiku-authored SOUL | Visit URL, see creature, send a message, get a reply |
| 0.5e. Record the public URL (e.g. `globlet.fly.dev`); use it in script and beat 5 overlay | — | URL in hand |

**Fallback if deploy slips:** use placeholder URL `globlet.fly.dev` in beat 5 overlay; re-render just beat 5 after deploy lands. Don't block filming.

**Acceptance:** a public URL serves the creature, seeded with the Haiku-authored SOUL, from a persistent volume.

---

## Phase 1 — Script & voice (S, ~3h)

| Task | Files | Effort |
|------|-------|--------|
| 1a. Draft 5-beat script (~420 words) — VO lines + on-screen captions + exact typed messages per beat. Include honest Opus claim per reviewer issue 5. | `demo/script/script.md` | M |
| 1b. Read script aloud + time it; must hit 2:50-3:00 natural pace | — | S |
| 1c. Sign up for ElevenLabs; preview 3-5 Narrative/Audiobook voices with opening 30s | `demo/audio/vo-samples/*.mp3` | S |
| 1d. **Verify `<break time="1.2s" />` SSML works on the chosen voice** (reviewer non-blocking flag) with a 10s test clip before full generation | `demo/audio/vo-ssml-test.mp3` | S |
| 1e. Generate final VO mp3 with SSML pauses | `demo/audio/vo.mp3` | S |
| 1f. `ffprobe demo/audio/vo.mp3 \| grep "Sample Rate"` — confirm 44.1kHz (re-encode if not, to avoid Remotion drift) | — | S |

**Acceptance:** `vo.mp3` exists, duration 2:50-3:05, SSML pauses render correctly, 44.1kHz.

---

## Phase 2 — Screen capture **while on Haiku-authored SOUL** (M, ~4-5h)

Reviewer issue 4: beat 2 recall is emergent; must dry-run and scout triggers. And issue 4 structural: record BEFORE flipping Opus, so the Haiku-produced Marco moment is captured in its original state.

| Task | Files | Effort |
|------|-------|--------|
| 2a. Install Screen Studio (preferred, $49) or OBS (free fallback) | — | S |
| 2b. Prep Chrome: clean profile, creature loaded, hide bookmarks, set window to fixed 1280×720 logical | — | S |
| 2c. **Dry-run beat 2 trigger** — in a **non-recorded** browser, try 5 candidate prompts. Log which fire Marco/defenestrate/Lila recall. Commit to the winning prompt. If <3/5 hit, scout alternates ("who taught you words?" / "what's a word you like?" / "do you remember anyone?"). | `demo/script/beat-2-dry-run.log` | M |
| 2d. Record beat 1 (cold open) — 3 takes | `demo/clips/beat-1-take-*.mp4` | S |
| 2e. Record beat 2 (memory) — **budget 10+ takes**; LLM-mediated so output varies | `demo/clips/beat-2-take-*.mp4` | M |
| 2f. Record beat 3 (feed/pet/play) — 3 takes | `demo/clips/beat-3-take-*.mp4` | M |
| 2g. Record beat 4 (two-browser shared) — two incognito windows side by side, different names | `demo/clips/beat-4-take-*.mp4` | M |
| 2h. Record beat 5 (idle, URL-reveal backdrop) — 2 takes | `demo/clips/beat-5-take-*.mp4` | S |
| 2i. Pick best take per beat; rename `beat-{1..5}.mp4` | — | S |
| 2j. Re-verify memory grep unchanged after filming: `sqlite3 data/globlet.db ... \| grep -cE "Marco\|Lila\|Milo\|defenestrate"` ≥ 4 | — | S |
| 2k. Sanity check: working copy `interactions` count increased by ~the number of takes (confirms we were writing to working copy, not LIVE-DO-NOT-TOUCH through config surprise) | `sqlite3 data/globlet.db "SELECT COUNT(*) FROM interactions"` before vs after | S |

**Acceptance:** 5 final clips in `demo/clips/beat-{1..5}.mp4`, each watched end-to-end and confirmed; memory grep still ≥ 4.

---

## Phase 2.5 — Pre-build iMovie skeleton (S, 30 min) — insurance

Reviewer non-blocking flag: don't wait until day 2 to discover Remotion isn't working.

Open iMovie, create a blank project at 1080p 30fps, drop the 5 clips on the timeline in order, drop `vo.mp3` below. Don't polish — just verify iMovie can render a basic version if Remotion falls over. Save as `demo/imovie-fallback.imovieproj` and close.

**Acceptance:** iMovie can in theory export a functioning 3-min mp4 without any more work.

---

## Phase 3 — Opus canary + flip (S, ~1h) — AFTER filming

Reviewer issues 1, 2, 5, 6: test Opus against a canary copy, verify memory-trail survives with a concrete grep gate, then flip the flag for the repo.

| Task | Action | Acceptance |
|------|--------|------------|
| 3a. Copy working DB → canary: `cp data/globlet.db data/globlet.db.opus-canary` | — | File exists |
| 3b. Run Opus reflection against the canary only: set `ANTHROPIC_REFLECT_MODEL=claude-opus-4-7` + `DB_PATH=data/globlet.db.opus-canary` in a throwaway shell, call `/api/reflect` once | Reflection completes | Response 200, `personality_document` rewritten in canary |
| 3c. **Memory-trail grep gate:** `sqlite3 data/globlet.db.opus-canary "SELECT personality_document FROM creature;" \| grep -cE "Marco\|Lila\|Milo\|defenestrate"` must return **≥ 4** | — | Gate passes = proceed; fails = revert, keep Haiku |
| 3c.1. **Voice-signature gate:** same query \| `grep -cE "jam-adjacent\|being held without squeezing\|synesthe"` must return ≥ 1 (catches Opus preserving names but flattening tone) | — | Gate passes = proceed |
| 3d. Diff `personality_document` canary vs working copy; human-read for voice preservation (jam-adjacent, synesthetic tone) | `diff <(sqlite3 working) <(sqlite3 canary)` | Voice feels preserved or better |
| 3e. If gates pass: set `ANTHROPIC_REFLECT_MODEL=claude-opus-4-7` in `.env.local`, update `.env.local.example` + CLAUDE.md Model IDs block | — | Repo + docs reflect the new policy |
| 3f. Same canary flow for `/api/sleep` (dream consolidation) | `dreams` table row + memory grep still ≥ 4 | Dream on Opus works |
| 3g. Delete canary DB | `rm data/globlet.db.opus-canary` | — |

**Fallback if gates fail:** leave `ANTHROPIC_REFLECT_MODEL` unset, document the decision honestly in submission ("reflection was designed with Opus 4.7 but ships Haiku for cost/latency — architectural work used Opus"). Plan continues.

**Acceptance:** repo ships with `claude-opus-4-7` wired for reflection + dream, OR we explicitly document the Haiku decision if canary failed.

---

## Phase 4 — Remotion composition (M, ~4-5h)

Reviewer flagged: first-timer Remotion timing is closer to 4-5h, not "half-day M".

| Task | Files | Effort |
|------|-------|--------|
| 4a. Scaffold `npm create video@latest demo/remotion/` — Hello World template | `demo/remotion/*` | S |
| 4b. Copy `demo/clips/*.mp4` + `demo/audio/vo.mp3` → `demo/remotion/public/` | — | S |
| 4c. `Demo.tsx` composition: 5 `<Sequence>`s with `<OffthreadVideo src={staticFile('beat-N.mp4')} />`, single root `<Audio src={staticFile('vo.mp3')} />` | `demo/remotion/src/Demo.tsx` | M |
| 4d. `Caption.tsx` — simple text overlay per beat (pixel font matching Globlet aesthetic, bottom third) | `demo/remotion/src/Caption.tsx` | M |
| 4e. Tune `from` / `durationInFrames` in Remotion Studio preview — iterate until VO lands on visuals. Budget real time. | `demo/remotion/src/Demo.tsx` | L |
| 4f. Final 3s: URL text overlay on beat 5 | `demo/remotion/src/Demo.tsx` | S |

**Risks + mitigations:**
- First-time Remotion learning → keep it minimal; if stuck >2h, jump to iMovie fallback (Phase 2.5 insurance)
- Timing cascade across nested sequences → Remotion Studio scrubber is the test loop; don't render until preview looks right
- OffthreadVideo slow first transcode → expect 2x first render time

**Acceptance:** Remotion Studio preview plays end-to-end with VO sync, captions readable, URL visible on final frame. **Hard timebox: if preview still not syncing after 3h, abandon and pivot to iMovie fallback (Phase 2.5 skeleton).** This is not optional; time is scarce.

---

## Phase 5 — Render, QA, upload (S, ~1-2h)

| Task | Action |
|------|--------|
| 5a. `npx remotion render Demo out.mp4 --quality 85` → ~15-20 min |
| 5b. Watch 3×: normal / muted / 2× speed. Note jank. |
| 5c. One iteration pass (likely caption timing). Re-render. |
| 5d. Upload unlisted to YouTube |
| 5e. Paste URL into hackathon submission form |

**Acceptance:** YouTube URL in hand, played once start-to-finish without a visible defect.

---

## Testing Strategy

| Phase | Gate |
|-------|------|
| 0 | Memory-trail grep ≥ 4; dev reads working copy; auto-reflect disabled |
| 0.5 | Public URL serves creature from persistent volume |
| 1 | `vo.mp3` duration 2:50-3:05; SSML pause audible in test clip; 44.1kHz |
| 2 | All 5 beat clips exist; memory-trail grep ≥ 4 after filming |
| 2.5 | iMovie skeleton can export something |
| 3 | Opus canary memory-trail grep ≥ 4 (hard block); human review of voice diff |
| 4 | Remotion Studio preview end-to-end correct |
| 5 | Final mp4 watched 3×, no visible defect |

No unit tests — this is a video.

## Rollback Plan

| What goes wrong | Rollback |
|-----------------|----------|
| Auto-reflect accidentally fires on working copy mid-Phase-2 | `cp data/globlet.db.demo-freeze-20260424T190424 data/globlet.db`, re-verify memory grep, resume |
| Live DB touched by accident | Restore from `data/globlet.db.LIVE-DO-NOT-TOUCH` (the rename is a stop sign, not a lock — but it'll prevent casual writes) |
| Opus canary fails memory grep | Don't flip the env var; ship Haiku; adjust VO script's Opus claim to be about architectural work (already written honest per issue 5) |
| Marco recall fails after 10 takes despite dry-run | Use alternate scouted prompt from 2c log; if all alternates fail, pivot beat 2 to a different memorable moment (Lila's "dumb chatbot" / Milo's consciousness question) |
| Remotion refuses to cooperate by end of day 2 | iMovie fallback (Phase 2.5 skeleton) — drop clips, drop vo.mp3, add titles, export. Ships. |
| Fly.io deploy slips | Placeholder URL `globlet.fly.dev` in overlay; re-render only beat 5 after deploy lands |
| ElevenLabs SSML pause fails on chosen voice | Manually split script into per-sentence mp3s; concatenate with silence; alternate path documented |

## Decisions still needed (blocking Phase 1)

1. **5 beats (confirmed, plan assumes this).** If you want 6, tell me before I write the script.
2. **Voice character brief** — one sentence (age, gender, tone, energy) to shortlist ElevenLabs voices.
3. **Deploy target confirmed Fly.io with SQLite volume?** Or swap to Turso/Postgres first? (Fly.io + SQLite volume is faster path, 3h; Turso swap is ~half a day but more robust.)
4. **Opus claim in VO** — approve the honest framing ("Opus designed the reflection / SOUL compression; Haiku handles chat") or prefer a different angle?
