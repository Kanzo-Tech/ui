"use client";

import { isTemporal } from "@kanzo-tech/graphar";
import { ark } from "@ark-ui/react/factory";
import {
  Badge,
  Button,
  Clipboard,
  ClipboardTrigger,
  cn,
  DataList,
  DataListItem,
  DataListItemLabel,
  DataListItemValue,
  Link,
  Show,
  Skeleton,
  StatLabel,
  StatRoot,
  StatValue,
  useChartCapacity,
  useLocale,
} from "@kanzo-tech/ui";
import { LocateFixedIcon } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { tv } from "tailwind-variants";
import { labelOf, nameOf } from "../core/categories";
import { bindingOf } from "../core/channels";
import { readRelated, readRelations, type Related } from "../core/relations";
import { readRanks, type Rank } from "../core/ranks";
import { identityOf, localName, propertyOf, readVertex, tableOf, type VertexDetail } from "../core/source";
import type { VertexId } from "../core/types";
import { internalsOf } from "../react/use-graph";
import { useGraphContext } from "../react/use-graph-context";
import { useGraphState } from "../react/use-graph-state";
import { scaleOf } from "../render/graph-model";
import { ShapeGlyph } from "./shape-glyph";

/** The words the inspector writes itself; a field is called by its name in words (`labelOf`). */
export interface GraphInspectorTranslations {
  /** With nothing focused. */
  empty: string;
  /** A focused vertex the graph does not hold. */
  missing: string;
  /** A focused vertex whose read did not answer. */
  unread: string;
  locate: string;
  /** The IRI's copy button. */
  copy: string;
  /** The fields' list, and the relations to one vertex. */
  values: string;
  relations: string;
  /** A long value's toggle. */
  more: string;
  less: string;
  /** Under a figure: where it stands among its type's, the biggest first — `12th of 52`. */
  rank: (rank: number, of: string) => string;
  /** Under a relation's count: what pressing it does. */
  select: string;
}

/** English ordinals, by CLDR's ordinal plural categories. */
const SUFFIX: Record<string, string> = { one: "st", two: "nd", few: "rd", other: "th" };
const ordinal = new Intl.PluralRules("en", { type: "ordinal" });

const ENGLISH: GraphInspectorTranslations = {
  empty: "Click a vertex on the canvas to inspect it.",
  missing: "This vertex is not in the graph.",
  unread: "This vertex could not be read.",
  locate: "Locate",
  copy: "Copy the IRI",
  values: "Values",
  relations: "Relations",
  more: "more",
  less: "less",
  rank: (rank, of) => `${rank}${SUFFIX[ordinal.select(rank)] ?? "th"} of ${of}`,
  select: "Select on graph",
};

export interface GraphInspectorProps extends Omit<React.ComponentProps<typeof ark.div>, "children"> {
  /**
   * More fields for the focused vertex, drawn after the graph's values — a `DataListItem` each. A
   * render prop rather than a table of formatters: what a product adds is markup, and the part never
   * learns what any of it means.
   */
  children?: (detail: VertexDetail) => ReactNode;
  translations?: Partial<GraphInspectorTranslations>;
}

const graphInspector = tv({
  slots: {
    root: "space-y-3 text-sm",
    hint: "text-muted-foreground text-xs",
    header: "space-y-2",
    top: "flex items-start justify-between gap-2",
    name: "min-w-0 space-y-1.5",
    badges: "flex flex-wrap gap-1.5",
    badge: "min-w-0 max-w-full font-normal",
    title: "truncate font-semibold text-lg leading-tight",
    iri: "flex min-w-0 items-center gap-1",
    group: "mb-1.5 font-medium text-muted-foreground text-xs",
    tiles: "grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2",
    tile: "gap-y-0.5 rounded-md px-3 py-2 shadow-none",
    tileValue: "pt-0.5 font-semibold text-lg",
    tileNote: "col-span-full truncate text-muted-foreground text-xs",
  },
});

/**
 * A cell, as text — a `DATE` arrives as a `Date`, a `TIMESTAMP` as epoch milliseconds, a 64-bit column
 * as a `bigint`. A date is written as the page's locale writes one, in UTC, as the column stores it.
 */
const text = (value: unknown, date: boolean, locale?: string): string => {
  if (value instanceof Date) return value.toLocaleDateString(locale, { dateStyle: "medium", timeZone: "UTC" });
  if (date && typeof value === "number") return new Date(value).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
  if (value === null || value === undefined || value === "") return "—";
  // A `list` property arrives as an Arrow vector: its values, as the row reads them.
  if (typeof value === "object" && Symbol.iterator in value) return Array.from(value as Iterable<unknown>).map(String).join(", ");
  return String(value);
};

const IRI = /^[a-z][a-z0-9+.-]*:\/\/\S+$/i;
/** An IRI's scheme and host, which a graph's vertices share: the badge shows the rest. */
const SCHEME = /^[a-z][a-z0-9+.-]*:\/\/[^/]+\//i;
/** Up to this many characters a text value is short: a badge beside the name, not a row (`male`, `NL`). */
const SHORT = 16;
/** Past this many characters a value is clamped to three lines, and "more" lets the rest out. */
const LONG = 160;

/**
 * How every row lays out, a host's among them: set on the list, so a `DataListItem` the render prop
 * draws lines up with the graph's without restating a class.
 */
const rows = cn(
  "gap-0 text-xs",
  "[&_[data-slot=data-list-item]]:items-baseline [&_[data-slot=data-list-item]]:gap-3 [&_[data-slot=data-list-item]]:py-0.5",
  "[&_[data-slot=data-list-item-label]]:w-28 [&_[data-slot=data-list-item-label]]:min-w-0 [&_[data-slot=data-list-item-label]]:truncate [&_[data-slot=data-list-item-label]]:font-normal",
  "[&_[data-slot=data-list-item-value]]:min-w-0",
);

/** One value — a number is a tile, never a row: an IRI as a link out, long text clamped, the rest as it reads. */
function Value({ value, date, t }: { value: unknown; date: boolean; t: GraphInspectorTranslations }) {
  const [open, setOpen] = useState(false);
  const { locale } = useLocale();
  const shown = text(value, date, locale);
  if (typeof value === "string" && IRI.test(value)) {
    return (
      <Link className="break-all" href={value} rel="noreferrer" target="_blank">
        {value}
      </Link>
    );
  }
  if (shown.length <= LONG) return <span className="break-words">{shown}</span>;
  return (
    <>
      <span className={cn("break-words", !open && "line-clamp-3")}>{shown}</span>
      <Button className="h-auto p-0 text-xs" onClick={() => setOpen(!open)} size="sm" variant="link">
        {open ? t.less : t.more}
      </Button>
    </>
  );
}

const useFigure = () => {
  const { locale } = useLocale();
  // `min2`: a four-digit figure, most often a year, is not grouped — CLDR's rule for Spanish, everywhere.
  return useMemo(() => new Intl.NumberFormat(locale, { useGrouping: "min2" }), [locale]);
};

const numeric = (value: unknown): value is number | bigint => typeof value === "number" || typeof value === "bigint";

/** `null` is no such vertex in the graph; `false` is a read that did not answer. */
type Answer<T> = { vertex: VertexId; value: T | null | false } | null;

/**
 * Read `read(vertex)` for the focused vertex, keeping only the newest answer; a failure goes to
 * `onFailure`. The read the reader moved on from is stopped, not only ignored.
 */
function useRead<T>(
  vertex: VertexId | null,
  read: ((vertex: VertexId, signal: AbortSignal) => Promise<T | null>) | null,
): T | null | false | undefined {
  const api = useGraphContext();
  const [answer, setAnswer] = useState<Answer<T>>(null);
  useEffect(() => {
    if (vertex === null || read === null) return;
    const stop = new AbortController();
    read(vertex, stop.signal).then(
      (value) => stop.signal.aborted || setAnswer({ vertex, value }),
      (error: unknown) => {
        if (stop.signal.aborted) return;
        setAnswer({ vertex, value: false });
        api.getState().options.onFailure(error);
      },
    );
    return () => stop.abort();
  }, [api, vertex, read]);
  return answer !== null && answer.vertex === vertex ? answer.value : undefined;
}

/**
 * **The focused vertex, fetched and laid out by the graph's own tables** — the Linkurious inspector's
 * shape. The loaded graph carries what the channels project and nothing else, so the rest of the row
 * is read when a reader focuses it — one statement on its table, by its key, on the page's engine;
 * focusing another vertex stops it.
 *
 * The header is the shape of every summary in the product: the vertex's name — its `title`, else its
 * IRI's local name — with its short facts as badges beside it (its type, with the canvas's glyph when
 * colour is the type, and each text value short enough to be one), and **Locate**, which frames it
 * with its neighbours on the canvas and keeps the camera there. Under the name, the IRI once, by what
 * tells it apart, with the copy button that carries the whole of it elsewhere.
 *
 * Then what matters about it, as tiles — Bloom's and Linkurious's inspector, with Graphext's figure
 * in context read as one line: each number with its place among its type's (`12th of 52`,
 * {@link readRanks}), and each relation to many vertices with how many, which selects those on the
 * canvas. Then the rest of the fields, in the manifest's order, each called by its name in words, a
 * date as the page's locale writes one; a row the render prop adds lines up with them. Last, each
 * relation to one vertex, a badge by its name that goes there. **What would reverse the tiles:** a
 * type with so many numeric columns that they bury its relations, which would rank the figures by
 * the canvas's size channel and fold the rest into the rows.
 */
export function GraphInspector({ children, className, slot, translations, ...rest }: GraphInspectorProps) {
  const t = { ...ENGLISH, ...translations };
  const styles = graphInspector();
  const api = useGraphContext();
  const focus = useGraphState((s) => s.focus);
  const structure = useGraphState((s) => s.structure);
  const options = useGraphState((s) => s.options);
  const domain = useGraphState((s) => s.drawn?.domain ?? s.domain);
  const capacity = useChartCapacity();
  const scale = useMemo(() => scaleOf(options, capacity), [options, capacity]);
  const { categories, engine } = options;
  const row = useMemo(
    () => (structure && engine ? (vertex: VertexId, signal: AbortSignal) => readVertex(engine, structure, vertex, signal) : null),
    [engine, structure],
  );
  const answered = useRead(focus, row);
  const { title } = options;
  const linked = useMemo(
    () => (structure && engine ? (vertex: VertexId, signal: AbortSignal) => readRelations(engine, structure, vertex, title, signal) : null),
    [engine, structure, title],
  );
  const relations = useRead(focus, linked) || [];
  const ranked = useMemo(
    () => (structure && engine && answered ? (_: VertexId, signal: AbortSignal) => readRanks(engine, structure, answered, signal) : null),
    [engine, structure, answered],
  );
  const ranks: Map<string, Rank> = useRead(focus, ranked) || new Map();
  const figure = useFigure();

  const current = answered || null;
  const table = structure && current ? tableOf(structure, current.vertex)?.type : undefined;
  const field = (name: string | undefined) => current?.fields.find((f) => f.name === name)?.value;
  // The badge is the vertex's type, and wears the canvas's glyph only when the type is what the canvas colours by.
  const byType = bindingOf(options).byTable;
  const rank = Math.max(0, domain.findIndex((value) => String(value) === current?.table));
  const identity = table ? identityOf(table) : undefined;
  const iri = field(identity);
  const titled = field(title);
  const named = titled ?? (typeof iri === "string" && iri !== "" ? localName(iri) : iri);
  const heading = current ? (named === undefined || named === null ? `#${current.vertex}` : text(named, false)) : "";
  const dated = (name: string) => {
    const property = table && propertyOf(table, name);
    return property ? isTemporal(property) : false;
  };
  // The title column heads the vertex, so it is not a row too.
  const shown = current?.fields.filter((f) => f.name !== identity && (titled === undefined || f.name !== title)) ?? [];
  // A figure is a tile with its place among its type's; a short text is a badge beside the name; the rest are rows.
  const figures = shown.filter((f) => numeric(f.value) && !dated(f.name));
  const short = shown.filter((f) => typeof f.value === "string" && f.value !== "" && f.value.length <= SHORT && !IRI.test(f.value) && !dated(f.name));
  const values = shown.filter((f) => !figures.includes(f) && !short.includes(f));
  // A relation to many is a tile that selects them; a relation to one is a badge that goes there.
  const many = relations.filter((r) => !r.one);
  const ones = relations.filter((r) => r.one);
  // A type reached twice (linked to itself, or by two edge types) is told apart by its edge.
  const reached = (r: Related) => nameOf(r.type, categories);
  const labelled = (r: Related) =>
    relations.filter((o) => o.type === r.type).length > 1 ? `${reached(r)} ${r.out ? "→" : "←"} ${labelOf(r.edge.edgeType)}` : reached(r);
  const follow = async (r: Related) => {
    if (!current || !structure || !engine) return;
    if (r.one) return api.reveal(r.one.vertex);
    try {
      internalsOf(api).store.select(await readRelated(engine, structure, current.vertex, r), "node", `${reached(r)} · ${heading}`);
      api.frame();
    } catch (error) {
      options.onFailure(error);
    }
  };

  return (
    <ark.div {...rest} className={cn(styles.root(), className)} data-slot={slot ?? "graph-inspector"}>
      <Show when={focus === null}>
        <p className={styles.hint()}>{t.empty}</p>
      </Show>
      <Show when={focus !== null && answered === undefined}>
        <Skeleton className="h-24 w-full" />
      </Show>
      <Show when={focus !== null && answered !== undefined && !current}>
        <p className={styles.hint()}>{answered === null ? t.missing : t.unread}</p>
      </Show>
      {current && (
        <>
          <header className={styles.header()}>
            <div className={styles.top()}>
              <div className={styles.name()}>
                <h3 className={styles.title()} data-slot="graph-inspector-title" title={heading}>
                  {heading}
                </h3>
                <div className={styles.badges()} data-slot="graph-inspector-badges">
                  <Badge className={styles.badge()} slot="graph-inspector-type" variant="outline">
                    <Show when={byType}>
                      <ShapeGlyph aria-hidden className="size-2 shrink-0" color={scale.color(rank)} shape={scale.shape(rank)} />
                    </Show>
                    <span className="truncate">{nameOf(current.table, categories)}</span>
                  </Badge>
                  {short.map((f) => (
                    <Badge className={styles.badge()} key={f.name} title={labelOf(f.name)} variant="outline">
                      <span className="truncate">{String(f.value)}</span>
                    </Badge>
                  ))}
                </div>
              </div>
              <Button className="shrink-0" onClick={() => api.reveal(current.vertex)} size="sm" variant="outline">
                <LocateFixedIcon aria-hidden />
                {t.locate}
              </Button>
            </div>
            <Show when={typeof iri === "string" && iri !== ""}>
              {/* The IRI once, by what tells it apart, with the copy that carries the whole of it. */}
              <div className={styles.iri()} data-slot="graph-inspector-iri">
                <Badge className={cn(styles.badge(), "font-mono")} title={String(iri)} variant="outline">
                  <span className="truncate">{String(iri).replace(SCHEME, "")}</span>
                </Badge>
                <Clipboard className="-my-1 w-auto shrink-0" timeout={1200} value={String(iri)}>
                  <ClipboardTrigger aria-label={t.copy} />
                </Clipboard>
              </div>
            </Show>
          </header>
          <Show when={figures.length + many.length > 0}>
            <div className={styles.tiles()} data-slot="graph-inspector-figures">
              {figures.map((f) => {
                const place = ranks.get(f.name);
                return (
                  <StatRoot className={styles.tile()} key={f.name}>
                    <StatLabel className="col-start-1 text-xs" title={f.name}>
                      {labelOf(f.name)}
                    </StatLabel>
                    <StatValue className={styles.tileValue()}>{figure.format(f.value as number | bigint)}</StatValue>
                    <span className={styles.tileNote()}>{place && place.of > 1 ? t.rank(place.rank, figure.format(place.of)) : "\u00a0"}</span>
                  </StatRoot>
                );
              })}
              {many.map((r) => (
                <StatRoot asChild className={cn(styles.tile(), "cursor-pointer text-start hover:border-primary/40")} key={`${r.edge.name}:${r.out}`}>
                  <button onClick={() => void follow(r)} title={r.edge.name} type="button">
                    <StatLabel className="col-start-1 text-xs">{labelled(r)}</StatLabel>
                    <StatValue className={styles.tileValue()}>{figure.format(r.count)}</StatValue>
                    <span className={cn(styles.tileNote(), "text-primary")}>{t.select} ›</span>
                  </button>
                </StatRoot>
              ))}
            </div>
          </Show>
          <Show when={values.length > 0 || !!children}>
            <section aria-label={t.values}>
              <DataList className={rows} orientation="horizontal">
                {values.map((f) => (
                  <DataListItem key={f.name}>
                    <DataListItemLabel title={f.name}>{labelOf(f.name)}</DataListItemLabel>
                    <DataListItemValue>
                      <Value date={dated(f.name)} t={t} value={f.value} />
                    </DataListItemValue>
                  </DataListItem>
                ))}
                {children?.(current)}
              </DataList>
            </section>
          </Show>
          <Show when={ones.length > 0}>
            <section aria-label={t.relations}>
              <p className={styles.group()}>{t.relations}</p>
              <div className={styles.badges()}>
                {ones.map((r) => (
                  <Badge asChild className={cn(styles.badge(), "hover:bg-accent")} key={`${r.edge.name}:${r.out}`} variant="outline">
                    <button onClick={() => void follow(r)} title={r.edge.name} type="button">
                      <span className="shrink-0 text-muted-foreground">{labelled(r)}</span>{" "}
                      <span className="truncate text-primary">{r.one?.text}</span>
                    </button>
                  </Badge>
                ))}
              </div>
            </section>
          </Show>
        </>
      )}
    </ark.div>
  );
}
