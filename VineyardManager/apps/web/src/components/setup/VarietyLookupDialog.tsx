import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import {
  VARIETY_BUD_BREAK_TIMINGS,
  VARIETY_BUD_BREAK_TIMING_LABELS,
  VARIETY_HARVEST_TIMINGS,
  VARIETY_HARVEST_TIMING_LABELS,
  VARIETY_TRAITS,
  VARIETY_TRAIT_SHORT_LABELS,
  describeProfileScheduleTasks,
  type VarietyBudBreakTiming,
  type VarietyHarvestTiming,
  type VarietyLookupResult,
  type VarietyProfile,
  type VarietyTrait,
} from "@vineyard/shared";
import {
  CalendarClock,
  ExternalLink,
  Info,
  Loader2,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DiscardChangesDialog } from "@/components/ui/discard-changes-dialog";
import { useModalFocus } from "@/hooks/useModalFocus";
import {
  formSnapshotsDiffer,
  useUnsavedDialogClose,
} from "@/hooks/useUnsavedDialogClose";
import { ApiError, lookupVarietyProfile } from "@/lib/api";

const MODE_LABELS: Record<VarietyLookupResult["mode"], string> = {
  xai_web: "Live web research",
  builtin_catalog: "Built-in university catalog",
  manual_empty: "Manual entry",
};

export function VarietyLookupDialog({
  vineyardId,
  variety,
  existingProfile,
  isNewVariety = false,
  open,
  onClose,
  onConfirm,
}: {
  vineyardId: string;
  variety: string;
  existingProfile: VarietyProfile | null;
  isNewVariety?: boolean;
  open: boolean;
  onClose: () => void;
  onConfirm: (profile: VarietyProfile) => Promise<void>;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  const [loading, setLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [result, setResult] = useState<VarietyLookupResult | null>(null);

  const [budBreak, setBudBreak] = useState<VarietyBudBreakTiming | "">("");
  const [harvest, setHarvest] = useState<VarietyHarvestTiming | "">("");
  const [traits, setTraits] = useState<VarietyTrait[]>([]);
  const [notes, setNotes] = useState("");
  const [source, setSource] = useState("");

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [baseline, setBaseline] = useState({
    budBreak: "" as VarietyBudBreakTiming | "",
    harvest: "" as VarietyHarvestTiming | "",
    traits: [] as VarietyTrait[],
    notes: "",
    source: "",
  });
  const dirty = formSnapshotsDiffer(
    { budBreak, harvest, traits: [...traits].sort(), notes, source },
    {
      ...baseline,
      traits: [...baseline.traits].sort(),
    },
  );
  const { requestClose, discardOpen, confirmDiscard, cancelDiscard } =
    useUnsavedDialogClose({ dirty, busy: saving, onClose });

  useModalFocus(panelRef, open, {
    onEscape: discardOpen ? undefined : requestClose,
    busy: saving,
  });

  useEffect(() => {
    if (!open || !variety.trim()) return;
    const controller = new AbortController();
    setLoading(true);
    setLookupError(null);
    setSaveError(null);
    setResult(null);

    // Seed draft from existing profile while lookup is in flight
    setBudBreak(existingProfile?.budBreak ?? "");
    setHarvest(existingProfile?.harvest ?? "");
    setTraits(existingProfile?.traits ? [...existingProfile.traits] : []);
    setNotes(existingProfile?.notes ?? "");
    setSource(existingProfile?.source ?? "");
    setBaseline({
      budBreak: existingProfile?.budBreak ?? "",
      harvest: existingProfile?.harvest ?? "",
      traits: existingProfile?.traits ? [...existingProfile.traits] : [],
      notes: existingProfile?.notes ?? "",
      source: existingProfile?.source ?? "",
    });

    lookupVarietyProfile(vineyardId, variety, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setResult(data);
        const nextBudBreak =
          data.suggested.budBreak ?? existingProfile?.budBreak ?? "";
        const nextHarvest =
          data.suggested.harvest ?? existingProfile?.harvest ?? "";
        const nextTraits =
          data.mode === "manual_empty" && existingProfile?.traits
            ? [...existingProfile.traits]
            : [...data.suggested.traits];
        const nextNotes = data.suggested.notes || existingProfile?.notes || "";
        const nextSource = data.suggested.source || "";
        setBudBreak(nextBudBreak);
        setHarvest(nextHarvest);
        setTraits(nextTraits);
        setNotes(nextNotes);
        setSource(nextSource);
        setBaseline({
          budBreak: nextBudBreak,
          harvest: nextHarvest,
          traits: nextTraits,
          notes: nextNotes,
          source: nextSource,
        });
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setLookupError(
          err instanceof ApiError
            ? err.message
            : "Could not look up variety details right now. You can still enter values manually below.",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [open, vineyardId, variety, existingProfile]);

  const draftProfile = useMemo<VarietyProfile>(() => {
    const next: VarietyProfile = {};
    if (budBreak) next.budBreak = budBreak;
    if (harvest) next.harvest = harvest;
    if (traits.length > 0) next.traits = traits;
    if (notes.trim()) next.notes = notes.trim();
    if (source.trim()) next.source = source.trim();
    return next;
  }, [budBreak, harvest, traits, notes, source]);

  const schedulePreview = useMemo(
    () => describeProfileScheduleTasks(variety, draftProfile),
    [variety, draftProfile],
  );

  if (!open) return null;

  const toggleTrait = (trait: VarietyTrait) => {
    setTraits((prev) =>
      prev.includes(trait)
        ? prev.filter((item) => item !== trait)
        : [...prev, trait],
    );
  };

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSaveError(null);
    setSaving(true);
    try {
      await onConfirm(draftProfile);
      onClose();
    } catch (err) {
      setSaveError(
        err instanceof ApiError
          ? err.message
          : "Could not save this variety profile.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-foreground/45 p-3 sm:p-6"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) requestClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xl outline-none"
      >
        <div className="border-b border-border px-5 py-4">
          <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-primary">
            <Sparkles className="size-4" />
            <span>Variety research</span>
            {result ? (
              <Badge variant="muted">{MODE_LABELS[result.mode]}</Badge>
            ) : null}
            {result?.cached ? <Badge variant="muted">Cached</Badge> : null}
          </div>
          <h2 id={titleId} className="mt-1 text-xl font-semibold tracking-tight">
            {isNewVariety ? `Look up & add “${variety}”` : `Review “${variety}” profile`}
          </h2>
          <p className="mt-0.5 text-sm text-muted">
            Review and adjust the suggested bud break, harvest window, traits,
            and growing note before saving.
          </p>
        </div>

        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(event) => void handleSubmit(event)}
        >
          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {loading ? (
              <div
                className="flex items-center gap-3 rounded-lg border border-border bg-background/60 p-4 text-sm text-foreground"
                aria-busy="true"
              >
                <Loader2 className="size-5 shrink-0 animate-spin text-primary" />
                <div>
                  <p className="font-semibold">Researching {variety}…</p>
                  <p className="text-xs text-muted">
                    Checking viticulture references for your vineyard’s climate.
                  </p>
                </div>
              </div>
            ) : null}

            {lookupError ? (
              <div
                className="rounded-lg border border-health-orange/40 bg-health-orange/10 px-3.5 py-2.5 text-sm text-foreground"
                role="alert"
              >
                {lookupError}
              </div>
            ) : null}

            {result?.fallbackNotice ? (
              <div className="flex items-start gap-2 rounded-lg border border-border bg-background/70 px-3.5 py-2.5 text-xs text-muted">
                <Info className="mt-0.5 size-4 shrink-0 text-primary" />
                <span>{result.fallbackNotice}</span>
              </div>
            ) : null}

            {!loading ? (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="lookup-bud-break">Bud break</Label>
                    <select
                      id="lookup-bud-break"
                      className="mt-1 h-11 w-full rounded-md border border-border bg-card px-3 text-base"
                      value={budBreak}
                      disabled={saving}
                      onChange={(event) =>
                        setBudBreak(
                          event.target.value as VarietyBudBreakTiming | "",
                        )
                      }
                    >
                      <option value="">Unset</option>
                      {VARIETY_BUD_BREAK_TIMINGS.map((timing) => (
                        <option key={timing} value={timing}>
                          {VARIETY_BUD_BREAK_TIMING_LABELS[timing]} bud break
                        </option>
                      ))}
                    </select>
                    {existingProfile?.budBreak &&
                    existingProfile.budBreak !== budBreak ? (
                      <p className="mt-1 text-xs text-muted">
                        Currently saved:{" "}
                        {VARIETY_BUD_BREAK_TIMING_LABELS[existingProfile.budBreak]}
                      </p>
                    ) : null}
                  </div>

                  <div>
                    <Label htmlFor="lookup-harvest">Harvest window</Label>
                    <select
                      id="lookup-harvest"
                      className="mt-1 h-11 w-full rounded-md border border-border bg-card px-3 text-base"
                      value={harvest}
                      disabled={saving}
                      onChange={(event) =>
                        setHarvest(
                          event.target.value as VarietyHarvestTiming | "",
                        )
                      }
                    >
                      <option value="">Timing unset</option>
                      {VARIETY_HARVEST_TIMINGS.map((timing) => (
                        <option key={timing} value={timing}>
                          {VARIETY_HARVEST_TIMING_LABELS[timing]} harvest
                        </option>
                      ))}
                    </select>
                    {existingProfile?.harvest &&
                    existingProfile.harvest !== harvest ? (
                      <p className="mt-1 text-xs text-muted">
                        Currently saved:{" "}
                        {VARIETY_HARVEST_TIMING_LABELS[existingProfile.harvest]}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div>
                  <span className="block text-sm font-medium text-foreground">
                    Growth traits
                  </span>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {VARIETY_TRAITS.map((trait) => {
                      const active = traits.includes(trait);
                      return (
                        <button
                          key={trait}
                          type="button"
                          aria-pressed={active}
                          disabled={saving}
                          onClick={() => toggleTrait(trait)}
                          className={
                            active
                              ? "inline-flex min-h-11 items-center rounded-full border border-primary bg-primary/10 px-4 text-sm font-semibold text-primary transition-colors"
                              : "inline-flex min-h-11 items-center rounded-full border border-border bg-card px-4 text-sm font-medium text-muted hover:border-foreground/30 hover:text-foreground transition-colors"
                          }
                        >
                          {VARIETY_TRAIT_SHORT_LABELS[trait]}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <Label htmlFor="lookup-notes">
                    Growing note (saved on variety profile)
                  </Label>
                  <Textarea
                    id="lookup-notes"
                    value={notes}
                    disabled={saving}
                    maxLength={500}
                    onChange={(event) => setNotes(event.target.value)}
                    placeholder="Optional short viticulture note (frost risk, vigor, cluster tightness, hardiness…)"
                  />
                </div>

                {result && result.citations.length > 0 ? (
                  <div className="space-y-1.5">
                    <span className="block text-xs font-semibold uppercase tracking-wide text-muted">
                      Sources
                    </span>
                    <ul className="flex flex-wrap gap-1.5">
                      {result.citations.map((cite, idx) => (
                        <li key={`${cite.title}-${idx}`}>
                          {cite.url ? (
                            <a
                              href={cite.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-1 text-xs font-medium text-primary hover:underline"
                            >
                              <span>{cite.title}</span>
                              <ExternalLink className="size-3" />
                            </a>
                          ) : (
                            <span className="inline-flex items-center rounded-full border border-border bg-background px-2.5 py-1 text-xs font-medium text-muted">
                              {cite.title}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <section className="rounded-lg border border-primary/25 bg-primary/5 p-3.5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <CalendarClock className="size-4 text-primary" />
                    <span>Season schedule tasks unlocked by these settings</span>
                  </div>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-foreground/90">
                    {schedulePreview.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </section>
              </>
            ) : null}

            {saveError ? (
              <p className="text-sm font-medium text-health-red" role="alert">
                {saveError}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col-reverse gap-2 border-t border-border bg-background/60 px-5 py-4 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto"
              disabled={saving}
              onClick={requestClose}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className="w-full sm:w-auto"
              disabled={loading || saving}
            >
              {saving
                ? "Saving…"
                : isNewVariety
                  ? "Confirm & add variety"
                  : "Confirm & save"}
            </Button>
          </div>
        </form>
      </div>
    </div>,
        document.body,
      )}
      <DiscardChangesDialog
        open={discardOpen}
        onKeepEditing={cancelDiscard}
        onDiscard={confirmDiscard}
      />
    </>
  );
}
