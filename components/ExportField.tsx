"use client";

import { useEffect, useRef, useState } from "react";
import Notice from "@/components/Notice";
import { EXPORT_MAX_BYTES, PASTE_MAX_CHARS } from "@/lib/sensorcsv";

/**
 * The sensor export's file box. A file over the limit is refused the moment
 * it is picked, before anything is sent. Sent, a 6 MB export hung for 15
 * seconds and ended on an error screen, because the hosting turns a request
 * that big away before the app can answer it. A paste over the limit is
 * stopped at Upload the same way. The server checks both again, so with
 * scripts off the limit still holds up to the size the hosting takes.
 */
export default function ExportField({ id, name, className, pasteName = "paste" }: { id: string; name: string; className?: string; pasteName?: string }) {
  const [refused, setRefused] = useState<"file" | "paste" | null>(null);
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const form = ref.current?.form;
    if (!form) return;
    const onSubmit = (e: SubmitEvent) => {
      const paste = form.elements.namedItem(pasteName);
      if (paste instanceof HTMLTextAreaElement && paste.value.length > PASTE_MAX_CHARS) {
        // Before the send guard and React see it, so nothing is sent.
        e.preventDefault();
        e.stopImmediatePropagation();
        setRefused("paste");
      }
    };
    form.addEventListener("submit", onSubmit);
    return () => form.removeEventListener("submit", onSubmit);
  }, [pasteName]);

  return (
    <>
      <input
        ref={ref}
        id={id}
        name={name}
        type="file"
        accept=".csv,text/csv,text/plain"
        className={className}
        aria-invalid={refused === "file" || undefined}
        onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          if (f && f.size > EXPORT_MAX_BYTES) {
            e.currentTarget.value = "";
            setRefused("file");
          } else setRefused(null);
        }}
      />
      {refused === "file" && (
        <Notice tone="error" className="mt-2">
          That file is over 3 MB. Export a shorter date range and upload again.
        </Notice>
      )}
      {refused === "paste" && (
        <Notice tone="error" className="mt-2">
          That is more than the box takes. Upload the export as a file, or paste fewer rows.
        </Notice>
      )}
    </>
  );
}
