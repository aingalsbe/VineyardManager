-- Field photo notes on work logs (v1.4.0 Slice C).
-- Additive columns only. Preserves all hand-written partial unique indexes.

ALTER TABLE "activities"
  ADD COLUMN IF NOT EXISTS "photo_path" TEXT,
  ADD COLUMN IF NOT EXISTS "photo_content_type" TEXT;
