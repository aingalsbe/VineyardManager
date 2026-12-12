import type {
  VARIETY_BUD_BREAK_TIMINGS,
  VARIETY_TRAITS,
} from "./constants.js";
import type { VarietyHarvestTiming } from "./seasons.js";

export type VarietyBudBreakTiming = (typeof VARIETY_BUD_BREAK_TIMINGS)[number];
export type VarietyTrait = (typeof VARIETY_TRAITS)[number];

export interface VarietyProfile {
  budBreak?: VarietyBudBreakTiming;
  harvest?: VarietyHarvestTiming;
  traits?: VarietyTrait[];
  /** Optional short viticulture note confirmed by the grower. */
  notes?: string;
  /** Optional attribution for how the profile was populated (e.g. university extension or xAI web lookup). */
  source?: string;
}

export type VarietyProfiles = Record<string, VarietyProfile>;

export interface CalendarRuleCitation {
  id: string;
  label: string;
  source: string;
  isEstimate: boolean;
}

/**
 * Cited university guides and explicitly labeled estimates from docs/season-close-new-plan.md §4 (E2, D-10),
 * expanded with cultivar bud-break & canopy/Brix phenology rules (v1.3.0 Slice 1).
 */
export const SEASON_CALENDAR_RULES = {
  budBreak: {
    id: "bud_break_gdd",
    label: "150–250 GDD (base 50°F) from Jan 1",
    source: "Estimate (150–250 GDD base 50°F from Jan 1; varies by variety)",
    isEstimate: true,
    gddTarget: 200,
    earlyOffsetDays: -7,
    lateOffsetDays: 7,
  },
  dormantPruning: {
    id: "dormant_pruning",
    label: "14 days before estimated bud break",
    source: "Estimate (14 days before estimated bud break)",
    isEstimate: true,
    daysBeforeBudBreak: 14,
  },
  shootThinning: {
    id: "shoot_thinning",
    label: "~21 days after bud break for high-vigor varieties",
    source: "Midwest viticulture canopy guide (~21 days after bud break for high-vigor varieties)",
    isEstimate: true,
    daysAfterBudBreak: 21,
  },
  canopyAirflow: {
    id: "canopy_airflow",
    label: "~14 days after bloom for tight-cluster varieties",
    source: "Midwest bunch-rot management guide (~14 days after bloom for tight-cluster varieties)",
    isEstimate: true,
    daysAfterBloom: 14,
  },
  brixCheck: {
    id: "brix_check",
    label: "~14 days before variety harvest window",
    source: "Estimate (~14 days before expected variety harvest window)",
    isEstimate: true,
    daysBeforeHarvest: 14,
  },
  halfWeightEarly: {
    id: "half_weight_early",
    label: "1,070–1,200 GDD (base 50°F) from Apr 1",
    source: "Michigan State Extension (1,070–1,200 GDD base 50°F from Apr 1)",
    isEstimate: false,
    gddTarget: 1135,
  },
  halfWeightMidLate: {
    id: "half_weight_mid_late",
    label: "1,470–1,700 GDD (base 50°F) from Apr 1",
    source: "Michigan State Extension (1,470–1,700 GDD base 50°F from Apr 1)",
    isEstimate: false,
    gddTarget: 1585,
  },
  bloom: {
    id: "bloom_msu",
    label: "~30 days before berries reach half weight",
    source:
      "Michigan State Extension rule of thumb (~30 days before half-weight berries)",
    isEstimate: false,
    daysBeforeHalfWeight: 30,
  },
  veraison: {
    id: "veraison_wsu",
    label: "1,670–1,760 GDD (base 50°F) from Apr 1",
    source: "Washington State research (1,670–1,760 GDD base 50°F from Apr 1)",
    isEstimate: false,
    gddTarget: 1715,
  },
  harvestEarly: {
    id: "harvest_early",
    label: "~2,200 GDD (base 50°F) from Apr 1",
    source:
      "Estimate (~2,200 GDD base 50°F from Apr 1, built from Michigan State, Washington State & Nebraska guides)",
    isEstimate: true,
    gddTarget: 2200,
  },
  harvestMid: {
    id: "harvest_mid",
    label: "~2,600 GDD (base 50°F) from Apr 1",
    source:
      "Estimate (~2,600 GDD base 50°F from Apr 1, built from Michigan State, Washington State & Nebraska guides)",
    isEstimate: true,
    gddTarget: 2600,
  },
  harvestLate: {
    id: "harvest_late",
    label: "~3,000 GDD (base 50°F) from Apr 1",
    source:
      "Estimate (~3,000 GDD base 50°F from Apr 1; Nebraska study cold-hardy hybrids 2,750–3,030 GDD)",
    isEstimate: true,
    gddTarget: 3000,
  },
  firstFallFrost: {
    id: "first_fall_frost",
    label: "After typical first fall frost (<= 32°F)",
    source: "Open-Meteo 10-year historical first fall frost",
    isEstimate: false,
  },
  lastSpringFrost: {
    id: "last_spring_frost",
    label: "Around typical last spring frost (<= 32°F)",
    source: "Open-Meteo 10-year historical last spring frost",
    isEstimate: false,
  },
} as const;

export interface VarietyTimingSuggestion {
  timing: VarietyHarvestTiming;
  source: string;
}

export interface VarietyProfileSuggestion {
  budBreak: VarietyBudBreakTiming;
  harvest: VarietyHarvestTiming;
  traits: VarietyTrait[];
  source: string;
}

const WELL_KNOWN_VARIETY_PROFILES: ReadonlyArray<{
  names: readonly string[];
  budBreak: VarietyBudBreakTiming;
  harvest: VarietyHarvestTiming;
  traits: readonly VarietyTrait[];
  source: string;
}> = [
  {
    names: ["chardonnay"],
    budBreak: "early",
    harvest: "early",
    traits: ["cold_tender"],
    source: "Michigan State Extension",
  },
  {
    names: ["pinot noir"],
    budBreak: "early",
    harvest: "early",
    traits: ["tight_clusters", "cold_tender"],
    source: "Michigan State Extension",
  },
  {
    names: ["concord"],
    budBreak: "early",
    harvest: "early",
    traits: ["high_vigor"],
    source: "Michigan State Extension",
  },
  {
    names: ["chardonel"],
    budBreak: "early",
    harvest: "mid",
    traits: ["cold_tender"],
    source: "Michigan State Extension",
  },
  {
    names: ["seyval", "seyval blanc"],
    budBreak: "mid",
    harvest: "mid",
    traits: ["tight_clusters"],
    source: "Michigan State Extension",
  },
  {
    names: ["traminette"],
    budBreak: "mid",
    harvest: "mid",
    traits: [],
    source: "Michigan State Extension",
  },
  {
    names: ["merlot"],
    budBreak: "mid",
    harvest: "mid",
    traits: ["cold_tender"],
    source: "Michigan State Extension",
  },
  {
    names: ["chambourcin"],
    budBreak: "mid",
    harvest: "late",
    traits: ["cold_tender"],
    source: "Midwest viticulture guides (late-season hybrid)",
  },
  {
    names: ["vignoles"],
    budBreak: "late",
    harvest: "late",
    traits: ["tight_clusters"],
    source: "Nebraska study (2,750–3,030 GDD)",
  },
  {
    names: ["marquette"],
    budBreak: "early",
    harvest: "late",
    traits: [],
    source: "Nebraska study (2,750–3,030 GDD)",
  },
  {
    names: ["frontenac"],
    budBreak: "early",
    harvest: "late",
    traits: ["high_vigor"],
    source: "Nebraska study (2,750–3,030 GDD)",
  },
  {
    names: ["norton", "cynthiana"],
    budBreak: "late",
    harvest: "late",
    traits: ["high_vigor"],
    source: "Extension cultivar maturity guides (late-season)",
  },
  {
    names: ["cabernet sauvignon"],
    budBreak: "late",
    harvest: "late",
    traits: ["cold_tender"],
    source: "Extension cultivar maturity guides (late-season)",
  },
];

const PROFILE_LOOKUP = new Map<string, VarietyProfileSuggestion>();
for (const entry of WELL_KNOWN_VARIETY_PROFILES) {
  for (const name of entry.names) {
    PROFILE_LOOKUP.set(name, {
      budBreak: entry.budBreak,
      harvest: entry.harvest,
      traits: [...entry.traits],
      source: entry.source,
    });
  }
}

/**
 * Look up a non-binding cultivar phenology suggestion (bud break, harvest, traits).
 * Unknown varieties return null. Suggestions are NEVER auto-saved without user confirmation.
 */
export function suggestVarietyProfile(
  varietyName: string,
): VarietyProfileSuggestion | null {
  const key = varietyName.trim().toLowerCase();
  if (!key) return null;
  const found = PROFILE_LOOKUP.get(key);
  if (!found) return null;
  return {
    budBreak: found.budBreak,
    harvest: found.harvest,
    traits: [...found.traits],
    source: found.source,
  };
}

/**
 * Look up a non-binding early/mid/late harvest suggestion for well-known grape varieties (E4).
 * Unknown varieties return null. Suggestions are NEVER auto-saved without user confirmation.
 */
export function suggestVarietyHarvestTiming(
  varietyName: string,
): VarietyTimingSuggestion | null {
  const profile = suggestVarietyProfile(varietyName);
  if (!profile) return null;
  return { timing: profile.harvest, source: profile.source };
}
