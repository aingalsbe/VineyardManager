import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

/** Confirm before throwing away unsaved form edits. */
export function DiscardChangesDialog({
  open,
  onKeepEditing,
  onDiscard,
}: {
  open: boolean;
  onKeepEditing: () => void;
  onDiscard: () => void;
}) {
  return (
    <ConfirmDialog
      open={open}
      onClose={onKeepEditing}
      title="Discard unsaved changes?"
      description="This form has edits that have not been saved. Discard them and close?"
      cancelLabel="Keep editing"
      actions={
        <Button type="button" variant="destructive" onClick={onDiscard}>
          Discard changes
        </Button>
      }
    />
  );
}
