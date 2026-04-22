import type { ReactNode } from "react";

export default function CreatureScreen({ children }: { children: ReactNode }) {
  return (
    <div className="creature-screen">
      {/* TODO: tamagotchi-style CRT frame, scanlines, glow */}
      {children}
    </div>
  );
}
