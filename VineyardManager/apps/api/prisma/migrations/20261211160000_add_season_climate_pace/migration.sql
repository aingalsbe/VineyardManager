-- Adaptive Season Timelines (v1.3.0 Slice 3)
-- Purely additive climate pace snapshot column; preserves all hand-written partial unique indexes.

ALTER TABLE "seasons"
  ADD COLUMN IF NOT EXISTS "climate_pace" JSONB;
