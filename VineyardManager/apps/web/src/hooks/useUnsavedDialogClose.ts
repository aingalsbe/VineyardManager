import { useCallback, useState } from "react";

/**
 * Backdrop / Escape close for form dialogs. Unmodified forms close immediately;
 * dirty forms open a discard prompt instead of silently dropping edits.
 */
export function useUnsavedDialogClose({
  dirty,
  busy,
  onClose,
}: {
  dirty: boolean;
  busy: boolean;
  onClose: () => void;
}) {
  const [discardOpen, setDiscardOpen] = useState(false);

  const requestClose = useCallback(() => {
    if (busy) return;
    if (dirty) {
      setDiscardOpen(true);
      return;
    }
    onClose();
  }, [busy, dirty, onClose]);

  const confirmDiscard = useCallback(() => {
    setDiscardOpen(false);
    onClose();
  }, [onClose]);

  const cancelDiscard = useCallback(() => {
    setDiscardOpen(false);
  }, []);

  return { requestClose, discardOpen, confirmDiscard, cancelDiscard };
}

/** True when two JSON-serializable snapshots differ. */
export function formSnapshotsDiffer(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) !== JSON.stringify(b);
}
