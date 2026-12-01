import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/** A labeled, dashed region that reserves space for a later feature. */
export function ShellPlaceholder({
  label,
  note,
  className,
  children,
}: {
  label: string;
  note?: string;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex h-full flex-col items-center justify-center gap-1 rounded-md border border-dashed border-white/15 p-3 text-center",
        className,
      )}
    >
      <p className="font-mono text-xs tracking-widest text-muted-foreground uppercase">{label}</p>
      {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
      {children}
    </div>
  );
}
