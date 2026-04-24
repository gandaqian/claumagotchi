import type { CSSProperties } from "react";
import { CLAU } from "./data";

// Small retro chip rendered under a clau reply when semantic memory or
// keyword-match memory influenced the reply. This is the user-facing proof
// that the creature remembers — the visible surface of the SOTA memory
// stack (SOUL doc + Hindsight vector echoes + keyword fallback).
export function MemoryPill({
  memories,
  source,
}: {
  memories: string[];
  source?: "cache" | "keyword" | "both";
}) {
  if (!memories.length) return null;
  const wrap: CSSProperties = {
    display: "flex",
    flexWrap: "wrap",
    gap: 4,
    marginTop: 6,
    paddingLeft: 2,
  };
  const label: CSSProperties = {
    fontSize: 9.5,
    letterSpacing: ".18em",
    textTransform: "uppercase",
    color: "rgba(255,217,179,.55)",
    fontWeight: 700,
    fontFamily: "'JetBrains Mono',monospace",
    alignSelf: "center",
    marginRight: 2,
  };
  const chip: CSSProperties = {
    fontSize: 10.5,
    padding: "2px 7px",
    borderRadius: 10,
    background: "rgba(255,217,179,.08)",
    border: `1px solid rgba(255,217,179,.25)`,
    color: "rgba(255,243,230,.72)",
    fontFamily: "'JetBrains Mono',monospace",
    maxWidth: 240,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  };
  const sourceTag: CSSProperties = {
    fontSize: 8.5,
    color: CLAU.orange,
    opacity: 0.75,
    fontFamily: "'JetBrains Mono',monospace",
    letterSpacing: ".12em",
    alignSelf: "center",
    marginLeft: 2,
  };
  return (
    <div style={wrap} aria-label="clau recalled these memories">
      <span style={label}>🧠 remembered</span>
      {memories.slice(0, 2).map((m, i) => (
        <span key={i} style={chip} title={m}>
          {m.length > 56 ? `${m.slice(0, 56)}…` : m}
        </span>
      ))}
      {source && <span style={sourceTag}>· {source}</span>}
    </div>
  );
}
