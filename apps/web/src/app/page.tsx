import { Mountain } from "lucide-react";

import { Button } from "@/components/ui/button";
import { SITE_NAME, SITE_TAGLINE } from "@/lib/site";

export default function Home() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 px-6 text-center">
      <Mountain className="size-12 text-primary" aria-hidden />
      <h1 className="text-5xl font-semibold tracking-tight sm:text-6xl">{SITE_NAME}</h1>
      <p className="max-w-md text-muted-foreground">{SITE_TAGLINE}</p>
      <Button variant="outline" disabled>
        3D explorer coming soon
      </Button>
    </main>
  );
}
