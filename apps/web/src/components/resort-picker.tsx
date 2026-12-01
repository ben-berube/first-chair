"use client";

import { RESORTS } from "@firstchair/resorts";
import { SearchIcon } from "lucide-react";
import { useDeferredValue, useId, useMemo, useState } from "react";

import { ResortCard } from "@/components/resort-card";
import { Input } from "@/components/ui/input";
import { filterResorts, groupByTier, tierLabel } from "@/lib/resorts";

export function ResortPicker() {
  const inputId = useId();
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const results = useMemo(() => filterResorts(deferredQuery), [deferredQuery]);
  const groups = useMemo(() => groupByTier(results), [results]);

  return (
    <div className="flex flex-col gap-8">
      <search className="flex flex-col gap-2">
        <label htmlFor={inputId} className="text-sm font-medium">
          Search resorts
        </label>
        <div className="relative max-w-xl">
          <SearchIcon
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            id={inputId}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Name, region, or Ikon code"
            autoComplete="off"
            spellCheck={false}
            className="h-11 pl-9"
          />
        </div>
        <p className="hud-numeric text-xs text-muted-foreground" aria-live="polite">
          {results.length === RESORTS.length
            ? `${RESORTS.length} resorts`
            : `${results.length} of ${RESORTS.length} resorts`}
        </p>
      </search>

      {groups.length === 0 ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
          No resorts match &ldquo;{deferredQuery.trim()}&rdquo;.
        </p>
      ) : (
        groups.map(({ tier, resorts }) => (
          <section key={tier} aria-labelledby={`tier-${tier}`} className="flex flex-col gap-3">
            <h2
              id={`tier-${tier}`}
              className="flex items-baseline gap-2 text-sm font-semibold tracking-wider uppercase"
            >
              {tierLabel(tier)}
              <span className="hud-numeric font-normal text-muted-foreground">
                {resorts.length}
              </span>
            </h2>
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {resorts.map((resort) => (
                <li key={resort.slug}>
                  <ResortCard resort={resort} />
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
