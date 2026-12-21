"use client";

import { useMemo } from "react";
import { useKanzoTheme } from "@kanzo-tech/ui";
import { placementFrom, timelineFrom, titleFrom, type Placement } from "../core/channels";
import type { Look, Sim } from "../core/types";
import { lookFrom } from "../render/graph-looks";
import { simFrom } from "../render/graph-sim";
import { GRAPH_SECTION } from "../section";

/**
 * The graph section's resolved preferences, as what `useGraph` takes: the look, the
 * forces, where the points come from — `{}`, `{ x, y }` or `{ cluster }`, spread on the root —
 * the column a vertex is named by — the root's `title` — and the column a timeline over the graph
 * reads — `<ChartTimeline relation="vertices" field={timeline} />` — `""` for none.
 *
 * The join between the provider's `sectionPrefs` and the readers of this package's manifest.
 * Every host that drew a graph under a preferences panel wrote it — the docs' workspace and a host's
 * discover page, the same eight lines each — and it knows nothing a host decides: the namespace,
 * the keys, the defaults and the bounds are all `GRAPH_SECTION`'s, and the resolution chain is the
 * provider's. What reaches `lookFrom`/`simFrom` is the resolved value, never the stored one.
 *
 * Needs `KanzoThemeProvider` with `GRAPH_SECTION` among its `sections`. Without it the namespace
 * resolves to nothing, and every one is the manifest's defaults.
 */
export function useGraphPrefs(): { look: Look; sim: Sim; placement: Placement; title: string | undefined; timeline: string } {
  const resolved = useKanzoTheme().sectionPrefs[GRAPH_SECTION.namespace];

  return useMemo(() => {
    const values = Object.fromEntries(
      Object.entries(resolved ?? {}).map(([key, pref]) => [key, pref.value]),
    );
    return {
      look: lookFrom(values),
      sim: simFrom(values),
      placement: placementFrom(values),
      title: titleFrom(values),
      timeline: timelineFrom(values),
    };
  }, [resolved]);
}
