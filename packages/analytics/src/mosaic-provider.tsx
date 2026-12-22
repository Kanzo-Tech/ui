"use client";

import type { Graph, Pattern } from "@kanzo-tech/graphar";
import { crossfilterOver, preaggregateOwnRelation, relationOver, type GraphResolver, type Relation, type Selection, type TableExpr } from "@kanzo-tech/mosaic";
import { internalCoordinatorOf, type Engine } from "@kanzo-tech/mosaic/engine";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ark } from "@ark-ui/react/factory";
import { cn, useKeyed } from "@kanzo-tech/ui";
import { coordinator as setActiveCoordinator } from "@uwdata/vgplot";

/**
 * MosaicProvider — the page's engine, its graph, and the one selection every part in this package
 * filters by and publishes into.
 *
 * **Bring-your-own engine**, the way CodeEditor is bring-your-own-language. The provider never
 * boots one: the consumer passes `engine()`'s, the page's one DuckDB-WASM database, the same one it
 * hands the graph and Ask. That keeps the boot out of any React Server Component — it lives in the
 * consumer's `"use client"` island. **No host holds a coordinator** (`design/engine`, *One
 * door*): the Mosaic `Coordinator` is the engine's, its cache and consolidator, and a host on a
 * socket or REST connector of its own is not served.
 *
 * The provider registers the engine's coordinator as vgplot's active one, so `vg.plot(...)` marks
 * resolve their queries through it, and **owns the page's selection**: one Mosaic crossfilter, built
 * over `graph` (`@kanzo-tech/mosaic`'s `crossfilterOver`), so a clause published on one relation
 * reaches a part reading another — carried along the graph to a vertex the other relation holds, or
 * keeping none of it where there is no way across. Nobody passes a selection; every part publishes into this one, and a clause is
 * retracted where it is held — `selection.reset([clause])`, which calls its source back.
 */

export interface MosaicContextValue {
  /** The caller-supplied engine. Its coordinator is registered as vgplot's active one. */
  engine: Engine;
  /**
   * The page's one selection: what every part filters by and publishes into. A chip's × is
   * `selection.reset([clause])`, *Clear* is `selection.reset()`.
   */
  selection: Selection;
  /** The graph the page's patterns are read over, or `null` for a page of plain tables. */
  graph: Graph | null;
  /** Reports a failed query to the provider's `onFailure`. Every chart part in this package calls it. */
  onFailure: (error: unknown) => void;
  /** Whether a part offers a gesture that filters the page: the provider's `crossfilter`. */
  crossfilter: boolean;
}

const MosaicContext = createContext<MosaicContextValue | null>(null);

export interface MosaicProviderProps {
  /** The page's engine, `engine()`'s — the package never boots one; see the module note. */
  engine: Engine;
  /**
   * The graph the page's patterns are read over — `@kanzo-tech/graphar`'s `attach` on
   * `engine`. A part's `relation` may be a `Pattern` of it, and a clause on one relation reaches a part
   * on another through it. Without it every relation is a table of its own, and a clause crosses to no
   * other. A new graph is read by the page's selection from then on; the selection itself stays.
   */
  graph?: Graph | null;
  /**
   * Called with the thrown value whenever a chart, a stat or an input under this provider fails to
   * read — the one path a failed query takes to the host. The part also shows the failure in its
   * own frame, so a failed chart is never a blank one.
   */
  onFailure?: (error: unknown) => void;
  /**
   * Whether a part offers a gesture that filters the page — a chart's pick or brush, and the hint
   * under its title that names it; an answer's *Filter the page*. Default `true`. `false` for a page
   * where nothing follows a filter, such as answers shown on their own: a pick there would narrow
   * only the chart it was made on. The page's filters still reach every part. A part that can tell
   * by itself whether anything follows its filter would reverse it.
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
  const selection = useKeyed(() => crossfilterOver(graph), engine);
  // Before any child's own effect asks a query, and outside render: the two process-wide things this
  // provider sets are vgplot's active coordinator (`coordinator(instance)` is mosaic-core's global
  // setter, the same call a host's boot makes) and that a clause crossed in from another relation is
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
    () => ({ engine, selection, graph, onFailure: (error) => latest.current?.(error), crossfilter }),
    [engine, selection, graph, crossfilter],
  );

  // The page's slots are the outermost provider's: a provider nested for another relation draws in
  // them too.
  const outer = useContext(Slots);
  const [slot, setSlot] = useState<PageSlots>(EMPTY_SLOTS);
  const slots = useMemo(() => outer ?? { slot, set: setSlot }, [outer, slot]);

  return (
    <MosaicContext.Provider value={value}>
      <Slots.Provider value={slots}>{children}</Slots.Provider>
    </MosaicContext.Provider>
  );
}

/** Clauses a part draws in the bar itself — those on `relation` over one of `fields` — so `FilterBar` does not. */
export interface BarHeld {
  /** The relation's `key`. */
  readonly relation: string | null;
  readonly fields: readonly string[];
}

/**
 * Where the page's `FilterBar` and `TileEditorAside` draw what a dashboard puts in them, whether the
 * bar's clients query, and whether a tile is being edited.
 */
interface PageSlots {
  readonly bar: HTMLElement | null;
  readonly barActions: HTMLElement | null;
  readonly enabled: boolean;
  readonly held: readonly BarHeld[];
  readonly aside: HTMLElement | null;
  readonly editing: boolean;
}

const EMPTY_SLOTS: PageSlots = { bar: null, barActions: null, enabled: true, held: [], aside: null, editing: false };
const Slots = createContext<{ slot: PageSlots; set: (next: (slot: PageSlots) => PageSlots) => void } | null>(null);

/** Sets one of the page's slots, leaving the state alone when it already holds `value`. */
function useSlot<K extends "bar" | "barActions" | "enabled" | "aside" | "editing">(key: K) {
  const set = useContext(Slots)?.set;
  return useCallback((value: PageSlots[K]) => set?.((s) => (s[key] === value ? s : { ...s, [key]: value })), [set, key]);
}

/** The bar's side: its two slots — among its chips and among its actions — and the callback refs that place them. */
export function useBarSlot() {
  const enabled = useContext(Enabled);
  const setEnabled = useSlot("enabled");
  useEffect(() => setEnabled(enabled), [setEnabled, enabled]);
  return { held: useContext(Slots)?.slot.held ?? [], place: useSlot("bar"), placeActions: useSlot("barActions") };
}

/**
 * **Draws `children` in the page's `FilterBar`**, through a portal, so they keep this tree's context
 * — the dashboard's relation — while they sit in the page's bar. `held` names the clauses they draw
 * themselves. They query as the bar does, not as where they are declared, so under a
 * `MosaicClients` that is off — a hidden view — they are drawn and set as when it is shown: its
 * filters reach the page whichever view the reader is in. Nothing is drawn while the page has no bar.
 */
export function InFilterBar({ held, children }: { held: BarHeld; children: ReactNode }) {
  const slots = useContext(Slots);
  const set = slots?.set;
  // By value, so a host's inline relation or array is not a change.
  const key = JSON.stringify(held);
  useEffect(() => {
    if (!set) return;
    const entry = JSON.parse(key) as BarHeld;
    set((s) => ({ ...s, held: [...s.held, entry] }));
    return () => set((s) => ({ ...s, held: s.held.filter((h) => h !== entry) }));
  }, [set, key]);
  return <InBar at="bar">{children}</InBar>;
}

/**
 * **Draws `children` among the page's `FilterBar`'s actions** — after its hairline, before *Clear
 * every filter* — as `InFilterBar` draws among its chips: a dashboard's *Add a filter*. A verb is not
 * a filter, so it stays pinned where the reader found it while the chips scroll.
 */
export function InFilterBarActions({ children }: { children: ReactNode }) {
  return <InBar at="barActions">{children}</InBar>;
}

function InBar({ at, children }: { at: "bar" | "barActions"; children: ReactNode }) {
  const slots = useContext(Slots);
  const element = slots?.slot[at];
  return element
    ? createPortal(<Enabled.Provider value={slots.slot.enabled}>{children}</Enabled.Provider>, element)
    : null;
}

/**
 * **Where a dashboard on this page draws its tile editor** — the host's aside, the way draw.io's
 * Format panel is the window's right edge. Place it in your own `ShellAside`, keep it mounted, and
 * show the aside while `useTileEditorOpen()` says a tile is edited. A page without one offers no
 * editing: its dashboards are read-only.
 */
export function TileEditorAside(props: ComponentProps<typeof ark.div>) {
  const { className, slot, ...rest } = props;
  const place = useSlot("aside");
  return <ark.div className={cn("contents", className)} {...rest} data-slot={slot ?? "tile-editor-aside"} ref={place} />;
}

/** Whether a dashboard on this page is editing a tile — when the host shows its `TileEditorAside`. */
export function useTileEditorOpen(): boolean {
  return useContext(Slots)?.slot.editing ?? false;
}

/** The dashboard's side of the aside: the element to draw the editor in, and the call that says a tile is edited. */
export function useEditorAside() {
  return { element: useContext(Slots)?.slot.aside ?? null, edit: useSlot("editing") };
}

const Enabled = createContext(true);
/** The relation the clients under a `MosaicClients` read, as the page knows it. */
const Reading = createContext<Relation | null>(null);

export interface MosaicClientsProps {
  /** Whether the clients under it query. A nested `false` wins over an enclosing `true`. Default `true`. */
  enabled?: boolean;
  /**
   * The relation the clients under it read, as the page knows it — a pattern of the provider's graph,
   * read (`relationOver`) — when what they are handed to query is SQL over it: a relation projected
   * for the plots, an answer's rows narrowed from it. A clause they publish is on it, and a clause
   * published elsewhere reaches them crossed into it. A part given a pattern of its own reads that
   * one instead.
   */
  relation?: Relation;
  children: ReactNode;
}

/**
 * **What every client under it is** — Mosaic's `MosaicClient.enabled`, and the relation it reads —
 * for the charts' marks, the inputs and every `useChartQuery`. A disabled client keeps its state and
 * its clauses but asks nothing; enabled again, it runs the one query it was owed. Mosaic's own reason
 * for the flag is ours: a panel that is off screen — a view swapped out, a collapsed dock — keeps what
 * the reader brushed there without re-querying on every pick made elsewhere. Unmounting it instead
 * keeps its clauses — they are the page's (`ClausePlace`) — but asks every query again on its return.
 */
export function MosaicClients({ enabled = true, relation, children }: MosaicClientsProps) {
  const enclosing = useContext(Enabled);
  const reading = useContext(Reading);
  return (
    <Enabled.Provider value={enclosing && enabled}>
      <Reading.Provider value={relation ?? reading}>{children}</Reading.Provider>
    </Enabled.Provider>
  );
}

/** Whether the clients here should query — `MosaicClients`'s answer, `true` outside one. */
export function useClientsEnabled(): boolean {
  return useContext(Enabled);
}

/**
 * What a chart or a control is pointed at: a table by name or SQL, read as written; a `Pattern` of the
 * provider's graph, read as its relation (`relationOver`); or a `Relation` built elsewhere — the graph
 * view's union of every vertex — read as it is.
 */
export type RelationExpr = TableExpr | Pattern | Relation;

/** Whether `expr` is a pattern rather than SQL. */
export const isPattern = (expr: RelationExpr): expr is Pattern => Array.isArray(expr);

/** Whether `expr` is a relation already built. */
const isRelation = (expr: RelationExpr): expr is Relation => typeof expr === "object" && "roots" in expr && "vertices" in expr;

/**
 * What to read for `expr`, and the relation it is — `null` for SQL, which names none. A pattern needs
 * a graph to be read over.
 */
export function readOf(graph: Graph | null, expr: RelationExpr): { table: TableExpr; relation: Relation | null } {
  if (isRelation(expr)) return { table: expr.table, relation: expr };
  if (!isPattern(expr)) return { table: expr, relation: null };
  if (!graph) throw new Error("a pattern is read over a graph, and the page has none");
  const relation = relationOver(graph, expr);
  return { table: relation.table, relation };
}

/** One spelling of a relation expression, for a memo's key: a pattern's elements, a relation's key, SQL as printed. */
export const exprKey = (expr: RelationExpr | undefined): string | undefined =>
  expr === undefined ? undefined : typeof expr === "string" ? expr : isRelation(expr) ? `relation:${expr.key}` : JSON.stringify(isPattern(expr) ? expr : String(expr));

/**
 * What a part pointed at `expr` reads, and the relation the page knows it by: `expr` read over the
 * provider's graph when it is a pattern, or as written when it is SQL — which is then the relation an
 * enclosing `MosaicClients` names. With no `expr`, the enclosing one's.
 */
export function useRelation(expr: RelationExpr | undefined): { table: TableExpr | undefined; relation: Relation | null } {
  const { graph } = useMosaic();
  const reading = useContext(Reading);
  const held = useKeyed(() => expr, exprKey(expr));
  return useMemo(() => {
    if (held === undefined) return { table: reading?.table, relation: reading };
    const read = readOf(graph, held);
    return { table: read.table, relation: read.relation ?? reading };
  }, [graph, held, reading]);
}

/** The relation the clients here read, by the nearest `MosaicClients`; `null` outside one. */
export function useReading(): Relation | null {
  return useContext(Reading);
}

/** The page's Mosaic context — its engine, its one selection and its graph. */
export function useMosaic(): MosaicContextValue {
  const ctx = useContext(MosaicContext);
  if (!ctx) throw new Error("useMosaic must be used within a <MosaicProvider>.");
  return ctx;
}
