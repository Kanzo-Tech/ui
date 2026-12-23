"use client";

import { SectionProvider, type PrefSpecimen } from "@kanzo-tech/ui";
import { type ReactNode, useMemo } from "react";
import { type Graph, isNumeric, isTemporal } from "@kanzo-tech/graphar";
import { isYear } from "../core/years";
import { useGraphState } from "../react/use-graph-state";

type PrefOption = Parameters<PrefSpecimen>[0];

/**
 * **What only the graph knows about its section** — the columns of the graph it attached. It draws
 * no picture for an option: each one says what it does in words (`GRAPH_SECTION`'s hints), as
 * Cosmograph's settings do.
 *
 * `GRAPH_SECTION` says what may be set; a manifest is data, so it cannot know a graph or draw a
 * mark. The root can, and it says so the way every section's owner does: a `SectionProvider` over
 * its subtree, which is how a `<Pref>` anywhere beneath — or `PreferencesSections namespace="graph"`
 * — draws the whole control with no host passing a list it does not own. The theme provider does the
 * same for the core's themes.
 */
export function GraphSection({ children }: { children?: ReactNode }) {
  const structure = useGraphState((s) => s.structure);
  const sources = useMemo(() => fieldsOf(structure), [structure]);
  return (
    <SectionProvider namespace="graph" sources={sources}>
      {children}
    </SectionProvider>
  );
}

/** Every vertex type's properties, once each by name, sorted: all of them, the numeric and the temporal ones. */
function fieldsOf(structure: Graph | null): Record<"columns" | "numeric-columns" | "temporal-columns", PrefOption[]> {
  const any = new Set<string>();
  const numeric = new Set<string>();
  const times = new Set<string>();
  for (const type of structure?.vertexTypes ?? []) {
    for (const property of type.properties) {
      const { name } = property;
      // The key is the type's, and a list is a value, not an axis or a group.
      if (property.primary || property.list) continue;
      any.add(name);
      if (isNumeric(property)) numeric.add(name);
      // A year is a time, when the graph was read as RDF (`isYear`).
      if (isTemporal(property) || isYear(property)) times.add(name);
    }
  }
  const options = (names: Set<string>) => [...names].sort().map((name) => ({ value: name, label: name }));
  return { columns: options(any), "numeric-columns": options(numeric), "temporal-columns": options(times) };
}
