import { useState, type FormEvent } from "react";
import {
  VARIETY_BUD_BREAK_TIMINGS,
  VARIETY_BUD_BREAK_TIMING_LABELS,
  VARIETY_HARVEST_TIMINGS,
  VARIETY_HARVEST_TIMING_LABELS,
  VARIETY_TRAITS,
  VARIETY_TRAIT_SHORT_LABELS,
  suggestVarietyProfile,
  type VarietyBudBreakTiming,
  type VarietyHarvestTags,
  type VarietyHarvestTiming,
  type VarietyProfile,
  type VarietyProfiles,
  type VarietyTrait,
} from "@vineyard/shared";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, updateVineyard } from "@/lib/api";

function profilesMatchSuggestion(
  current: VarietyProfile,
  suggested: {
    budBreak: VarietyBudBreakTiming;
    harvest: VarietyHarvestTiming;
    traits: VarietyTrait[];
  },
): boolean {
  if (current.budBreak !== suggested.budBreak) return false;
  if (current.harvest !== suggested.harvest) return false;
  const curTraits = [...(current.traits ?? [])].sort();
  const sugTraits = [...suggested.traits].sort();
  if (curTraits.length !== sugTraits.length) return false;
  return curTraits.every((t, i) => t === sugTraits[i]);
}

export function VarietyCatalogCard({
  vineyardId,
  catalog,
  harvestTags = {},
  varietyProfiles = {},
  usedOnRows,
  onSaved,
  readOnly = false,
}: {
  vineyardId: string;
  catalog: string[];
  harvestTags?: VarietyHarvestTags;
  varietyProfiles?: VarietyProfiles;
  usedOnRows: string[];
  onSaved: () => Promise<void> | void;
  readOnly?: boolean;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const used = new Set(usedOnRows.map((item) => item.trim().toLowerCase()));

  function effectiveProfile(entry: string): VarietyProfile {
    const saved = varietyProfiles[entry];
    const harvest = saved?.harvest ?? harvestTags[entry];
    return {
      ...(saved?.budBreak ? { budBreak: saved.budBreak } : {}),
      ...(harvest ? { harvest } : {}),
      ...(saved?.traits ? { traits: saved.traits } : {}),
    };
  }

  async function persist(
    nextCatalog: string[],
    nextProfiles?: VarietyProfiles,
  ) {
    setSaving(true);
    setError(null);
    try {
      const payload: {
        varietyCatalog: string[];
        varietyProfiles?: VarietyProfiles;
        varietyHarvestTags?: VarietyHarvestTags;
      } = { varietyCatalog: nextCatalog };

      if (nextProfiles !== undefined) {
        payload.varietyProfiles = nextProfiles;
        const syncedTags: VarietyHarvestTags = {};
        for (const [key, profile] of Object.entries(nextProfiles)) {
          if (profile.harvest) syncedTags[key] = profile.harvest;
        }
        payload.varietyHarvestTags = syncedTags;
      }

      await updateVineyard(vineyardId, payload);
      await onSaved();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not save varieties",
      );
    } finally {
      setSaving(false);
    }
  }

  async function persistProfile(
    varietyName: string,
    patch: Partial<{
      budBreak: VarietyBudBreakTiming | "";
      harvest: VarietyHarvestTiming | "";
      traits: VarietyTrait[];
    }>,
  ) {
    const current = effectiveProfile(varietyName);
    const nextEntry: VarietyProfile = {};
    const nextBud =
      patch.budBreak !== undefined ? patch.budBreak : (current.budBreak ?? "");
    const nextHarvest =
      patch.harvest !== undefined ? patch.harvest : (current.harvest ?? "");
    const nextTraits =
      patch.traits !== undefined ? patch.traits : (current.traits ?? []);

    if (nextBud) nextEntry.budBreak = nextBud;
    if (nextHarvest) nextEntry.harvest = nextHarvest;
    if (nextTraits.length > 0) nextEntry.traits = nextTraits;

    const nextProfiles: VarietyProfiles = { ...varietyProfiles };
    for (const key of catalog) {
      if (!nextProfiles[key] && harvestTags[key]) {
        nextProfiles[key] = { harvest: harvestTags[key] };
      }
    }
    if (
      !nextEntry.budBreak &&
      !nextEntry.harvest &&
      (!nextEntry.traits || nextEntry.traits.length === 0)
    ) {
      delete nextProfiles[varietyName];
    } else {
      nextProfiles[varietyName] = nextEntry;
    }

    await persist(catalog, nextProfiles);
  }

  async function toggleTrait(varietyName: string, trait: VarietyTrait) {
    const current = effectiveProfile(varietyName);
    const existing = current.traits ?? [];
    const nextTraits = existing.includes(trait)
      ? existing.filter((t) => t !== trait)
      : [...existing, trait];
    await persistProfile(varietyName, { traits: nextTraits });
  }

  async function onAdd(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Enter a variety");
      return;
    }
    const exists = catalog.some(
      (item) => item.toLowerCase() === trimmed.toLowerCase(),
    );
    if (exists) {
      setError("That variety is already on the list");
      return;
    }
    setName("");
    // E4: Adding a variety never auto-saves suggested phenology profiles.
    await persist([...catalog, trimmed].sort((a, b) => a.localeCompare(b)));
  }

  async function onRemove(entry: string) {
    if (used.has(entry.trim().toLowerCase())) {
      setError(`“${entry}” is still on a row. Change the row first.`);
      return;
    }
    const nextProfiles: VarietyProfiles = { ...varietyProfiles };
    delete nextProfiles[entry];
    await persist(
      catalog.filter((item) => item !== entry),
      nextProfiles,
    );
  }

  return (
    <Card>
      <p className="text-sm font-medium text-primary">Varieties & phenology</p>
      <CardTitle className="mt-1">Grapes you grow</CardTitle>
      <CardDescription>
        Confirm bud break, harvest window, and growth traits for each grape.
        Your season schedule adds variety-specific tasks only where biology
        diverges (early-bud frost watch, shoot thinning, bunch-rot airflow, and
        Brix/harvest dates).
      </CardDescription>

      {catalog.length === 0 ? (
        <p className="mt-3 text-muted">No varieties yet. Add Norton, Chardonel, …</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {catalog.map((entry) => {
            const current = effectiveProfile(entry);
            const suggestion = suggestVarietyProfile(entry);
            const showSuggestionBtn =
              !readOnly &&
              suggestion !== null &&
              !profilesMatchSuggestion(current, suggestion);

            return (
              <li
                key={entry}
                className="rounded-lg border border-border/80 bg-background/50 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-base font-semibold text-foreground">
                      {entry}
                    </span>
                    {suggestion && !profilesMatchSuggestion(current, suggestion) ? (
                      <p className="mt-0.5 text-xs text-muted">
                        Suggested:{" "}
                        {VARIETY_BUD_BREAK_TIMING_LABELS[suggestion.budBreak]} bud
                        break · {VARIETY_HARVEST_TIMING_LABELS[suggestion.harvest]}{" "}
                        harvest
                        {suggestion.traits.length > 0
                          ? ` · ${suggestion.traits
                              .map((t) => VARIETY_TRAIT_SHORT_LABELS[t])
                              .join(", ")}`
                          : ""}{" "}
                        ({suggestion.source})
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {showSuggestionBtn && suggestion ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="smTouch"
                        disabled={saving}
                        onClick={() =>
                          void persistProfile(entry, {
                            budBreak: suggestion.budBreak,
                            harvest: suggestion.harvest,
                            traits: [...suggestion.traits],
                          })
                        }
                      >
                        <Sparkles className="mr-1.5 size-3.5 text-primary" />
                        Use suggested
                      </Button>
                    ) : null}
                    {readOnly ? null : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="smTouch"
                        disabled={saving}
                        onClick={() => void onRemove(entry)}
                      >
                        Remove
                      </Button>
                    )}
                  </div>
                </div>

                <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1 block text-xs font-medium text-muted">
                      Bud break
                    </span>
                    <select
                      aria-label={`Bud break timing for ${entry}`}
                      className="h-11 w-full rounded-md border border-border bg-card px-2.5 text-sm sm:h-9 disabled:cursor-not-allowed disabled:bg-background disabled:opacity-60"
                      value={current.budBreak ?? ""}
                      disabled={readOnly || saving}
                      onChange={(event) =>
                        void persistProfile(entry, {
                          budBreak: event.target.value as
                            | VarietyBudBreakTiming
                            | "",
                        })
                      }
                    >
                      <option value="">Unset</option>
                      {VARIETY_BUD_BREAK_TIMINGS.map((timing) => (
                        <option key={timing} value={timing}>
                          {VARIETY_BUD_BREAK_TIMING_LABELS[timing]} bud break
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block">
                    <span className="mb-1 block text-xs font-medium text-muted">
                      Harvest window
                    </span>
                    <select
                      aria-label={`Harvest timing for ${entry}`}
                      className="h-11 w-full rounded-md border border-border bg-card px-2.5 text-sm sm:h-9 disabled:cursor-not-allowed disabled:bg-background disabled:opacity-60"
                      value={current.harvest ?? ""}
                      disabled={readOnly || saving}
                      onChange={(event) =>
                        void persistProfile(entry, {
                          harvest: event.target.value as
                            | VarietyHarvestTiming
                            | "",
                        })
                      }
                    >
                      <option value="">Timing unset</option>
                      {VARIETY_HARVEST_TIMINGS.map((timing) => (
                        <option key={timing} value={timing}>
                          {VARIETY_HARVEST_TIMING_LABELS[timing]} harvest
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="mt-2.5">
                  <span className="mb-1.5 block text-xs font-medium text-muted">
                    Traits
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {VARIETY_TRAITS.map((trait) => {
                      const active = current.traits?.includes(trait) ?? false;
                      return (
                        <button
                          key={trait}
                          type="button"
                          aria-pressed={active}
                          disabled={readOnly || saving}
                          onClick={() => void toggleTrait(entry, trait)}
                          className={
                            active
                              ? "inline-flex min-h-9 items-center rounded-full border border-primary bg-primary/10 px-3 py-1 text-xs font-semibold text-primary transition-colors disabled:cursor-not-allowed disabled:opacity-60"
                              : "inline-flex min-h-9 items-center rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-muted transition-colors hover:border-foreground/30 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60"
                          }
                        >
                          {VARIETY_TRAIT_SHORT_LABELS[trait]}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {readOnly && catalog.length > 0 ? (
        <p className="mt-3 text-sm text-muted">
          Only a power user can change variety timing and traits.
        </p>
      ) : null}

      {readOnly ? null : (
        <form
          className="mt-4 flex flex-wrap items-end gap-2"
          onSubmit={(event) => void onAdd(event)}
        >
          <div className="min-w-40 flex-1">
            <Label htmlFor="variety-name">Add variety</Label>
            <Input
              id="variety-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Norton"
              disabled={saving}
            />
          </div>
          <Button type="submit" disabled={saving}>
            Add
          </Button>
        </form>
      )}
      {error ? (
        <p className="mt-2 text-sm font-medium text-health-red" role="alert">
          {error}
        </p>
      ) : null}
    </Card>
  );
}
