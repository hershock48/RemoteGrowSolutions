"use client";

import { useState } from "react";

/**
 * One canopy video with its player, and what to do when the player cannot
 * show it.
 *
 * An iPhone records HEVC in a .mov file unless its camera is set to Most
 * Compatible, and the file is stored as sent (lib/video.ts). Chrome, Edge and
 * Firefox on Windows decode HEVC only with the right hardware and system
 * support. On a machine without it the player either gives up, or plays the
 * sound over a black frame, and the consultant, who is the one the video is
 * for, sees nothing and is told nothing. Until 2026-11-30 the bare video
 * element was all there was.
 *
 * Two signs are read. The player's own error once it has tried the file, and
 * a file whose metadata loads with no picture in it (videoWidth 0), which is
 * the sound-only case. Either one shows a sentence saying what happened and
 * what works instead. The download link is always there, because a file that
 * will not play in the page usually plays in the computer's own player. It
 * uses the store's ?download=1, since a download attribute is ignored on
 * another origin.
 *
 * preload stays "none": a list of forty days must not start forty downloads
 * on a grow room's wifi. So nothing is known until someone presses play.
 */
export const downloadUrl = (url: string) => `${url}${url.includes("?") ? "&" : "?"}download=1`;

export default function CanopyVideo({ url, day, className, openText = "Open the video on its own" }: { url: string; day: string; className: string; openText?: string }) {
  const [cannot, setCannot] = useState(false);
  return (
    <>
      <video
        controls
        preload="none"
        playsInline
        src={url}
        className={className}
        aria-label={`Canopy video, ${day}`}
        onError={() => setCannot(true)}
        onLoadedMetadata={(e) => {
          if (e.currentTarget.videoWidth === 0) setCannot(true);
        }}
      />
      {cannot && (
        <p role="status" className="mt-2 max-w-md text-sm text-warn">
          This browser cannot show this video. iPhones record in a format that many Windows browsers cannot play. Download it and open it in the computer&apos;s video player, or watch it on a phone or a Mac.
        </p>
      )}
      {/* 28px tall by their own height, with no hit overlay: an overlay here would reach up over the player's controls. */}
      <p className="mt-1 flex flex-wrap gap-x-5 text-sm">
        <a href={url} target="_blank" rel="noopener" className="inline-flex min-h-[28px] items-center text-flare hover:underline">
          {openText}
          <span className="sr-only">, {day}</span>
        </a>
        <a href={downloadUrl(url)} className="inline-flex min-h-[28px] items-center text-flare hover:underline">
          Download it<span className="sr-only">, the canopy video of {day}</span>
        </a>
      </p>
    </>
  );
}
