"use client";

import { useEffect, useRef, useState } from "react";
import ConfirmButton from "./ConfirmButton";
import { attachVideo, removeVideo } from "@/app/f/actions";
import { looksLikeVideo, VIDEO_MAX_MB, VIDEO_TYPES, videoPath, videoType } from "@/lib/video";

/**
 * How long an upload may go without sending a single byte before it is called
 * off. The storage library retries a failing request ten times on its own,
 * which in the browser is many minutes of a bar that does not move.
 * Rehearsed against storage answering 500.
 */
const STALL_MS = 30_000;

/**
 * The canopy video for one room and one day. See lib/video.ts.
 *
 * It uploads the moment it is picked and is kept on the day by itself, apart
 * from the Save button: a video is minutes of upload on a grow room's wifi,
 * and tying it to the form would lose the typed readings to one dropped
 * connection. The file input has no name on purpose, so the form never tries
 * to send the file through the server.
 *
 * Save is not held while it goes up. A save made meanwhile stays on the form
 * (CheckinForm sends stay), and the form moves on to the room once the video
 * is on. `onBusy` and `onProgress` let the form say how far it has got, and
 * `onBusy(false, attached)` says how the upload ended; `onSaved` hands back
 * the entry's new save time, so the form it sits in still counts as up to
 * date (see `seen` in saveCheckin). Closing or reloading the tab while it
 * runs asks first, since that kills the upload.
 *
 * Remove is a ConfirmButton that sends a form of its own, `removeForm`, which
 * CheckinForm draws outside the entry form and hands to `removeRef`. As a
 * submit of the entry form it was that form's default button, so Enter in a
 * reading box pressed it, and the press counted as a send of the readings.
 * It appears once the page's script runs, since without it nothing here works.
 *
 * The uploader is loaded when a video is picked: it is a third of the page's
 * script, and most entries carry no video.
 */
export default function VideoField({
  slug,
  roomId,
  day,
  enabled,
  initialUrl,
  onBusy,
  onProgress,
  onSaved,
  removeForm,
  removeRef,
}: {
  slug: string;
  roomId: string;
  day: string;
  enabled: boolean;
  initialUrl?: string;
  /** `attached` comes with the end of an upload: whether the video is on the day. */
  onBusy: (busy: boolean, attached?: boolean) => void;
  onProgress?: (pct: number | null) => void;
  onSaved: (at: number) => void;
  /** The id of the form the Remove button sends. Without one there is no Remove. */
  removeForm?: string;
  removeRef?: { current: (() => Promise<void>) | null };
}) {
  const [url, setUrl] = useState<string | null>(initialUrl ?? null);
  const [pct, setPct] = useState<number | null>(null);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [working, setWorking] = useState(false);
  const [removing, setRemoving] = useState(false);
  const refocus = useRef(false);
  const [ready, setReady] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const stalled = useRef(false);
  // The file last sent, so one picked before the script ran is never sent twice.
  const sent = useRef<File | null>(null);

  const busy = (b: boolean, attached?: boolean) => {
    setWorking(b);
    onBusy(b, attached);
  };
  const progress = (p: number | null) => {
    setPct(p);
    onProgress?.(p);
  };
  const refuse = (text: string) => {
    setNote({ text, bad: true });
    if (input.current) input.current.value = "";
  };

  async function send(file: File) {
    if (sent.current === file) return;
    sent.current = file;
    const type = videoType(file);
    if (!type) return refuse("That file is not a video this page can take. It takes MP4, MOV and WebM.");
    if (file.size === 0) return refuse("That video file is empty. Record it again, then pick it.");
    if (file.size > VIDEO_MAX_MB * 1024 * 1024) {
      return refuse(`That video is ${Math.round(file.size / 1048576)} MB and the limit is ${VIDEO_MAX_MB} MB. Record at 1080p instead of 4K, or keep it near 30 seconds.`);
    }
    // A file renamed .mp4 has a video's name and not a video's first bytes.
    if (!looksLikeVideo(new Uint8Array(await file.slice(0, 16).arrayBuffer()))) {
      return refuse("That file is not a video this page can take. It takes MP4, MOV and WebM.");
    }
    busy(true);
    progress(0);
    setNote(null);
    const stop = new AbortController();
    abort.current = stop;
    stalled.current = false;
    let moved = Date.now();
    // Progress the library reports after the upload has settled is ignored,
    // or a finished upload drew its bar again at 99%.
    let settled = false;
    let attached = false;
    const watch = window.setInterval(() => {
      if (Date.now() - moved > STALL_MS) {
        stalled.current = true;
        stop.abort();
      }
    }, 3000);
    // The library sees a stop only between its retries, which can be a quarter
    // of a minute apart. The page says so at once.
    const stopped = new Promise<never>((_, fail) => stop.signal.addEventListener("abort", () => fail(new Error("stopped")), { once: true }));
    stopped.catch(() => {});
    try {
      const { upload } = await import("@vercel/blob/client");
      const going = upload(videoPath(slug, roomId, day, VIDEO_TYPES[type]), file, {
        access: "public",
        handleUploadUrl: "/api/video",
        clientPayload: JSON.stringify({ slug, roomId, day }),
        contentType: type,
        // In parts, so one dropped part is sent again instead of the whole file.
        multipart: true,
        abortSignal: stop.signal,
        onUploadProgress: (e) => {
          if (settled) return;
          moved = Date.now();
          progress(Math.min(99, Math.round(e.percentage)));
        },
      });
      going.catch(() => {});
      const blob = await Promise.race([going, stopped]);
      const res = await attachVideo({ slug, roomId, day, url: blob.url });
      if (!res.ok) {
        setNote({ text: res.error, bad: true });
        return;
      }
      setUrl(res.url);
      setNote({ text: "The video is on this day. It is kept already, whether or not you press Save." });
      attached = true;
      onSaved(res.at);
    } catch {
      if (stalled.current) {
        setNote({
          text: "Nothing reached storage for 30 seconds, so the upload was stopped and nothing was attached. The connection may have dropped, or storage may be down. Pick the video again to retry.",
          bad: true,
        });
      } else if (stop.signal.aborted) setNote({ text: "Upload stopped. Nothing was attached." });
      else setNote({ text: "The upload did not finish, so nothing was attached. Pick the video again to retry.", bad: true });
    } finally {
      settled = true;
      window.clearInterval(watch);
      progress(null);
      busy(false, attached);
      if (input.current) input.current.value = "";
    }
  }

  async function remove() {
    setNote(null);
    setWorking(true);
    setRemoving(true);
    try {
      const res = await removeVideo({ slug, roomId, day });
      if (!res.ok) setNote({ text: res.error, bad: true });
      else {
        setUrl(null);
        onSaved(res.at);
        setNote({ text: "The video was taken off this day." });
        refocus.current = true;
      }
    } catch {
      setNote({ text: "That did not go through. Try again.", bad: true });
    } finally {
      setWorking(false);
      setRemoving(false);
    }
  }
  useEffect(() => {
    if (removeRef) removeRef.current = remove;
  });
  // The button that had focus went with the video, so the box to pick another takes it.
  useEffect(() => {
    if (working || !refocus.current) return;
    refocus.current = false;
    input.current?.focus({ preventScroll: true });
  }, [working]);

  useEffect(() => {
    setReady(true);
    // A video picked before this script ran: send it now.
    const f = input.current?.files?.[0];
    if (f) void send(f);
    // Once, for what the page was drawn with.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on purpose
  }, []);

  // Leaving the page kills an upload. A tap inside the site does not (the
  // upload carries on and attaches), but closing or reloading the tab does.
  const uploading = pct !== null;
  useEffect(() => {
    if (!uploading) return;
    const hold = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", hold);
    return () => window.removeEventListener("beforeunload", hold);
  }, [uploading]);

  return (
    <div className="mt-5 border-t border-line/60 pt-4">
      <label className="label" htmlFor="video">
        Canopy video, the whole room
      </label>
      {!enabled ? (
        <p className="text-sm text-muted">
          Video uploads are not switched on for this site yet. Send the video the way you do now and tick that line on the room page.
        </p>
      ) : (
        <>
          {url && (
            <div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm text-bone">
              <span>A video is on this day.</span>
              <a href={url} target="_blank" rel="noopener" className="btn-small hit">
                Watch it
              </a>
              {ready && removeForm && (
                // Its pending state is its own: the form it sends is not the one it sits in.
                <ConfirmButton form={removeForm} disabled={working} confirmText="Press again to delete it">
                  {removing ? "Removing…" : "Remove the video"}
                </ConfirmButton>
              )}
            </div>
          )}
          <input
            ref={input}
            id="video"
            type="file"
            accept="video/*"
            disabled={working}
            aria-describedby="video-hint video-note"
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              if (file) void send(file);
            }}
            className="block w-full text-sm text-muted file:mr-3 file:min-h-[44px] file:rounded-full file:border file:border-edge file:bg-ink file:px-4 file:py-2 file:text-sm file:font-semibold file:text-bone disabled:opacity-50"
          />
          <span id="video-hint" className="hint">
            About 30 seconds, walking the whole room. Up to {VIDEO_MAX_MB} MB. It uploads when you pick it and stays with this day. You can save the readings while it goes up.
            {url ? " A new one replaces the one that is here." : ""}
          </span>
          {pct !== null && (
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
              <progress value={pct} max={100} className="h-2 w-full max-w-xs" aria-label="Video upload" />
              <span className="text-sm text-bone">Uploading, {pct}%. Keep this page open.</span>
              <button type="button" onClick={() => abort.current?.abort()} className="btn-small hit">
                Stop
              </button>
            </div>
          )}
          <span id="video-note" role="status" className={note ? (note.bad ? "error" : "mt-2 block text-sm text-ok") : "sr-only"}>
            {note?.text ?? ""}
          </span>
        </>
      )}
    </div>
  );
}
