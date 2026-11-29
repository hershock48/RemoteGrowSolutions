import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Shell from "@/components/Shell";
import RoomForm, { type Stale } from "@/components/RoomForm";
import { requireFacility } from "@/lib/load";
import { fmtStamp } from "@/lib/dates";
import { partById, whoSaved } from "@/lib/roomform";
import { store } from "@/lib/store";

type Params = { params: Promise<{ slug: string; id: string }> };

// Named for the room, behind the same door and the same checks as the page.
export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug, id } = await params;
  const { facility } = await requireFacility(slug);
  const room = await store.room(id);
  if (!room || room.facilityId !== facility.id) notFound();
  return { title: `Edit ${room.name} · ${facility.name}` };
}

export default async function EditRoom({ params, searchParams }: Params & { searchParams: Promise<{ err?: string; taken?: string; both?: string }> }) {
  const { slug, id } = await params;
  const sp = await searchParams;
  const { facility, viewer } = await requireFacility(slug);
  const room = await store.room(id);
  if (!room || room.facilityId !== facility.id) notFound();
  // Somebody saved the room after this person's form was drawn (saveRoom
  // sends them back here). Only part names this form knows are read.
  const parts = (s?: string) => (s ?? "").split(".").filter((p) => !!partById(p));
  const stale: Stale | undefined =
    sp.err === "stale"
      ? {
          taken: parts(sp.taken),
          both: parts(sp.both),
          by: room.updatedBy && room.updatedBy !== viewer ? whoSaved(room.updatedBy) : "",
          when: room.updatedAt ? fmtStamp(room.updatedAt, facility.timezone) : undefined,
        }
      : undefined;
  return (
    <Shell facility={facility} viewer={viewer} backend={store.backend} current="/rooms">
      <p className="eyebrow">Edit</p>
      <h1 className="mt-2 text-3xl sm:text-4xl">{room.name}</h1>
      <div className="mt-8">
        <RoomForm slug={facility.slug} room={room} err={sp.err === "stale" ? undefined : sp.err} stale={stale} />
      </div>
    </Shell>
  );
}
