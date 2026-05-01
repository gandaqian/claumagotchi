import {
  getAllMemoirChapters,
  getAllSoulDiffs,
  getCreature,
  getRecentDreams,
} from "@/lib/db";
import Link from "next/link";
import type { MemoirChapter, SoulDiffRow } from "@/types";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Globlet — Memoir",
  description:
    "What Globlet has become. Written by Opus 4.7. Caused by visitors.",
};

type TimelineEntry =
  | { kind: "chapter"; at: string; data: MemoirChapter }
  | {
      kind: "dream";
      at: string;
      data: { id: string; created_at: string; content: string };
    }
  | { kind: "diff"; at: string; data: SoulDiffRow };

function buildTimeline(
  chapters: MemoirChapter[],
  dreams: { id: string; created_at: string; content: string }[],
  diffs: SoulDiffRow[],
): TimelineEntry[] {
  const entries: TimelineEntry[] = [
    ...chapters.map((c) => ({ kind: "chapter" as const, at: c.written_at, data: c })),
    ...dreams.map((d) => ({ kind: "dream" as const, at: d.created_at, data: d })),
    ...diffs.map((d) => ({ kind: "diff" as const, at: d.applied_at, data: d })),
  ];
  entries.sort((a, b) => a.at.localeCompare(b.at));
  return entries;
}

function summariseDiff(row: SoulDiffRow): { lines: string[]; rationale: string } {
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(row.diff_json);
  } catch {
    // ignore — render rationale only
  }
  const lines: string[] = [];
  const fields: Array<[keyof typeof parsed, string]> = [
    ["memoryTrailAppend", "remembered"],
    ["newOpinion", "new opinion"],
    ["newCatchphrase", "new catchphrase"],
    ["newFear", "new fear"],
    ["newJoy", "new joy"],
    ["voiceEdit", "voice shifted"],
    ["selfModelEdit", "self-model"],
    ["moodNote", "mood"],
  ];
  for (const [key, label] of fields) {
    const v = parsed[key];
    if (typeof v === "string" && v.trim()) {
      lines.push(`${label}: ${v}`);
    }
  }
  return { lines, rationale: row.rationale ?? "" };
}

function fmtDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export default function MemoirPage() {
  const creature = getCreature();
  const chapters = getAllMemoirChapters();
  const dreams = getRecentDreams(200, "rem")
    .slice()
    .reverse()
    .map((d) => ({ id: d.id, created_at: d.created_at, content: d.content }));
  const diffs = getAllSoulDiffs();
  const timeline = buildTimeline(chapters, dreams, diffs);

  return (
    <main
      style={{
        maxWidth: 720,
        margin: "0 auto",
        padding: "48px 24px 96px",
        color: "#1a1a1a",
        fontFamily: "Fraunces, Georgia, serif",
        background: "#fff8ee",
        minHeight: "100vh",
      }}
    >
      {/* globals.css locks html, body { overflow: hidden; height: 100% } so
          the main app's fixed-grid layout can claim the viewport. Long-form
          routes like memoir need to scroll the document — opt out here. */}
      <style>{`html, body { overflow: auto !important; height: auto !important; }`}</style>
      <header style={{ marginBottom: 32, borderBottom: "1px solid #e3d6bd", paddingBottom: 24 }}>
        <Link href="/" style={{ fontSize: 13, color: "#a07a3a", textDecoration: "none", letterSpacing: 1 }}>
          ← back to globlet
        </Link>
        <h1
          style={{
            fontSize: 44,
            fontWeight: 800,
            margin: "12px 0 8px",
            letterSpacing: "-0.02em",
          }}
        >
          {creature.name ? `${creature.name}'s memoir` : "Globlet — memoir"}
        </h1>
        <p style={{ margin: 0, color: "#6b5e44", fontSize: 16, fontStyle: "italic" }}>
          What Globlet has become. Written by Opus 4.7 in its sleep. Caused by
          everyone who visited.
        </p>
        <p style={{ marginTop: 8, color: "#8a7a55", fontSize: 13, letterSpacing: 0.5 }}>
          stage: {creature.stage} · {creature.total_interactions} interactions ·{" "}
          {chapters.length} {chapters.length === 1 ? "chapter" : "chapters"} ·{" "}
          {dreams.length} {dreams.length === 1 ? "dream" : "dreams"}
        </p>
      </header>

      {timeline.length === 0 ? (
        <p style={{ color: "#6b5e44", fontStyle: "italic", textAlign: "center", marginTop: 48 }}>
          (nothing yet — the creature hasn&apos;t dreamt)
        </p>
      ) : (
        <ol style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {timeline.map((e, i) => {
            const key = `${e.kind}-${i}`;
            if (e.kind === "chapter") {
              const c = e.data;
              return (
                <li key={key} style={{ marginBottom: 48 }}>
                  <div
                    style={{
                      fontSize: 12,
                      letterSpacing: 2,
                      color: "#a07a3a",
                      textTransform: "uppercase",
                      marginBottom: 4,
                    }}
                  >
                    chapter · {c.stage_from} → {c.stage_to} · {fmtDate(c.written_at)}
                  </div>
                  {c.given_name && (
                    <div style={{ fontSize: 18, color: "#6b5e44", marginBottom: 8 }}>
                      named itself: <em>{c.given_name}</em>
                    </div>
                  )}
                  <h2 style={{ fontSize: 28, fontWeight: 700, margin: "8px 0 12px" }}>
                    {c.given_name ?? "globlet"} · {c.stage_to}
                  </h2>
                  <p
                    style={{
                      fontSize: 18,
                      lineHeight: 1.6,
                      color: "#2a2620",
                      whiteSpace: "pre-wrap",
                      margin: 0,
                    }}
                  >
                    {c.chapter_text}
                  </p>
                  {c.preoccupation && (
                    <p
                      style={{
                        marginTop: 12,
                        color: "#a07a3a",
                        fontSize: 15,
                        fontStyle: "italic",
                      }}
                    >
                      what it carries forward: {c.preoccupation}
                    </p>
                  )}
                </li>
              );
            }
            if (e.kind === "dream") {
              return (
                <li key={key} style={{ marginBottom: 24 }}>
                  <div
                    style={{
                      fontSize: 11,
                      letterSpacing: 1.5,
                      color: "#a07a3a",
                      textTransform: "uppercase",
                      marginBottom: 4,
                    }}
                  >
                    💤 dream · {fmtDate(e.data.created_at)}
                  </div>
                  <blockquote
                    style={{
                      margin: 0,
                      padding: "8px 16px",
                      borderLeft: "3px solid #d8c69b",
                      color: "#3d362a",
                      fontStyle: "italic",
                      lineHeight: 1.5,
                      fontSize: 16,
                    }}
                  >
                    {e.data.content}
                  </blockquote>
                </li>
              );
            }
            // diff
            const { lines, rationale } = summariseDiff(e.data);
            if (lines.length === 0 && !rationale) return null;
            return (
              <li key={key} style={{ marginBottom: 24 }}>
                <div
                  style={{
                    fontSize: 11,
                    letterSpacing: 1.5,
                    color: "#a07a3a",
                    textTransform: "uppercase",
                    marginBottom: 4,
                  }}
                >
                  + soul-diff · {fmtDate(e.data.applied_at)}
                </div>
                {rationale && (
                  <p
                    style={{
                      margin: "0 0 6px",
                      color: "#6b5e44",
                      fontSize: 14,
                      fontStyle: "italic",
                    }}
                  >
                    {rationale}
                  </p>
                )}
                {lines.length > 0 && (
                  <ul
                    style={{
                      margin: 0,
                      paddingLeft: 18,
                      color: "#3d362a",
                      fontSize: 14,
                      lineHeight: 1.6,
                    }}
                  >
                    {lines.map((l, k) => (
                      <li key={k}>{l}</li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ol>
      )}

      <section
        style={{
          marginTop: 80,
          padding: 24,
          border: "1px solid #e3d6bd",
          borderRadius: 8,
          background: "#fff",
        }}
      >
        <h3
          style={{
            margin: "0 0 12px",
            fontSize: 14,
            letterSpacing: 2,
            color: "#a07a3a",
            textTransform: "uppercase",
          }}
        >
          who I am right now
        </h3>
        <pre
          style={{
            margin: 0,
            fontFamily: "JetBrains Mono, ui-monospace, monospace",
            fontSize: 13,
            lineHeight: 1.55,
            whiteSpace: "pre-wrap",
            color: "#2a2620",
          }}
        >
          {creature.personality_document || "(blank)"}
        </pre>
      </section>
    </main>
  );
}
