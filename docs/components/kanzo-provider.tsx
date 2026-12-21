"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { useServerInsertedHTML } from "next/navigation";
import { KanzoThemeProvider, cookieStorageAdapter, themeScript } from "@kanzo-tech/ui";
import { GRAPH_SECTION } from "@kanzo-tech/graph/section";

/** The sections the site's pages contribute — the graph's — hoisted, so they never change identity. */
const SECTIONS = [GRAPH_SECTION];

/** The archive names its vertices `label`, so the graph's *Label by* starts there rather than at `name`. */
const POLICY = { graph: { "title-by": { default: "label" } } };

// Every `<Pref name>` and `usePref` on the site is checked against what this provider registers.
declare module "@kanzo-tech/ui" {
  interface Register {
    sections: typeof SECTIONS;
  }
}

/**
 * The design system owns the theme, appearance included.
 *
 * There is no `appearance` controller here any more. `.dark` selects between the two blocks of the
 * theme, and the provider is what writes it — while next-themes was mounted
 * (`RootProvider`, `attribute: "class"`) there were two writers of the class on `<html>`. It is
 * disabled in `app/layout.tsx`; that and this file are one change.
 *
 * **Storage is the cookie, and for a theme that is now an optimisation rather than a
 * requirement.** It was a requirement while the SERVER chose which document to inline: a choice
 * already made upstream cannot be corrected in the browser without a flash. Every document travels
 * now — the stylesheet carries the whole catalogue, each theme under its own `[data-theme]` — so colour is an
 * attribute like density, and the pre-paint script applies it before anything is drawn.
 * What the cookie still buys is a server render whose `<html>` already carries the same attributes,
 * which costs nothing here and keeps the markup identical across the boundary.
 *
 * **A component that fetched the chosen document lived here and is gone.** `PaletteStyle` swapped a
 * `<style>` from a per-document route so a switch could repaint without a
 * navigation. That route went with the cookie-chooses-the-document design; the component did not,
 * and every switch away from the default spent a request that answered 404 into a `.catch` that
 * ignored it. It looked like it worked because the attribute was doing the painting all along.
 *
 * `themeScript` is NOT optional for an SSR host. Everything the provider applies (`data-theme`,
 * `data-font-size` and `.dark`) lives in browser storage, so without
 * the script the server paints the defaults and the client re-skins on hydration — a flash, plus a
 * hydration mismatch in every control whose markup depends on the resolved appearance. It runs in
 * `<head>` before the first paint, and `theme-script.test.ts` holds it to the same `<html>` the
 * provider produces. Colour is not in it, and cannot be: a document is a whole stylesheet, so the
 * script has nothing to write — `app/layout.tsx` serves the chosen one, already compiled.
 */
export const KanzoProvider = ({ children }: { children: ReactNode }) => {
  // The shipped catalogue and its default pair are the provider's and the script's defaults, so
  // neither is passed: the two sides agree by construction.
  useServerInsertedHTML(() => (
    <script dangerouslySetInnerHTML={{ __html: themeScript() }} key="kanzo-theme-script" />
  ));

  // The site's one QueryClient, as a host has one: every read a dashboard or Ask makes is a query on
  // it (`design/reads`). One per browser tab, made once.
  const [queries] = useState(() => new QueryClient());

  return (
    <QueryClientProvider client={queries}>
      <KanzoThemeProvider policy={POLICY} sections={SECTIONS} storage={cookieStorageAdapter()}>
        {children}
      </KanzoThemeProvider>
    </QueryClientProvider>
  );
};
