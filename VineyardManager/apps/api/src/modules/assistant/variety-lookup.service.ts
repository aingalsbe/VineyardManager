import {
  VARIETY_BUD_BREAK_TIMING_LABELS,
  VARIETY_HARVEST_TIMING_LABELS,
  VARIETY_TRAIT_SHORT_LABELS,
  suggestVarietyProfile,
  type VarietyLookupResult,
} from "@vineyard/shared";
import { config } from "../../config.js";
import { prisma } from "../../db/prisma.js";
import { HttpError } from "../../middleware/error-handler.js";
import {
  queryXaiVarietyProfile,
  type XaiVarietyQueryOptions,
} from "./xai.client.js";

const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const CACHE_MAX_ENTRIES = 500;

interface CacheEntry {
  expiresAt: number;
  result: VarietyLookupResult;
}

const lookupCache = new Map<string, CacheEntry>();

export function clearVarietyLookupCache(): void {
  lookupCache.clear();
}

function buildLocationContext(vineyard: {
  address: string;
  lat: { toString(): string } | number | null;
  lng: { toString(): string } | number | null;
  timezone: string;
}): string | null {
  const parts: string[] = [];
  if (vineyard.address.trim()) parts.push(vineyard.address.trim());
  if (vineyard.lat != null && vineyard.lng != null) {
    const latNum = Number(vineyard.lat.toString());
    const lngNum = Number(vineyard.lng.toString());
    if (Number.isFinite(latNum) && Number.isFinite(lngNum)) {
      parts.push(`(${latNum.toFixed(2)}, ${lngNum.toFixed(2)})`);
    }
  }
  if (vineyard.timezone.trim()) parts.push(vineyard.timezone.trim());
  return parts.length > 0 ? parts.join(" · ") : null;
}

function buildBuiltinFallbackNotes(
  variety: string,
  suggestion: NonNullable<ReturnType<typeof suggestVarietyProfile>>,
): string {
  const traitText =
    suggestion.traits.length > 0
      ? ` Notable traits: ${suggestion.traits
          .map((t) => VARIETY_TRAIT_SHORT_LABELS[t].toLowerCase())
          .join(", ")}.`
      : "";
  return `${variety}: ${VARIETY_BUD_BREAK_TIMING_LABELS[suggestion.budBreak].toLowerCase()} bud break and ${VARIETY_HARVEST_TIMING_LABELS[suggestion.harvest].toLowerCase()}-season harvest window per ${suggestion.source}.${traitText}`;
}

export interface LookupVarietyDeps {
  apiKey?: string;
  queryXai?: typeof queryXaiVarietyProfile;
  nowMs?: () => number;
}

/**
 * Pure core resolver so unit tests can exercise xAI success, 24h caching,
 * missing-key fallback, and xAI-error fallback without touching Postgres.
 */
export async function resolveVarietyLookup(
  input: {
    variety: string;
    locationContext: string | null;
  },
  deps: LookupVarietyDeps = {},
): Promise<VarietyLookupResult> {
  const variety = input.variety.trim();
  const now = deps.nowMs ?? Date.now;
  const apiKey = deps.apiKey ?? config.xaiApiKey;
  const queryXai = deps.queryXai ?? queryXaiVarietyProfile;

  const cacheKey = `${variety.toLowerCase()}::${(input.locationContext ?? "").toLowerCase()}::${apiKey ? "xai" : "builtin"}`;
  const cached = lookupCache.get(cacheKey);
  if (cached && cached.expiresAt > now()) {
    return { ...cached.result, cached: true };
  }

  let xaiFailure = false;
  if (apiKey) {
    try {
      const xaiOpts: XaiVarietyQueryOptions = {
        variety,
        locationContext: input.locationContext,
        apiKey,
      };
      const ai = await queryXai(xaiOpts);
      const result: VarietyLookupResult = {
        variety,
        mode: "xai_web",
        cached: false,
        fallbackNotice: null,
        locationContext: input.locationContext,
        suggested: {
          budBreak: ai.budBreak,
          harvest: ai.harvest,
          traits: ai.traits,
          notes: ai.notes,
          source: ai.source || "xAI viticulture web search",
        },
        confidence: ai.confidence,
        citations: ai.citations,
      };
      if (lookupCache.size >= CACHE_MAX_ENTRIES) {
        const oldestKey = lookupCache.keys().next().value;
        if (oldestKey) lookupCache.delete(oldestKey);
      }
      lookupCache.set(cacheKey, { expiresAt: now() + CACHE_TTL_MS, result });
      return result;
    } catch (err) {
      xaiFailure = true;
      console.warn(
        `[assistant] xAI variety lookup failed for "${variety}":`,
        err instanceof Error ? err.message : "unknown error",
      );
    }
  }

  const builtin = suggestVarietyProfile(variety);
  if (builtin) {
    const result: VarietyLookupResult = {
      variety,
      mode: "builtin_catalog",
      cached: false,
      fallbackNotice: xaiFailure
        ? "Live web research is temporarily unavailable — showing our built-in university catalog estimate."
        : "Showing built-in university catalog estimate. Add XAI_API_KEY to API settings for live web research on any variety.",
      locationContext: input.locationContext,
      suggested: {
        budBreak: builtin.budBreak,
        harvest: builtin.harvest,
        traits: [...builtin.traits],
        notes: buildBuiltinFallbackNotes(variety, builtin),
        source: builtin.source,
      },
      confidence: "high",
      citations: [{ title: builtin.source, url: null }],
    };
    if (!xaiFailure) {
      lookupCache.set(cacheKey, { expiresAt: now() + CACHE_TTL_MS, result });
    }
    return result;
  }

  return {
    variety,
    mode: "manual_empty",
    cached: false,
    fallbackNotice: xaiFailure
      ? `Live web research is temporarily unavailable and “${variety}” isn’t in the built-in catalog yet. Enter your values below to confirm and save.`
      : `“${variety}” isn’t in the built-in catalog yet. Add XAI_API_KEY to API settings for live web research, or set the values manually below.`,
    locationContext: input.locationContext,
    suggested: {
      budBreak: null,
      harvest: null,
      traits: [],
      notes: "",
      source: "Manual entry",
    },
    confidence: "low",
    citations: [],
  };
}

export async function lookupVarietyForVineyard(
  vineyardId: string,
  variety: string,
): Promise<VarietyLookupResult> {
  const vineyard = await prisma.vineyard.findFirst({
    where: { id: vineyardId, deletedAt: null },
    select: { id: true, address: true, lat: true, lng: true, timezone: true },
  });
  if (!vineyard) {
    throw new HttpError(404, "NOT_FOUND", "Vineyard not found");
  }

  return resolveVarietyLookup({
    variety,
    locationContext: buildLocationContext(vineyard),
  });
}
