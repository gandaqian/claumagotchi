import { HindsightClient } from "@vectorize-io/hindsight-client";

// /memory — live bank viewer. Server-component page that talks directly to
// the Hindsight sidecar via the client library. Intended as demo surface +
// diagnostic: visitors (and us) can see the episodic memory layer that
// shapes the creature, without running SQL.
//
// Renders:
//   • bank health + total memories
//   • breakdown by doc_type (interaction vs. dream)
//   • last 20 memories with timestamps
//   • keyword search (?q=term) that hits listMemories

export const dynamic = "force-dynamic";
export const revalidate = 0;

const BANK_ID = process.env.HINDSIGHT_BANK_ID || "globlet-global";

interface MemoryItemShape {
  id?: string;
  content?: string;
  text?: string;
  created_at?: string;
  timestamp?: string;
  tags?: string[];
  metadata?: Record<string, unknown>;
  [key: string]: unknown;
}

async function fetchBank(q: string | null) {
  const baseUrl = process.env.HINDSIGHT_BASE_URL;
  if (!baseUrl) {
    return { error: "HINDSIGHT_BASE_URL is unset — memory bank is in mock mode." } as const;
  }
  try {
    const client = new HindsightClient({
      baseUrl,
      apiKey: process.env.HINDSIGHT_API_KEY || undefined,
      userAgent: "globlet-memory-page/1.0",
    });
    const listResp = await client.listMemories(BANK_ID, {
      limit: 20,
      q: q && q.trim().length > 0 ? q.trim() : undefined,
    });
    // Also pull total (un-filtered) count so the header shows bank size
    // regardless of what the visitor searched for.
    const totalResp = q
      ? await client.listMemories(BANK_ID, { limit: 1 })
      : listResp;
    const items = (listResp.items ?? []) as MemoryItemShape[];
    return { items, filteredTotal: listResp.total, bankTotal: totalResp.total } as const;
  } catch (err) {
    return {
      error:
        err instanceof Error ? err.message : "Failed to reach Hindsight sidecar.",
    } as const;
  }
}

function docType(tags?: string[]): "dream" | "interaction" {
  // Untagged is treated as interaction — every memory retained before tagging
  // landed was a visitor interaction (dreams weren't retained into the bank
  // until retainDream shipped). This keeps the debug page's counts
  // meaningful without requiring a full re-tag backfill first.
  if (tags?.includes("doc_type:dream")) return "dream";
  return "interaction";
}

export default async function MemoryPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const params = await searchParams;
  const q = params.q ?? null;
  const result = await fetchBank(q);

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#1c1a18",
        color: "rgba(255,243,230,.88)",
        fontFamily: "'JetBrains Mono',monospace",
        padding: "40px 24px",
      }}
    >
      {/* globals.css locks html, body { overflow: hidden } for the main app's
          fixed-grid layout. Long-form routes need to scroll the document. */}
      <style>{`html, body { overflow: auto !important; height: auto !important; }`}</style>
      <div style={{ maxWidth: 880, margin: "0 auto" }}>
        <h1
          style={{
            fontSize: 22,
            letterSpacing: ".15em",
            textTransform: "uppercase",
            color: "#E8753B",
            marginBottom: 4,
          }}
        >
          globlet · memory bank
        </h1>
        <p
          style={{
            fontSize: 12,
            opacity: 0.55,
            marginBottom: 28,
            lineHeight: 1.5,
          }}
        >
          the episodic layer. every interaction + every REM dream is retained
          into a local Hindsight bank with tags. hot-path chat uses keyword
          lookup + warm session cache; reflection + dream consolidation read
          the whole bank semantically.
        </p>

        <form method="get" style={{ marginBottom: 24 }}>
          <input
            type="text"
            name="q"
            defaultValue={q ?? ""}
            placeholder="search memories (e.g. marco, pizza, whalo)"
            style={{
              width: "100%",
              padding: "10px 14px",
              background: "rgba(255,243,230,.04)",
              border: "1px solid rgba(255,243,230,.15)",
              color: "rgba(255,243,230,.88)",
              fontFamily: "'JetBrains Mono',monospace",
              fontSize: 13,
              borderRadius: 8,
              outline: "none",
            }}
          />
        </form>

        {"error" in result ? (
          <div
            style={{
              padding: 16,
              background: "rgba(232,117,59,.08)",
              border: "1px solid rgba(232,117,59,.3)",
              borderRadius: 8,
              fontSize: 12,
            }}
          >
            {result.error}
          </div>
        ) : (
          <>
            <div
              style={{
                display: "flex",
                gap: 14,
                flexWrap: "wrap",
                marginBottom: 20,
                fontSize: 11,
                letterSpacing: ".08em",
                textTransform: "uppercase",
                opacity: 0.7,
              }}
            >
              <span>bank · {BANK_ID}</span>
              <span>· total {result.bankTotal ?? 0}</span>
              {q && <span>· matched {result.filteredTotal ?? 0}</span>}
              <span style={{ color: "#E8753B" }}>
                · this page:{" "}
                {result.items.filter((i) => docType(i.tags) === "dream").length}{" "}
                dream ·{" "}
                {
                  result.items.filter((i) => docType(i.tags) === "interaction")
                    .length
                }{" "}
                interaction
              </span>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {result.items.length === 0 && (
                <div style={{ opacity: 0.5, fontSize: 13, padding: 16 }}>
                  nothing in the bank yet{q ? ` for "${q}"` : ""}.
                </div>
              )}
              {result.items.map((item, idx) => {
                const type = docType(item.tags);
                const color =
                  type === "dream"
                    ? "rgba(199,184,255,.9)"
                    : "rgba(255,243,230,.88)";
                const border =
                  type === "dream"
                    ? "rgba(160,140,220,.45)"
                    : "rgba(232,117,59,.45)";
                const when =
                  (typeof item.created_at === "string" && item.created_at) ||
                  (typeof item.timestamp === "string" && item.timestamp) ||
                  "";
                return (
                  <div
                    key={typeof item.id === "string" ? item.id : idx}
                    style={{
                      padding: "10px 14px",
                      background: "rgba(255,243,230,.03)",
                      borderLeft: `2px solid ${border}`,
                      borderRadius: "0 6px 6px 0",
                      color,
                      fontSize: 12.5,
                      lineHeight: 1.45,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: 10,
                        letterSpacing: ".12em",
                        textTransform: "uppercase",
                        marginBottom: 4,
                        opacity: 0.55,
                      }}
                    >
                      <span>{type}</span>
                      <span>{when ? new Date(when).toLocaleString() : ""}</span>
                    </div>
                    <div>
                      {typeof item.content === "string"
                        ? item.content
                        : typeof item.text === "string"
                          ? item.text
                          : "(no content)"}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
