import { z } from "zod";
import {
  VARIETY_BUD_BREAK_TIMINGS,
  VARIETY_HARVEST_TIMINGS,
  VARIETY_TRAITS,
} from "./constants.js";
import type { VarietyHarvestTiming } from "./seasons.js";
import type {
  VarietyBudBreakTiming,
  VarietyProfile,
  VarietyTrait,
} from "./variety-rules.js";

export const VARIETY_LOOKUP_MODES = [
  "xai_web",
  "builtin_catalog",
  "manual_empty",
] as const;
export type VarietyLookupMode = (typeof VARIETY_LOOKUP_MODES)[number];

export const VARIETY_LOOKUP_CONFIDENCES = ["high", "medium", "low"] as const;
export type VarietyLookupConfidence =
  (typeof VARIETY_LOOKUP_CONFIDENCES)[number];

export interface VarietyLookupCitation {
  title: string;
  url: string | null;
}

export interface VarietyLookupSuggestedProfile {
  budBreak: VarietyBudBreakTiming | null;
  harvest: VarietyHarvestTiming | null;
  traits: VarietyTrait[];
  notes: string;
  source: string;
}

export interface VarietyLookupResult {
  variety: string;
  mode: VarietyLookupMode;
  cached: boolean;
  fallbackNotice: string | null;
  locationContext: string | null;
  suggested: VarietyLookupSuggestedProfile;
  confidence: VarietyLookupConfidence;
  citations: VarietyLookupCitation[];
}

export const varietyLookupRequestSchema = z.object({
  variety: z
    .string()
    .trim()
    .min(1, "Enter a grape variety name")
    .max(80, "Variety name must be at most 80 characters"),
});
export type VarietyLookupRequest = z.infer<typeof varietyLookupRequestSchema>;

export function sanitizeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  if (!/^https?:\/\/[a-z0-9.-]+(?::\d+)?(?:\/[^\s"'<>]*)?$/i.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export const xaiVarietyPayloadSchema = z.object({
  budBreak: z.enum(VARIETY_BUD_BREAK_TIMINGS).nullable(),
  harvest: z.enum(VARIETY_HARVEST_TIMINGS).nullable(),
  traits: z.array(z.enum(VARIETY_TRAITS)).max(3).default([]),
  notes: z.string().trim().max(500).default(""),
  source: z.string().trim().max(200).default("xAI viticulture research"),
  confidence: z.enum(VARIETY_LOOKUP_CONFIDENCES).default("medium"),
  citations: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(160),
        url: z.string().nullable().optional(),
      }),
    )
    .max(6)
    .default([]),
});
export type XaiVarietyPayload = z.infer<typeof xaiVarietyPayloadSchema>;

/**
 * Pure helper describing which variety-specific tasks a given phenology profile
 * will unlock in the adaptive Season Schedule Builder.
 */
export function describeProfileScheduleTasks(
  varietyName: string,
  profile: VarietyProfile,
): string[] {
  const name = varietyName.trim() || "this variety";
  const traits = new Set(profile.traits ?? []);
  const items: string[] = [];

  if (profile.budBreak === "early") {
    items.push(
      `Early-bud spring frost watch (includes ${name} before last frost)`,
    );
  }
  if (traits.has("high_vigor")) {
    items.push(
      `Shoot thinning & vigor management — ${name} (~3 weeks after bud break)`,
    );
  }
  if (traits.has("tight_clusters")) {
    items.push(
      `Canopy airflow & bunch-rot check — ${name} (~2 weeks after bloom)`,
    );
  }
  if (profile.harvest) {
    const windowWord =
      profile.harvest === "early"
        ? "early"
        : profile.harvest === "late"
          ? "late"
          : "mid-season";
    items.push(
      `Brix & maturity check + ${windowWord} harvest window — ${name}`,
    );
  } else {
    items.push(`Standard mid-season Brix & harvest window — ${name}`);
  }
  if (traits.has("cold_tender")) {
    items.push(
      `Winter cold-tender protection note on post-harvest winterize task`,
    );
  }

  return items;
}
