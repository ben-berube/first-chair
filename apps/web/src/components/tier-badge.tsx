import type { Tier } from "@firstchair/resorts";

import { Badge } from "@/components/ui/badge";
import { tierLabel } from "@/lib/resorts";
import { cn } from "@/lib/utils";

function tierClassName(tier: Tier): string {
  switch (tier) {
    case "unlimited":
      return "border-primary/50 text-primary";
    case "seven-day":
      return "text-foreground";
    case "bonus":
      return "text-muted-foreground";
    default: {
      const unreachable: never = tier;
      return unreachable;
    }
  }
}

export function TierBadge({ tier, className }: { tier: Tier; className?: string }) {
  return (
    <Badge variant="outline" className={cn("font-mono uppercase", tierClassName(tier), className)}>
      {tierLabel(tier)}
    </Badge>
  );
}
