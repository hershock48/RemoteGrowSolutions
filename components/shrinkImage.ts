import { photoExt } from "@/lib/entry";

/**
 * Make a phone photo small enough to send, in the browser, before it leaves
 * the phone.
 *
 * The entry form posts to a server action, and the hosting refuses any request
 * over about 4.5 MB whole: the typed readings are lost with the photo. One
 * camera photo is often 3 to 6 MB, and the form now takes two (the canopy and
 * the paper runoff sheet), so both are redrawn here at a size that is still
 * readable and re-saved as JPEG. 2,200 pixels on the long edge keeps
 * handwriting in a worksheet box legible; a canopy does not need more.
 *
 * It never makes things worse: anything it cannot read (an old browser, a
 * format the browser cannot decode) comes back untouched, and so does a file
 * that would not get smaller. The exception is a type the site does not keep
 * (a HEIF, a TIFF, a GIF, a file with no type at all): wherever the browser
 * can read it, it comes back as JPEG even when that is larger, because the
 * form would otherwise have to refuse it. The form and the server still check
 * type and size.
 */
export async function shrinkImage(file: File, maxEdge = 2200, quality = 0.82): Promise<File> {
  if (!(file.type.startsWith("image/") || file.type === "") || typeof createImageBitmap !== "function") return file;
  const kept = !!photoExt(file.type);
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.type === "image/jpeg" && file.size <= 1_500_000) {
      bmp.close();
      return file;
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bmp.width * scale));
    canvas.height = Math.max(1, Math.round(bmp.height * scale));
    const g = canvas.getContext("2d");
    if (!g) {
      bmp.close();
      return file;
    }
    // JPEG has no see-through. Without a white ground a screenshot or a scan
    // saved as PNG with a clear background came out black.
    g.fillStyle = "#fff";
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", quality));
    if (!blob || (kept && blob.size >= file.size)) return file;
    return new File([blob], `${file.name.replace(/\.[^.]+$/, "") || "photo"}.jpg`, { type: "image/jpeg", lastModified: file.lastModified });
  } catch {
    return file;
  }
}

/** Put a file back on a file input. False when the browser will not allow it, and the original stays. */
export function setInputFile(input: HTMLInputElement, file: File): boolean {
  try {
    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
    return input.files?.[0] === file || input.files?.[0]?.size === file.size;
  } catch {
    return false;
  }
}
