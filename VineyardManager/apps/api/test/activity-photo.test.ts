import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { createApp } from "../src/app.js";
import {
  assertPhotoBuffer,
  detectPhotoMime,
  keepPhotoOnActivitySoftDelete,
  PHOTO_MAX_BYTES,
} from "../src/modules/activities/activity-photo.js";
import { requireOperate } from "../src/modules/auth/auth.middleware.js";
import { HttpError } from "../src/middleware/error-handler.js";
import { assertSeasonWritable } from "../src/modules/seasons/seasons.service.js";

const PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const WEBP = Buffer.concat([
  Buffer.from("RIFF"),
  Buffer.from([0x10, 0x00, 0x00, 0x00]),
  Buffer.from("WEBP"),
]);
const SVG = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>");
const FAKE = Buffer.from("not-an-image");

async function startServer(app: ReturnType<typeof createApp>) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

test("photo magic bytes accept PNG, JPEG, and WebP and reject SVG or renamed files", () => {
  assert.equal(detectPhotoMime(PNG), "image/png");
  assert.equal(detectPhotoMime(JPEG), "image/jpeg");
  assert.equal(detectPhotoMime(WEBP), "image/webp");
  assert.equal(detectPhotoMime(SVG), null);
  assert.equal(detectPhotoMime(FAKE), null);
  assert.equal(assertPhotoBuffer(PNG), "image/png");
  assert.throws(() => assertPhotoBuffer(SVG), (error: unknown) => {
    assert.ok(error instanceof HttpError);
    assert.equal(error.status, 400);
    return true;
  });
});

test("oversized photos are rejected", () => {
  const huge = Buffer.concat([PNG, Buffer.alloc(PHOTO_MAX_BYTES)]);
  assert.throws(() => assertPhotoBuffer(huge), (error: unknown) => {
    assert.ok(error instanceof HttpError);
    assert.match(error.message, /1 MB/);
    return true;
  });
});

test("GET activity photo returns 401 when signed out", async () => {
  const { baseUrl, close } = await startServer(createApp({ rateLimit: false }));
  try {
    const res = await fetch(
      `${baseUrl}/api/v1/vineyards/11111111-1111-4111-8111-111111111111/activities/22222222-2222-4222-8222-222222222222/photo`,
    );
    assert.equal(res.status, 401);
  } finally {
    await close();
  }
});

test("viewer cannot upload or delete activity photos", async () => {
  const forbidden = await new Promise<HttpError | null>((resolve) => {
    requireOperate(
      {
        user: {
          id: "v",
          email: "viewer@example.test",
          displayName: "V",
          role: "viewer",
          disabledAt: null,
        },
      } as never,
      {} as never,
      (err?: unknown) => resolve((err as HttpError) ?? null),
    );
  });
  assert.ok(forbidden);
  assert.equal(forbidden.status, 403);
});

test("closed-season photo writes are refused", async () => {
  await assert.rejects(
    () =>
      assertSeasonWritable(
        {
          season: {
            findUnique: async () => ({ status: "closed" }),
          },
        } as never,
        { seasonId: "season-1", season: { status: "closed" } },
      ),
    (error: unknown) => {
      assert.ok(error instanceof HttpError);
      assert.equal(error.status, 409);
      return true;
    },
  );
});

test("soft-deleted work logs keep the photo file for restore", () => {
  assert.equal(keepPhotoOnActivitySoftDelete(), true);
});
