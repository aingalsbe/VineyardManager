import assert from "node:assert/strict";
import test from "node:test";
import {
  describeProfileScheduleTasks,
  sanitizeHttpUrl,
  varietyLookupRequestSchema,
  varietyProfileSchema,
} from "@vineyard/shared";
import {
  clearVarietyLookupCache,
  resolveVarietyLookup,
} from "../src/modules/assistant/variety-lookup.service.js";
import { queryXaiVarietyProfile } from "../src/modules/assistant/xai.client.js";

test("v1.3.1: xai.client parses structured JSON output, merges url_citation annotations, and sanitizes unsafe URLs", async () => {
  const mockFetch: typeof fetch = async (url, init) => {
    assert.equal(String(url), "https://api.x.ai/v1/responses");
    const reqBody = JSON.parse(String(init?.body));
    assert.equal(reqBody.model, "grok-4-1-fast");
    assert.deepEqual(reqBody.tools, [{ type: "web_search" }]);

    return new Response(
      JSON.stringify({
        output: [
          {
            type: "message",
            content: [
              {
                type: "output_text",
                text: JSON.stringify({
                  budBreak: "late",
                  harvest: "mid",
                  traits: ["high_vigor", "tight_clusters", "high_vigor"],
                  notes:
                    "Cold-hardy hybrid with late bud break and tight clusters requiring good canopy airflow.",
                  source: "University of Minnesota Extension",
                  confidence: "high",
                  citations: [
                    {
                      title: "UMN Cold Climate Grapes",
                      url: "https://extension.umn.edu/fruit/growing-grapes",
                    },
                    {
                      title: "Bad javascript link",
                      url: "javascript:alert(1)",
                    },
                  ],
                }),
                annotations: [
                  {
                    type: "url_citation",
                    title: "Cornell Viticulture Guide",
                    url: "https://grapesandwine.cals.cornell.edu/",
                  },
                ],
              },
            ],
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  const parsed = await queryXaiVarietyProfile({
    variety: "La Crescent",
    locationContext: "Augusta, MO",
    apiKey: "test-key",
    fetchImpl: mockFetch,
  });

  assert.equal(parsed.budBreak, "late");
  assert.equal(parsed.harvest, "mid");
  assert.deepEqual(parsed.traits, ["high_vigor", "tight_clusters"]);
  assert.equal(parsed.confidence, "high");
  assert.equal(parsed.citations.length, 3);
  assert.equal(
    parsed.citations[0]?.url,
    "https://extension.umn.edu/fruit/growing-grapes",
  );
  // Unsafe javascript: URL must be stripped to null
  assert.equal(parsed.citations[1]?.url, null);
  assert.equal(
    parsed.citations[2]?.url,
    "https://grapesandwine.cals.cornell.edu/",
  );
});

test("v1.3.1: resolveVarietyLookup uses xAI when key is present, caches for 24h, and falls back transparently on error or missing key", async () => {
  clearVarietyLookupCache();
  let calls = 0;
  let now = 1_700_000_000_000;

  const mockQuery: typeof queryXaiVarietyProfile = async (opts) => {
    calls += 1;
    return {
      budBreak: "early",
      harvest: "early",
      traits: ["tight_clusters"],
      notes: `Live researched note for ${opts.variety}`,
      source: "Cornell Extension via xAI",
      confidence: "high",
      citations: [
        { title: "Cornell Extension", url: "https://grapesandwine.cals.cornell.edu/" },
      ],
    };
  };

  // 1. Live xAI hit
  const first = await resolveVarietyLookup(
    { variety: "Vignoles", locationContext: "Augusta, MO" },
    { apiKey: "xai-test", queryXai: mockQuery, nowMs: () => now },
  );
  assert.equal(first.mode, "xai_web");
  assert.equal(first.cached, false);
  assert.equal(first.fallbackNotice, null);
  assert.equal(calls, 1);

  // 2. Second lookup within 24h hits cache without calling xAI again
  const second = await resolveVarietyLookup(
    { variety: "vignoles", locationContext: "Augusta, MO" },
    { apiKey: "xai-test", queryXai: mockQuery, nowMs: () => now + 60_000 },
  );
  assert.equal(second.mode, "xai_web");
  assert.equal(second.cached, true);
  assert.equal(calls, 1);

  // 3. No API key falls back cleanly to built-in university catalog for known grapes
  const builtin = await resolveVarietyLookup(
    { variety: "Norton", locationContext: "Augusta, MO" },
    { apiKey: "", nowMs: () => now },
  );
  assert.equal(builtin.mode, "builtin_catalog");
  assert.equal(builtin.suggested.budBreak, "late");
  assert.equal(builtin.suggested.harvest, "late");
  assert.ok(builtin.fallbackNotice?.includes("XAI_API_KEY"));

  // 4. No API key + unknown grape returns manual_empty template with helpful notice
  const unknown = await resolveVarietyLookup(
    { variety: "Mystery Hybrid 99", locationContext: "Augusta, MO" },
    { apiKey: "", nowMs: () => now },
  );
  assert.equal(unknown.mode, "manual_empty");
  assert.equal(unknown.suggested.budBreak, null);
  assert.equal(unknown.suggested.harvest, null);
  assert.deepEqual(unknown.suggested.traits, []);
  assert.ok(unknown.fallbackNotice?.includes("Mystery Hybrid 99"));

  // 5. xAI runtime error falls back cleanly to built-in catalog without throwing
  const errored = await resolveVarietyLookup(
    { variety: "Chardonel", locationContext: "Augusta, MO" },
    {
      apiKey: "xai-test",
      queryXai: async () => {
        throw new Error("Upstream 503");
      },
      nowMs: () => now,
    },
  );
  assert.equal(errored.mode, "builtin_catalog");
  assert.equal(errored.suggested.harvest, "mid");
  assert.ok(errored.fallbackNotice?.includes("temporarily unavailable"));
});

test("v1.3.1: shared schemas, URL sanitizer, and schedule-impact preview helper validate cleanly", () => {
  assert.equal(sanitizeHttpUrl("https://example.edu/grapes"), "https://example.edu/grapes");
  assert.equal(sanitizeHttpUrl("javascript:alert(1)"), null);
  assert.equal(sanitizeHttpUrl("data:text/html,hi"), null);

  const req = varietyLookupRequestSchema.parse({ variety: "  Chardonel  " });
  assert.equal(req.variety, "Chardonel");

  const profile = varietyProfileSchema.parse({
    budBreak: "early",
    harvest: "early",
    traits: ["tight_clusters", "high_vigor"],
    notes: "Watch spring frost and pull leaves around bloom.",
    source: "Missouri State Extension",
  });
  assert.equal(profile.notes, "Watch spring frost and pull leaves around bloom.");

  const preview = describeProfileScheduleTasks("Vignoles", profile);
  assert.ok(preview.some((line) => /frost watch/i.test(line)));
  assert.ok(preview.some((line) => /Shoot thinning/i.test(line)));
  assert.ok(preview.some((line) => /Canopy airflow/i.test(line)));
  assert.ok(preview.some((line) => /early harvest window/i.test(line)));
});
