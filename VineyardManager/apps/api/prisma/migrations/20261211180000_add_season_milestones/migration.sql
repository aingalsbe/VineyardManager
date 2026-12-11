-- Adaptive Season Timelines (v1.3.0 Slice 4)
-- Purely additive observed phenology milestones JSONB column on seasons;
-- preserves all hand-written partial unique indexes.

ALTER TABLE "seasons"
  ADD COLUMN IF NOT EXISTS "milestones" JSONB NOT NULL DEFAULT '[]'::jsonb;
