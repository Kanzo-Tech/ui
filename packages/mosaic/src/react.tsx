"use client";

import type { Graph } from "@kanzo-tech/graphar";
import { coordinator as setActiveCoordinator, type Selection } from "@uwdata/mosaic-core";
import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { crossfilterOver, preaggregateOwnRelation, type GraphResolver } from "./crossfilter.js";
import { internalCoordinatorOf, type Engine } from "./engine.js";

/**
 * **The page: its engine, its graph and its one selection, held once for every part.**
 *
 * `@kanzo-tech/analytics`, `@kanzo-tech/graph` and `@kanzo-tech/ai` all read this one context, so a
 * host mounts `MosaicProvider` once and hands nothing down: the canvas, the charts, the dashboard and
 * Ask filter by the same selection because they read the same provider, not because the host threaded
 * it through each root. It lived in `@kanzo-tech/analytics` until the graph needed it, and the graph
 * may not import analytics (it would pull in vgplot), so each host read `useMosaic()` there and passed
 * `engine` and `filterBy` to `GraphRoot` by hand. One store that every slice reads is SQLRooms' room
 * (sqlrooms.org/modular-architecture.html); this is the same idea with what Mosaic already gives.
 *
 * **Bring-your-own engine**, the way CodeEditor is bring-your-own-language. The provider never boots
 * one: the host passes `engine()`'s, the page's one DuckDB-WASM database. That keeps the boot out of
 * any React Server Component — it lives in the host's `"use client"` island. **No host holds a
 * coordinator** (`design/engine`, *One door*): the Mosaic `Coordinator` is the engine's.
 *
 * The provider registers the engine's coordinator as Mosaic's active one — mosaic-core's
 * `coordinator(instance)`, which is the function vgplot re-exports, so `vg.plot(...)` marks resolve
 * through it with no vgplot here — and **owns the page's selection**: one Mosaic crossfilter over
 * `graph` ({@link crossfilterOver}), so a clause published on one relation reaches a part reading
 * another, carried along the graph or keeping none of it where there is no way across. Every part
 * publishes into it, and a clause is retracted where it is held: `selection.reset([clause])`.
 *
 * What would reverse it: a part that must filter by a selection other than the page's. None does
 * today; a second provider, nested, is how a region keeps its own (`page` stays the outer one's).
 */
export interface MosaicContextValue {
  /** The caller-supplied engine. Its coordinator is registered as Mosaic's active one. */
  engine: Engine;
  /**
   * The page's one selection: what every part filters by and publishes into. A chip's × is
   * `selection.reset([clause])`, *Clear* is `selection.reset()`.
   */
  selection: Selection;
  /** The graph the page's patterns are read over, or `null` for a page of plain tables. */
  graph: Graph | null;
  /** Reports a failure to the provider's `onFailure`. Every part that reads calls it. */
  onFailure: (error: unknown) => void;
  /** Whether a part offers a gesture that filters the page: the provider's `crossfilter`. */
  crossfilter: boolean;
  /**
   * The outermost provider's identity, stable for its life: what a package keys page-wide state on —
   * where `@kanzo-tech/analytics`' filter bar and tile editor draw — so a provider nested for another
   * relation shares them with the page rather than starting its own.
   */
  page: object;
}

const MosaicContext = createContext<MosaicContextValue | null>(null);

export interface MosaicProviderProps {
  /** The page's engine, `engine()`'s — the package never boots one; see the module note. */
  engine: Engine;
  /**
   * The graph the page's patterns are read over — `@kanzo-tech/graphar`'s `attach` on `engine` —
   * which the canvas draws, a part's `relation` may be a `Pattern` of, and the selection crosses a
   * clause along. Without it every relation is a table of its own, and a clause crosses to no other.
   * A new graph is read by the page's selection from then on; the selection itself stays.
   */
  graph?: Graph | null;
  /**
   * Called with the thrown value whenever a part under this provider fails — a chart, a stat, an
   * input, the canvas. The part also shows the failure in its own frame, so a failed part is never a
   * blank one. Unhandled, a browser with no WebGL context shows the canvas as an empty box.
   */
  onFailure?: (error: unknown) => void;
  /**
   * Whether a part offers a gesture that filters the page — a chart's pick or brush and the hint
   * under its title; an answer's *Filter the page*. Default `true`. `false` for a page where nothing
   * follows a filter, such as answers shown on their own. The page's filters still reach every part.
   */
  crossfilter?: boolean;
  children: ReactNode;
}

export function MosaicProvider({ engine, graph = null, onFailure, crossfilter = true, children }: MosaicProviderProps) {
  // Read through a ref, so a host's inline `onFailure` is never a change of context.
  const latest = useRef(onFailure);
  latest.current = onFailure;
  // One selection per engine: a new graph is read by the selection's resolver, not a new selection,
  // which would orphan every clause and every client attached to the old one.
  const [held, setHeld] = useState(() => ({ engine, selection: crossfilterOver(graph) }));
  let selection = held.selection;
  if (held.engine !== engine) {
    selection = crossfilterOver(graph);
    setHeld({ engine, selection });
  }
  const outer = useContext(MosaicContext);
  const [own] = useState(() => ({}));
  const page = outer?.page ?? own;
  // Before any child's own effect asks a query, and outside render: the two process-wide things this
  // provider sets are the active coordinator and that a clause crossed in from another relation is
  // never pre-aggregated against the client's table.
  useLayoutEffect(() => {
    const coordinator = internalCoordinatorOf(engine);
    setActiveCoordinator(coordinator);
    preaggregateOwnRelation(coordinator);
  }, [engine]);
  useLayoutEffect(() => {
    (selection.resolver as GraphResolver).graph = graph;
  }, [selection, graph]);
  const value = useMemo<MosaicContextValue>(
    () => ({ engine, selection, graph, onFailure: (error) => latest.current?.(error), crossfilter, page }),
    [engine, selection, graph, crossfilter, page],
  );
  return <MosaicContext.Provider value={value}>{children}</MosaicContext.Provider>;
}

/** The page's Mosaic context — its engine, its one selection and its graph. */
export function useMosaic(): MosaicContextValue {
  const ctx = useContext(MosaicContext);
  if (!ctx) throw new Error("useMosaic must be used within a <MosaicProvider>.");
  return ctx;
}
