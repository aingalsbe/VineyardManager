-- Per-vineyard automatic calendar-year season rollover (v1.4.1 Slice 4).
-- Additive column; existing vineyards stay off until a Power User enables it.
-- Preserves all hand-written partial unique indexes.

ALTER TABLE "vineyards"
  ADD COLUMN IF NOT EXISTS "auto_rollover_enabled" BOOLEAN NOT NULL DEFAULT false;
