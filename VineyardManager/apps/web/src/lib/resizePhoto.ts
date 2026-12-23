const MAX_EDGE = 1600;
const JPEG_QUALITY = 0.82;

/** Resize/re-encode a field photo so uploads stay small and EXIF/GPS is stripped. */
export async function resizePhotoForUpload(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const longest = Math.max(bitmap.width, bitmap.height);
  const scale = longest > MAX_EDGE ? MAX_EDGE / longest : 1;
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    throw new Error("Could not prepare the photo");
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (next) => (next ? resolve(next) : reject(new Error("Could not encode the photo"))),
      "image/jpeg",
      JPEG_QUALITY,
    );
  });
  return new File([blob], "field-photo.jpg", { type: "image/jpeg" });
}
