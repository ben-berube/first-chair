"use client";

import { MountainIcon, SearchIcon } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { Button } from "@/components/ui/button";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/components/ui/command";
import { useTravel } from "@/components/map/travel-provider";
import { filterResorts, groupByTier, regionLabel, tierLabel } from "@/lib/resorts";
import { cn } from "@/lib/utils";

type CommandPaletteContextValue = { open: () => void };

const CommandPaletteContext = createContext<CommandPaletteContextValue | null>(null);

function useCommandPalette(): CommandPaletteContextValue {
  const ctx = useContext(CommandPaletteContext);
  if (!ctx) throw new Error("useCommandPalette must be used inside CommandPaletteProvider");
  return ctx;
}

export function CommandPaletteProvider({ children }: { children: ReactNode }) {
  const travel = useTravel();
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const groups = useMemo(() => groupByTier(filterResorts(query)), [query]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setIsOpen((v) => !v);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const onOpenChange = useCallback((next: boolean) => {
    setIsOpen(next);
    if (!next) setQuery("");
  }, []);

  const go = useCallback(
    (slug: string) => {
      onOpenChange(false);
      travel.goToResort(slug);
    },
    [onOpenChange, travel],
  );

  const value = useMemo(() => ({ open: () => setIsOpen(true) }), []);

  return (
    <CommandPaletteContext value={value}>
      {children}
      <CommandDialog
        open={isOpen}
        onOpenChange={onOpenChange}
        title="Search resorts"
        description="Type a resort name, region, or Ikon code, then press Enter to fly there."
        commandProps={{ shouldFilter: false, label: "Search resorts" }}
      >
        <CommandInput
          value={query}
          onValueChange={setQuery}
          placeholder="Search resorts…"
          aria-label="Search resorts"
        />
        <CommandList>
          <CommandEmpty>No resorts found.</CommandEmpty>
          {groups.map(({ tier, resorts }) => (
            <CommandGroup key={tier} heading={tierLabel(tier)}>
              {resorts.map((resort) => (
                <CommandItem key={resort.slug} value={resort.slug} onSelect={go}>
                  <MountainIcon aria-hidden />
                  <span>{resort.name}</span>
                  <span className="ml-auto truncate text-xs text-muted-foreground">
                    {regionLabel(resort)}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          ))}
        </CommandList>
      </CommandDialog>
    </CommandPaletteContext>
  );
}

export function CommandPaletteTrigger({ className }: { className?: string }) {
  const { open } = useCommandPalette();
  return (
    <Button
      type="button"
      variant="outline"
      onClick={open}
      aria-keyshortcuts="Meta+K Control+K"
      className={cn("text-muted-foreground", className)}
    >
      <SearchIcon aria-hidden />
      <span>Jump to resort</span>
      <CommandShortcut className="hud-numeric rounded border px-1.5 py-0.5">⌘K</CommandShortcut>
    </Button>
  );
}
