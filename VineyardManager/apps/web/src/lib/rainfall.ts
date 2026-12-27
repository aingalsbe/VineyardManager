/** True when daily rainfall meets or exceeds the vineyard rain threshold. */
export function dayMetRainThreshold(
  precipInches: number,
  thresholdInches: number,
): boolean {
  return (
    Number.isFinite(precipInches) &&
    Number.isFinite(thresholdInches) &&
    precipInches >= thresholdInches
  );
}

export const RECENT_RAINFALL_DAYS = 21;
