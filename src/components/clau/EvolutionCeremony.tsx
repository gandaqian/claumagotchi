"use client";

import { useEffect, useRef } from "react";
import gsap from "gsap";

const STAGE_LABEL: Record<string, string> = {
  teen: "TEEN",
  adult: "ADULT",
  child: "CHILD",
};
const STAGE_MSG: Record<string, string> = {
  teen: "growing up...",
  adult: "fully grown!",
  child: "stretching...",
};

// Chapter / name come from a server-authored memoir written by Opus 4.7
// at the stage transition. They arrive over the SSE `memoir` event a few
// seconds after the local ceremony fires; ClauApp passes them in via props
// so the panel reveals once Opus has spoken. When absent (e.g. mock mode
// failure, network blip), the ceremony falls back to the original silent
// flash + label.
export function EvolutionCeremony({
  stage,
  chapter,
  givenName,
  onDone,
}: {
  stage: string;
  chapter?: string | null;
  givenName?: string | null;
  onDone: () => void;
}) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const flashRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const sparksRef = useRef<HTMLDivElement>(null);
  const chapterRef = useRef<HTMLDivElement>(null);

  // GSAP timeline runs once per ceremony. The chapter prop may flip from
  // null → string mid-flight when the SSE memoir event lands; React re-
  // renders the chapter panel's DOM independently while the GSAP-controlled
  // overlay/sparks/label keep playing.

  useEffect(() => {
    const tl = gsap.timeline({ onComplete: onDone });

    // Flash white
    tl.fromTo(
      flashRef.current,
      { opacity: 0 },
      { opacity: 0.9, duration: 0.08, ease: "power2.in" },
    ).to(flashRef.current, { opacity: 0, duration: 0.35, ease: "power2.out" });

    // Shake the whole overlay
    tl.fromTo(
      overlayRef.current,
      { x: 0 },
      { x: 7, duration: 0.05, repeat: 8, yoyo: true, ease: "none" },
      "<0.05",
    );

    // Stage label pops in
    tl.fromTo(
      labelRef.current,
      { scale: 0, opacity: 0, y: 16 },
      { scale: 1, opacity: 1, y: 0, duration: 0.45, ease: "back.out(2)" },
      "-=0.15",
    );

    // Sparks burst outward
    const sparks =
      sparksRef.current?.querySelectorAll<HTMLElement>(".ev-spark");
    if (sparks?.length) {
      tl.fromTo(
        sparks,
        { scale: 0, opacity: 1, x: 0, y: 0 },
        {
          scale: 1.4,
          opacity: 0,
          x: gsap.utils.wrap(
            Array.from({ length: 16 }, (_, i) =>
              Math.cos((i / 16) * Math.PI * 2) * (80 + Math.random() * 60),
            ),
          ),
          y: gsap.utils.wrap(
            Array.from({ length: 16 }, (_, i) =>
              Math.sin((i / 16) * Math.PI * 2) * (80 + Math.random() * 60),
            ),
          ),
          duration: 0.7,
          stagger: 0.04,
          ease: "power2.out",
        },
        "-=0.3",
      );
    }

    // Memoir reveal — slides in once GSAP has settled. Hold longer when a
    // chapter is present so visitors can actually read it. The chapter text
    // comes through propsRef so a late-arriving SSE memoir event populates
    // it without restarting the timeline.
    tl.fromTo(
      chapterRef.current,
      { opacity: 0, y: 18 },
      { opacity: 1, y: 0, duration: 0.45, ease: "power2.out" },
      "-=0.1",
    );

    // Hold longer when there's any chance Opus will deliver a chapter mid-
    // ceremony. The chapter prop may still be null at mount; we wait the
    // longer hold by default so a 3-5s Opus call has time to land.
    tl.to(overlayRef.current, { opacity: 0, duration: 0.5, delay: 8.5 });

    return () => {
      tl.kill();
    };
  }, [onDone]);

  const sparkItems = Array.from({ length: 16 }, (_, i) => ({
    color: i % 3 === 0 ? "#ffd93b" : i % 3 === 1 ? "#E8753B" : "#FFD9B8",
    size: 6 + (i % 4) * 3,
  }));

  return (
    <div
      ref={overlayRef}
      style={{
        position: "absolute",
        inset: 0,
        zIndex: 200,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        pointerEvents: "none",
        overflow: "hidden",
      }}
    >
      {/* White flash layer */}
      <div
        ref={flashRef}
        style={{
          position: "absolute",
          inset: 0,
          background: "#fff",
          opacity: 0,
        }}
      />

      {/* Central stage label */}
      <div
        ref={labelRef}
        style={{ textAlign: "center", opacity: 0, position: "relative", zIndex: 2 }}
      >
        <div
          style={{
            fontFamily: "'VT323',monospace",
            fontSize: 52,
            color: "#2e3a1f",
            textShadow: "2px 2px 0 #E8753B, 4px 4px 0 rgba(232,117,59,.3)",
            lineHeight: 1,
            letterSpacing: ".12em",
          }}
        >
          {STAGE_LABEL[stage] ?? stage.toUpperCase()}
        </div>
        <div
          style={{
            fontFamily: "'VT323',monospace",
            fontSize: 22,
            color: "#2e3a1f",
            opacity: 0.75,
            letterSpacing: ".1em",
            marginTop: 4,
          }}
        >
          {STAGE_MSG[stage] ?? "evolved!"}
        </div>
      </div>

      {/* Memoir reveal — server-authored chapter from Opus 4.7. Pointer
          events stay disabled (parent overlay) so it can't capture taps. */}
      <div
        ref={chapterRef}
        style={{
          position: "absolute",
          left: "50%",
          bottom: 28,
          transform: "translateX(-50%)",
          width: "min(440px, calc(100% - 24px))",
          maxHeight: 220,
          overflow: "auto",
          opacity: 0,
          background: "rgba(15,12,8,0.78)",
          border: "1px solid rgba(255,217,184,0.25)",
          borderRadius: 6,
          padding: "12px 16px",
          color: "#FFD9B8",
          fontFamily: "'JetBrains Mono', ui-monospace, monospace",
          fontSize: 12,
          lineHeight: 1.55,
          backdropFilter: "blur(4px)",
          zIndex: 3,
          pointerEvents: "none",
        }}
        aria-hidden={!chapter}
      >
        {chapter ? (
          <>
            {givenName && (
              <div
                style={{
                  fontFamily: "'VT323', monospace",
                  fontSize: 22,
                  color: "#ffd93b",
                  letterSpacing: ".08em",
                  marginBottom: 6,
                }}
              >
                i am called {givenName}
              </div>
            )}
            <div style={{ whiteSpace: "pre-wrap" }}>{chapter}</div>
          </>
        ) : (
          <div style={{ opacity: 0.6, fontStyle: "italic" }}>
            ...the deeper memory has not finished forming yet.
          </div>
        )}
      </div>

      {/* Spark particles */}
      <div
        ref={sparksRef}
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {sparkItems.map((s, i) => (
          <div
            key={i}
            className="ev-spark"
            style={{
              position: "absolute",
              width: s.size,
              height: s.size,
              borderRadius: i % 2 === 0 ? "50%" : "2px",
              background: s.color,
              border: "1px solid #2e3a1f",
            }}
          />
        ))}
      </div>
    </div>
  );
}
