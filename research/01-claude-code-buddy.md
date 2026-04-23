# Research: Is `/buddy` a real Claude Code slash command?

**TL;DR:** Yes — `/buddy` was a real, officially shipped Claude Code feature (a per-user virtual "terminal pet"), introduced in **v2.1.89** and quietly removed in **v2.1.97** (~April 9, 2026). It currently returns `Unknown skill: buddy` on the latest Claude Code. A community MCP-based replacement exists and works today.

## What `/buddy` did (official, while it lived)

A Tamagotchi-style ASCII companion tied to your Claude Code account. On first run, `/buddy` "hatched" a pet deterministically derived from your user ID, with:

- **18 species**, 5 rarity tiers (Common 60 / Uncommon 25 / Rare 10 / Epic 4 / Legendary 1) + independent 1% shiny roll
- **5 stats**: DEBUGGING, PATIENCE, CHAOS, WISDOM, SNARK (0-100), used to generate a personality blurb
- **Subcommands**: `/buddy` (hatch/show), `/buddy card`, `/buddy pet`, `/buddy mute` / `unmute`, `/buddy off`
- Stored under `~/.claude.json` as `companion: { name, personality, hatchedAt }`
- Required Claude Code 2.1.89+ and a Pro subscription

Sources (official repo issues confirm both existence and removal):
- [anthropics/claude-code issue #45517 — missing in v2.1.97](https://github.com/anthropics/claude-code/issues/45517)
- [anthropics/claude-code issue #45595 — "Unknown skill: buddy"](https://github.com/anthropics/claude-code/issues/45595)
- [anthropics/claude-code issue #45596 — "Bring Back Buddy" community plea](https://github.com/anthropics/claude-code/issues/45596)
- [Guide: jdhodges.com — preview/hatch/reroll](https://www.jdhodges.com/blog/claude-code-buddy-terminal-pet-guide/)

## Current status (as of April 2026)

**Not available in stock Claude Code.** `/buddy` was removed in v2.1.97 with no changelog entry. Some users downgraded to v2.1.96 to keep theirs alive.

## Working replacements you can actually install

1. **`1270011/claude-buddy`** — MCP-based revival. Survives updates because it's a plugin, not a binary patch.
   ```bash
   git clone https://github.com/1270011/claude-buddy
   cd claude-buddy && bun install && bun run install-buddy
   ```
   Then restart Claude Code, run `/buddy`. Requires Bun, Claude Code 2.1.80+, macOS/Linux. Repo: [github.com/1270011/claude-buddy](https://github.com/1270011/claude-buddy)

2. **`cpaczek/any-buddy`** — lets you pick exact species/rarity/eyes/hat/name (binary-patches the old built-in; breaks on each Claude Code update). Repo: [github.com/cpaczek/any-buddy](https://github.com/cpaczek/any-buddy)

## Relevance to Claumagotchi

`/buddy` is thematically similar (pet in your terminal) but **architecturally different** from what we're building: it was per-user and local, we're building one shared public creature with evolving personality. We are NOT blocked by its removal. If useful for demo flavor, the `claude-buddy` MCP plugin is the cleanest install — but it's unrelated to our Next.js app code path.

**Closest real features for our actual pair-programming needs:** Claude Code **subagents** (scoped context workers) and the **advisor** tool pattern (reviewer model on full transcript). Neither is called `/buddy`.
