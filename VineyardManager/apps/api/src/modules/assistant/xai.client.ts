import {
  VARIETY_BUD_BREAK_TIMINGS,
  VARIETY_HARVEST_TIMINGS,
  VARIETY_TRAITS,
  sanitizeHttpUrl,
  xaiVarietyPayloadSchema,
  type VarietyLookupCitation,
  type XaiVarietyPayload,
} from "@vineyard/shared";
import { config } from "../../config.js";

const VARIETY_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    budBreak: {
      type: ["string", "null"],
      enum: [...VARIETY_BUD_BREAK_TIMINGS, null],
    },
    harvest: {
      type: ["string", "null"],
      enum: [...VARIETY_HARVEST_TIMINGS, null],
    },
    traits: {
      type: "array",
      items: {
        type: "string",
        enum: [...VARIETY_TRAITS],
      },
    },
    notes: {
      type: "string",
    },
    source: {
      type: "string",
    },
    confidence: {
      type: "string",
      enum: ["high", "medium", "low"],
    },
    citations: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          title: { type: "string" },
          url: { type: ["string", "null"] },
        },
        required: ["title", "url"],
      },
    },
  },
  required: [
    "budBreak",
    "harvest",
    "traits",
    "notes",
    "source",
    "confidence",
    "citations",
  ],
} as const;

export interface XaiVarietyQueryOptions {
  variety: string;
  locationContext: string | null;
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match?.[1] ? match[1].trim() : trimmed;
}

function extractOutputTextAndAnnotations(body: unknown): {
  text: string | null;
  annotationCitations: VarietyLookupCitation[];
} {
  if (!body || typeof body !== "object") {
    return { text: null, annotationCitations: [] };
  }
  const obj = body as Record<string, unknown>;
  const annotationCitations: VarietyLookupCitation[] = [];
  let text: string | null =
    typeof obj.output_text === "string" && obj.output_text.trim().length > 0
      ? obj.output_text
      : null;

  if (Array.isArray(obj.output)) {
    for (const item of obj.output) {
      if (!item || typeof item !== "object") continue;
      const outItem = item as Record<string, unknown>;
      if (!Array.isArray(outItem.content)) continue;
      for (const part of outItem.content) {
        if (!part || typeof part !== "object") continue;
        const c = part as Record<string, unknown>;
        if (!text && typeof c.text === "string" && c.text.trim().length > 0) {
          text = c.text;
        }
        if (Array.isArray(c.annotations)) {
          for (const ann of c.annotations) {
            if (!ann || typeof ann !== "object") continue;
            const a = ann as Record<string, unknown>;
            const url = sanitizeHttpUrl(
              typeof a.url === "string" ? a.url : null,
            );
            if (!url) continue;
            const title =
              typeof a.title === "string" && a.title.trim().length > 0
                ? a.title.trim().slice(0, 160)
                : new URL(url).hostname;
            annotationCitations.push({ title, url });
          }
        }
      }
    }
  }

  // Fallback for OpenAI-compatible chat.completions response shape if ever returned
  if (!text && Array.isArray(obj.choices)) {
    const first = obj.choices[0] as Record<string, unknown> | undefined;
    const msg = first?.message as Record<string, unknown> | undefined;
    if (typeof msg?.content === "string" && msg.content.trim().length > 0) {
      text = msg.content;
    }
  }

  return { text, annotationCitations };
}

function mergeCitations(
  modelCitations: Array<{ title: string; url?: string | null }>,
  annotationCitations: VarietyLookupCitation[],
): VarietyLookupCitation[] {
  const seenUrls = new Set<string>();
  const seenTitles = new Set<string>();
  const merged: VarietyLookupCitation[] = [];

  const push = (title: string, rawUrl: string | null | undefined) => {
    const cleanTitle = title.trim().slice(0, 160);
    if (!cleanTitle) return;
    const cleanUrl = sanitizeHttpUrl(rawUrl);
    if (cleanUrl) {
      if (seenUrls.has(cleanUrl)) return;
      seenUrls.add(cleanUrl);
    } else {
      const key = cleanTitle.toLowerCase();
      if (seenTitles.has(key)) return;
      seenTitles.add(key);
    }
    merged.push({ title: cleanTitle, url: cleanUrl });
  };

  for (const c of modelCitations) {
    push(c.title, c.url);
  }
  for (const c of annotationCitations) {
    push(c.title, c.url);
  }
  return merged.slice(0, 6);
}

/**
 * Queries xAI's Responses API with live web_search for grape variety phenology
 * (bud break, harvest window, traits, concise viticulture note, and university/extension citations).
 */
export async function queryXaiVarietyProfile(
  options: XaiVarietyQueryOptions,
): Promise<XaiVarietyPayload & { citations: VarietyLookupCitation[] }> {
  const apiKey = options.apiKey ?? config.xaiApiKey;
  if (!apiKey) {
    throw new Error("XAI_API_KEY is not configured");
  }
  const model = options.model ?? config.xaiModel;
  const baseUrl = (options.baseUrl ?? config.xaiBaseUrl).replace(/\/+$/, "");
  const timeoutMs = options.timeoutMs ?? config.xaiTimeoutMs;
  const fetchFn = options.fetchImpl ?? fetch;

  const locationLine = options.locationContext
    ? `Vineyard location / climate context: ${options.locationContext}.`
    : "Vineyard location: United States (general cool-to-moderate viticulture climate).";

  const systemPrompt = [
    "You are a viticulture reference assistant for a small-vineyard operations app.",
    "Use web search to find authoritative university extension or viticulture facts for the requested grape variety (Vitis vinifera, French-American hybrid, American, or cold-hardy cultivar).",
    "Classify:",
    "- budBreak: 'early' (frost-prone early push), 'mid' (average), 'late' (escapes many spring frosts), or null if truly unknown.",
    "- harvest: 'early' (~2,200 GDD), 'mid' (~2,600 GDD), 'late' (~3,000 GDD), or null if truly unknown.",
    "- traits: subset of ['tight_clusters', 'high_vigor', 'cold_tender'] — only include traits clearly supported by extension guides for this variety.",
    "- notes: 1 to 2 plain-English sentences (max 350 chars) helpful to a vineyard manager (mention frost risk, cluster tightness/rot watch, vigor, or cold hardiness as relevant to their climate).",
    "- source: short source label (e.g., 'University of Missouri & Cornell Extension via xAI web search').",
    "- confidence: 'high' (well-documented cultivar), 'medium' (regional/minor hybrid), or 'low' (uncertain/unrecognized name).",
    "- citations: up to 4 real university extension or viticulture source titles and URLs found in search.",
    "Return ONLY valid JSON matching the schema. Do not invent URLs.",
  ].join("\n");

  const userPrompt = `Research the grape variety "${options.variety}".\n${locationLine}`;

  const response = await fetchFn(`${baseUrl}/responses`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      tools: [{ type: "web_search" }],
      input: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      text: {
        format: {
          type: "json_schema",
          name: "grape_variety_profile",
          strict: true,
          schema: VARIETY_JSON_SCHEMA,
        },
      },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    throw new Error(`xAI Responses API returned HTTP ${response.status}`);
  }

  const rawBody: unknown = await response.json();
  const { text, annotationCitations } = extractOutputTextAndAnnotations(rawBody);
  if (!text) {
    throw new Error("xAI Responses API returned empty output");
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(stripJsonFences(text));
  } catch {
    throw new Error("xAI Responses API returned non-JSON content");
  }

  const validated = xaiVarietyPayloadSchema.parse(parsedJson);
  const dedupedTraits = [...new Set(validated.traits)];
  const citations = mergeCitations(validated.citations, annotationCitations);

  return {
    ...validated,
    traits: dedupedTraits,
    citations,
  };
}
