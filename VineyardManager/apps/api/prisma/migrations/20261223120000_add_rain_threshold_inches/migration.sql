-- Configurable daily rain-check threshold (v1.4.0 Slice D).
-- Additive column; existing vineyards keep the historical 0.50 inch default.
-- Preserves all hand-written partial unique indexes.

ALTER TABLE "vineyards"
  ADD COLUMN IF NOT EXISTS "rain_threshold_inches" DECIMAL(4,2) NOT NULL DEFAULT 0.50;
