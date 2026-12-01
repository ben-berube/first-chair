import type { Metadata } from "next";
import type { ReactNode } from "react";

import { CommandPaletteProvider } from "@/components/command-palette";
import { TravelProvider } from "@/components/map/travel-provider";
import { SITE_NAME, SITE_TAGLINE } from "@/lib/site";

import "./globals.css";

export const metadata: Metadata = {
  title: { default: SITE_NAME, template: `%s · ${SITE_NAME}` },
  description: SITE_TAGLINE,
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-dvh bg-background font-sans text-foreground antialiased">
        <TravelProvider>
          <CommandPaletteProvider>{children}</CommandPaletteProvider>
        </TravelProvider>
      </body>
    </html>
  );
}
