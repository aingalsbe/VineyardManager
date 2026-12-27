import type { MouseEvent, ReactNode, Ref } from "react";
import { cn } from "@/lib/utils";

/** Outer overlay: no page scroll. Clicks on the dimmed backdrop request close. */
export function FormDialogOverlay({
  onBackdropMouseDown,
  children,
  align = "center",
}: {
  onBackdropMouseDown: () => void;
  children: ReactNode;
  align?: "center" | "start";
}) {
  return (
    <div
      className={cn(
        "fixed inset-0 z-50 flex justify-center overflow-hidden bg-foreground/40 p-3 sm:p-6",
        align === "start"
          ? "items-end sm:items-start"
          : "items-end sm:items-center",
      )}
      role="presentation"
      onMouseDown={(event: MouseEvent<HTMLDivElement>) => {
        if (event.target === event.currentTarget) onBackdropMouseDown();
      }}
    >
      {children}
    </div>
  );
}

/** Dialog panel constrained to the viewport; inner body scrolls. */
export function FormDialogPanel({
  panelRef,
  labelledBy,
  className,
  children,
}: {
  panelRef?: Ref<HTMLDivElement>;
  labelledBy: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
      tabIndex={-1}
      className={cn(
        "flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-xl border border-border bg-card shadow-lg outline-none",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function FormDialogBody({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("min-h-0 flex-1 overflow-y-auto px-6 py-6", className)}>
      {children}
    </div>
  );
}
