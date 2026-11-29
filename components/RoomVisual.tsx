import { drawingSize, drawingWords, specOf, specQuery, type DrawTone } from "@/lib/roomdrawing";
import type { Room } from "@/lib/types";

/**
 * The room drawn from its profile (lib/roomdrawing.ts has the picture and
 * what in it is data), shown as an image with its counts in words.
 *
 * The picture is an image from app/api/room-drawing rather than markup in
 * the page: it never changes once drawn, and as markup it was sent twice, in
 * the HTML and again in the React payload (58 KB a card on Home, 73 KB on
 * the room page). The address carries everything it is drawn from, so the
 * browser keeps a copy until the room, the day of flower, the lights or the
 * status change. Its size is set here, so the page does not move when it
 * arrives. The caption and the text alternative carry the profile's own
 * counts.
 */
export default function RoomVisual({
  room,
  tone = "none",
  compact = false,
  progress,
  lit,
}: {
  room: Room;
  tone?: DrawTone;
  compact?: boolean;
  /** How far through flower the run is, 0 to 1. Sets the size and colour of the plants. */
  progress?: number;
  /** Whether the lights are on right now, from the schedule. Unknown draws them on. */
  lit?: boolean;
}) {
  const spec = specOf(room, { tone, compact, progress, lit });
  const { width, height } = drawingSize(spec);
  const words = drawingWords(room, { progress, lit });
  return (
    <figure className="m-0">
      <img src={`/api/room-drawing?${specQuery(spec)}`} width={width} height={height} alt={words.label} decoding="async" loading={compact ? "lazy" : undefined} className="h-auto w-full" />
      {!compact && <figcaption className="mt-2 text-xs text-muted">{words.caption}</figcaption>}
    </figure>
  );
}
