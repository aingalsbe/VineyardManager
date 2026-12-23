import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "../../config.js";
import { HttpError } from "../../middleware/error-handler.js";
import { detectLogoMime, LOGO_MAX_BYTES, LOGO_MIME_TO_EXT } from "../vineyards/logo.js";

export const PHOTO_MAX_BYTES = LOGO_MAX_BYTES;

export function detectPhotoMime(buffer: Buffer): string | null {
  return detectLogoMime(buffer);
}

export function photoExtension(contentType: string): string {
  const ext = LOGO_MIME_TO_EXT[contentType];
  if (!ext) {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      "Use a PNG, JPEG, or WebP image",
    );
  }
  return ext;
}

export function absolutePhotoPath(relativePath: string): string {
  const resolved = path.resolve(config.uploadDir, relativePath);
  const root = path.resolve(config.uploadDir);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new HttpError(400, "VALIDATION_ERROR", "Invalid photo path");
  }
  return resolved;
}

export function assertPhotoBuffer(buffer: Buffer): string {
  if (buffer.length === 0) {
    throw new HttpError(400, "VALIDATION_ERROR", "Choose a photo");
  }
  if (buffer.length > PHOTO_MAX_BYTES) {
    throw new HttpError(400, "VALIDATION_ERROR", "Photo must be 1 MB or smaller");
  }
  const detected = detectPhotoMime(buffer);
  if (!detected) {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      "Use a valid PNG, JPEG, or WebP image",
    );
  }
  return detected;
}

export async function writeActivityPhotoFile(
  activityId: string,
  buffer: Buffer,
): Promise<{ relativePath: string; contentType: string }> {
  const contentType = assertPhotoBuffer(buffer);
  const ext = photoExtension(contentType);
  const relativePath = path.posix.join("activities", activityId, `photo${ext}`);
  const abs = absolutePhotoPath(relativePath);
  await mkdir(path.dirname(abs), { recursive: true });
  await writeFile(abs, buffer);
  return { relativePath, contentType };
}

export async function removeActivityPhotoFile(
  relativePath: string | null,
): Promise<void> {
  if (!relativePath) return;
  try {
    await unlink(absolutePhotoPath(relativePath));
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code !== "ENOENT") throw error;
  }
}

/** Soft-deleting a work log keeps the photo file so restore can show it again. */
export function keepPhotoOnActivitySoftDelete(): boolean {
  return true;
}
