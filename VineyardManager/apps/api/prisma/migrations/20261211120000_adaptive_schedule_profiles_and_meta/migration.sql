-- Adaptive Season Timelines (v1.3.0 Slices 1 & 2)
-- Purely additive columns; preserves all hand-written partial unique indexes.

ALTER TABLE "vineyards"
  ADD COLUMN IF NOT EXISTS "variety_profiles" JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE "tasks"
  ADD COLUMN IF NOT EXISTS "stage" TEXT,
  ADD COLUMN IF NOT EXISTS "variety" TEXT,
  ADD COLUMN IF NOT EXISTS "schedule_meta" JSONB;
