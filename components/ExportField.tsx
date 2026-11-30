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
    // With a file picked the server reads the file and ignores the paste
    // (uploadSeries). So the paste is left out of that send: a 3 MB file and
    // a long paste together are more than the hosting takes in one request
    // (about 4.5 MB), and the upload ended on an error screen.
    const onFormData = (e: FormDataEvent) => {
      const file = e.formData.get(name);
      if (file instanceof File && file.size > 0) e.formData.delete(pasteName);
    };
    form.addEventListener("submit", onSubmit);
    form.addEventListener("formdata", onFormData);
    return () => {
      form.removeEventListener("submit", onSubmit);
      form.removeEventListener("formdata", onFormData);
    };
  }, [name, pasteName]);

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
