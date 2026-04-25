import { EventEmitter } from "node:events";
import type {
  AmbientBeat,
  AmbientMood,
  Interaction,
  MemoirChapter,
  Reaction,
  MoodShift,
} from "@/types";

// Single in-process pub/sub channel. Both /api/interact (publishes
// "interaction" on every successful reply) and the heartbeat loop
// (publishes "ambient" every tick) emit through here. /api/stream
// subscribes per SSE connection and pipes events to the client.
//
// One process, one channel — works on Fly.io with `scale count=1`.
// Horizontal scaling would need Redis pub/sub or a similar fan-out.
// Reactions and mood_shift are NOT persisted on the Interaction row (they're
// ephemeral animation/mood signals), but every viewer needs them to keep
// the creature visually in sync across browsers. They ride alongside.
export type BroadcastEvent =
  | {
      type: "interaction";
      interaction: Interaction;
      reaction: Reaction | null;
      mood_shift: MoodShift;
      // Absolute mood after this interaction. When present, the client uses
      // this directly instead of mapping mood_shift → MoodKey. Unifies with
      // the ambient schema (which always carries an absolute mood).
      mood: AmbientMood | null;
      crit?: boolean;
      // Higher-Order Thought sub-line — sparse self-observation rendered as
      // an italic muted line beneath the reply. Null on most turns.
      noticing?: string | null;
    }
  | { type: "ambient"; beat: AmbientBeat }
  | {
      // Stage transition memoir chapter — Opus 4.7 has just authored the
      // retrospective for the just-finished life stage. Subscribers (the
      // EvolutionCeremony) render the chapter text and optional self-given
      // name. Only fires at stage transitions (≤3 times per creature life).
      type: "memoir";
      chapter: MemoirChapter;
    }
  | {
      // Catch-up dream: a sleep cycle that fired on a returning visitor's
      // first request after a quiet period. The "while you were gone..."
      // banner is rendered when this event arrives.
      type: "catch_up_dream";
      dream_id: string;
      content: string;
      created_at: string;
      minutes_idle: number;
    };

declare global {
  var __claumaBroadcast: EventEmitter | undefined;
  // Counts in-flight /api/interact requests. Heartbeat consults this and
  // skips its tick when > 0 so ambient beats don't land on top of a user's
  // reply-in-progress. Global-scoped so HMR and the heartbeat module share
  // the same counter across module reloads.
  var __claumaInteractInFlight: number | undefined;
}

export function interactInFlight(): number {
  return globalThis.__claumaInteractInFlight ?? 0;
}

export function beginInteract(): void {
  globalThis.__claumaInteractInFlight =
    (globalThis.__claumaInteractInFlight ?? 0) + 1;
}

export function endInteract(): void {
  const n = (globalThis.__claumaInteractInFlight ?? 0) - 1;
  globalThis.__claumaInteractInFlight = n < 0 ? 0 : n;
}

const EVENT_NAME = "beat";

function getEmitter(): EventEmitter {
  // HMR re-imports this module; without the global guard we'd lose every
  // existing subscriber on each save.
  if (!globalThis.__claumaBroadcast) {
    const ee = new EventEmitter();
    // Default cap is 10 — every open browser tab adds one listener for SSE,
    // and Node will warn at 11. Zero disables the warning entirely.
    ee.setMaxListeners(0);
    globalThis.__claumaBroadcast = ee;
  }
  return globalThis.__claumaBroadcast;
}

export function publish(event: BroadcastEvent): void {
  getEmitter().emit(EVENT_NAME, event);
}

export function subscribe(
  handler: (event: BroadcastEvent) => void,
): () => void {
  const ee = getEmitter();
  ee.on(EVENT_NAME, handler);
  return () => {
    ee.off(EVENT_NAME, handler);
  };
}
