"use client";

import { useState, useCallback, useEffect } from "react";

type SynthMethod = "webspeech" | "server";

interface MethodState {
  status: "ready" | "synthesizing" | "playing" | "error";
  synthTimeMs: number | null;
  error: string | null;
}

const DEFAULT_TEXT =
  "Hello! I am Globlet, a small creature who lives on the internet. I remember things, and I grow.";

const VOICE_TIERS: { pattern: RegExp; params: { rate: number; pitch: number } }[] = [
  { pattern: /\b(Enhanced|Premium)\b/i, params: { rate: 0.88, pitch: 0.92 } },
  { pattern: /Microsoft .+ Online \(Natural\)/i, params: { rate: 0.88, pitch: 0.92 } },
  { pattern: /^Daniel\b/, params: { rate: 0.88, pitch: 0.92 } },
  { pattern: /^(Tom|Ralph|Alex|Rishi)\b/, params: { rate: 0.88, pitch: 0.92 } },
  { pattern: /^(Reed|Eddy|Rocko)\b/, params: { rate: 0.88, pitch: 0.92 } },
  { pattern: /Google .+ Male/i, params: { rate: 0.88, pitch: 0.92 } },
  { pattern: /^Microsoft (David|Mark)\b/, params: { rate: 0.88, pitch: 0.92 } },
];

const DEFAULT_VOICE_PARAMS = { rate: 0.88, pitch: 0.92 };

function speakWebSpeech(text: string): Promise<void> {
  return new Promise((resolve) => {
    const synth = window.speechSynthesis;
    if (!synth) { resolve(); return; }
    const utt = new SpeechSynthesisUtterance(text);
    const voices = synth.getVoices();
    const enVoices = voices.filter((v) => v.lang.startsWith("en"));
    let params = DEFAULT_VOICE_PARAMS;

    let pick: SpeechSynthesisVoice | undefined;
    for (const tier of VOICE_TIERS) {
      pick = enVoices.find((v) => tier.pattern.test(v.name));
      if (pick) { params = tier.params; break; }
    }
    if (!pick) pick = enVoices[0] ?? voices[0];

    if (pick) utt.voice = pick;
    utt.rate = params.rate;
    utt.pitch = params.pitch;
    utt.volume = 0.9;
    utt.onend = () => resolve();
    utt.onerror = () => resolve();
    synth.speak(utt);
  });
}

function playBlobAudio(blob: Blob): Promise<void> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.volume = 0.95;
    audio.onended = () => { URL.revokeObjectURL(url); resolve(); };
    audio.onerror = () => { URL.revokeObjectURL(url); resolve(); };
    audio.play().catch(() => resolve());
  });
}

export default function TTSTestPage() {
  const [text, setText] = useState(DEFAULT_TEXT);
  const [voiceName, setVoiceName] = useState<string | null>(null);

  const [methods, setMethods] = useState<Record<SynthMethod, MethodState>>({
    webspeech: { status: "ready", synthTimeMs: null, error: null },
    server: { status: "ready", synthTimeMs: null, error: null },
  });

  const [activeMethod, setActiveMethod] = useState<SynthMethod | null>(null);

  const updateMethod = useCallback(
    (key: SynthMethod, patch: Partial<MethodState>) => {
      setMethods((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));
    },
    [],
  );

  useEffect(() => {
    const synth = window.speechSynthesis;
    if (!synth) return;
    const detect = () => {
      const voices = synth.getVoices();
      const en = voices.filter((v) => v.lang.startsWith("en"));
      for (const tier of VOICE_TIERS) {
        const m = en.find((v) => tier.pattern.test(v.name));
        if (m) { setVoiceName(m.name); return; }
      }
      if (en[0]) setVoiceName(en[0].name);
    };
    detect();
    synth.addEventListener("voiceschanged", detect);
    return () => synth.removeEventListener("voiceschanged", detect);
  }, []);

  const synthesize = useCallback(
    async (method: SynthMethod) => {
      if (activeMethod) return;
      setActiveMethod(method);
      updateMethod(method, { synthTimeMs: null, error: null });

      const t0 = performance.now();

      try {
        if (method === "webspeech") {
          updateMethod(method, { status: "playing" });
          await speakWebSpeech(text);
        } else {
          updateMethod(method, { status: "synthesizing" });
          const resp = await fetch(`/api/tts?text=${encodeURIComponent(text)}`);
          if (!resp.ok) throw new Error(`Server returned ${resp.status}`);
          const blob = await resp.blob();
          updateMethod(method, { status: "playing" });
          await playBlobAudio(blob);
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Failed";
        updateMethod(method, { status: "error", error: msg });
      }

      const elapsed = Math.round(performance.now() - t0);
      updateMethod(method, { status: "ready", synthTimeMs: elapsed });
      setActiveMethod(null);
    },
    [text, activeMethod, updateMethod],
  );

  const labels: Record<SynthMethod, { title: string; desc: string }> = {
    webspeech: {
      title: "Web Speech API (primary)",
      desc: "OS-native TTS. Zero download, instant. Tiered voice selection picks the best available voice.",
    },
    server: {
      title: "Kokoro Server (fallback)",
      desc: "Docker sidecar on your server. Neural TTS, ~1-2s synthesis on CPU.",
    },
  };

  return (
    <div style={{ maxWidth: 720, margin: "0 auto", padding: 24, fontFamily: "monospace" }}>
      <h1 style={{ fontSize: 20, marginBottom: 4 }}>Globlet TTS Comparison</h1>
      <p style={{ color: "#888", fontSize: 13, marginBottom: 20 }}>
        Compare Web Speech (primary) vs Kokoro Server (fallback). Same text.
      </p>

      {voiceName && (
        <div style={{ background: "#1a1a2e", border: "1px solid #333", borderRadius: 8, padding: 12, marginBottom: 16 }}>
          <span style={{ color: "#aaa", fontSize: 13 }}>Detected voice: </span>
          <span style={{ color: "#4fc3f7", fontWeight: "bold" }}>{voiceName}</span>
        </div>
      )}

      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        style={{
          width: "100%", background: "#111", color: "#eee", border: "1px solid #333",
          borderRadius: 8, padding: 12, fontFamily: "monospace", fontSize: 14,
          marginBottom: 16, resize: "vertical",
        }}
      />

      {(["webspeech", "server"] as SynthMethod[]).map((key) => {
        const m = methods[key];
        const info = labels[key];
        const isActive = activeMethod === key;

        return (
          <div
            key={key}
            style={{
              background: "#12121f",
              border: `1px solid ${isActive ? "#4fc3f7" : "#2a2a3e"}`,
              borderRadius: 8, padding: 16, marginBottom: 12,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontWeight: "bold", color: "#eee", fontSize: 15 }}>{info.title}</span>
              <button
                onClick={() => synthesize(key)}
                disabled={!!activeMethod}
                style={{
                  fontSize: 13, padding: "6px 14px",
                  background: !activeMethod ? "#2a6b3e" : "#333",
                  color: !activeMethod ? "#8fdfaa" : "#666",
                  border: "none", borderRadius: 4,
                  cursor: !activeMethod ? "pointer" : "default",
                }}
              >
                {m.status === "synthesizing" ? "Synthesizing..." : m.status === "playing" ? "Playing..." : "Play"}
              </button>
            </div>
            <p style={{ color: "#777", fontSize: 12, margin: "6px 0 0" }}>{info.desc}</p>
            {m.synthTimeMs !== null && (
              <div style={{ marginTop: 6 }}>
                <span style={{
                  color: m.synthTimeMs < 500 ? "#4caf50" : m.synthTimeMs < 2000 ? "#ff9800" : "#f44336",
                  fontWeight: "bold", fontSize: 14,
                }}>
                  {m.synthTimeMs}ms
                </span>
                <span style={{ color: "#666", fontSize: 12, marginLeft: 8 }}>
                  {m.synthTimeMs < 500 ? "excellent" : m.synthTimeMs < 1000 ? "good" : m.synthTimeMs < 2000 ? "okay" : "slow"}
                </span>
              </div>
            )}
            {m.error && <div style={{ marginTop: 6, color: "#f44336", fontSize: 12 }}>Error: {m.error}</div>}
          </div>
        );
      })}
    </div>
  );
}
