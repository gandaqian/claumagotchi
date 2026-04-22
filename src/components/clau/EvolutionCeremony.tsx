"use client";

import { useEffect, useRef } from "react";
import gsap from "gsap";

const STAGE_LABEL: Record<string, string> = {
  teen: "TEEN",
  adult: "ADULT",
};
const STAGE_MSG: Record<string, string> = {
  teen: "growing up...",
  adult: "fully grown!",
};

export function EvolutionCeremony({
  stage,
  onDone,
}: {
  stage: string;
  onDone: () => void;
}) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const flashRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const sparksRef = useRef<HTMLDivElement>(null);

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

    // Hold, then fade out
    tl.to(overlayRef.current, { opacity: 0, duration: 0.4, delay: 1.4 });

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
