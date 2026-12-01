import Link from "next/link";

import { CommandPaletteTrigger } from "@/components/command-palette";
import { Button } from "@/components/ui/button";

export function NotFoundState({ title, message }: { title: string; message: string }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 px-6 text-center">
      <p className="hud-numeric text-sm text-warning">404</p>
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      <p className="max-w-md text-muted-foreground">{message}</p>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <Button asChild>
          <Link href="/">Browse all resorts</Link>
        </Button>
        <CommandPaletteTrigger />
      </div>
    </main>
  );
}
