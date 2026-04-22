import type { Creature } from "@/types";

export default function CreatureView({ creature }: { creature: Creature }) {
  return (
    <div data-stage={creature.stage} data-mood={creature.mood}>
      {/* TODO: pixel-art sprite rendering per stage × mood */}
    </div>
  );
}
