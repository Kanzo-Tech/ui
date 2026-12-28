"use client";

import { MosaicProvider, useMosaic, type MosaicContextValue } from "@kanzo-tech/mosaic/react";
import { ark } from "@ark-ui/react/factory";
import type { Graph, Pattern } from "@kanzo-tech/graphar";
import { clauseLabel, clausePoints, clauseSemiJoin, count, onRelation, patternKey, Query, relationOver, type FilterExpr, type Relation, type SelectionClause, type TableExpr } from "@kanzo-tech/mosaic";
// The page's own icons for the same two verbs: the funnel the filter bar clears with (`FunnelXIcon`),
// and the column chart a chart tile is named by in the tile editor (`tile-fields`).
import { ChartColumnIcon, CheckIcon, FunnelIcon, SquareArrowOutUpRightIcon } from "lucide-react";
import * as React from "react";
import {
  Button,
  cn,
  DiagnosticList,
  Problem,
  Skeleton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  type ProblemProps,
} from "@kanzo-tech/ui";
import { autoDashboard, MosaicClients, plotRelation, TileView, tileQuery, useChartQuery, useClauses, type Condition, type Dashboards, type FieldStat } from "@kanzo-tech/analytics";
import type { AnswerOutput } from "./read.js";
import { unansweredText } from "./answer.js";
import { answerRelation, typeWords } from "./ask.js";

/** Every word `AnswerCard` draws. English by default. */
export interface AnswerCardTranslations {
  /** Narrows the page to the answer's rows: the button's name and its tooltip. It is pressed while the page is narrowed to them. */
  filter: string;
  /** Why *filter* is disabled: the answer's clause would keep every row the page already keeps. */
  keeps: string;
  /** What a chip of the page's filter calls the answer's clause, before what the clause filters. */
  label: string;
  add: string;
  /** The same button while the host writes the tile. */
  adding: string;
  /** The same button, disabled, once the tile is on the dashboard and the host gave no `onOpen`. */
  added: string;
  /** In its place once the tile is on the dashboard, given `onOpen`: to the dashboard, showing the tile. */
  open: string;
  /** The failure's title, over its words. */
  failed: string;
  /**
   * The page's clauses the answer was read under, joined, and — once counted — how many of its
   * pattern's first vertices they kept of all the graph has, with those vertices' type in words.
   */
  under: (clauses: string, subset?: AnswerSubset) => string;
  /** In their place when the page had none: a filter put on afterwards does not reach the card, so it says what it was read over. */
  unfiltered: string;
  /** Before the page's clauses its relation cannot answer, which keep none of its rows, each with the fields it lacks. */
  unanswered: string;
  /** The caption of the rows the answer was read from: its tile's data, as a table assistive technology reads. */
  data: string;
  /** After that caption when the cap cut the rows short. */
  truncated: string;
}

const ENGLISH: AnswerCardTranslations = {
  filter: "Filter the page to these rows",
  keeps: "This answer keeps everything in view",
  label: "Ask",
  add: "Add to the dashboard",
  adding: "Adding to the dashboard…",
  added: "On the dashboard",
  open: "Open on the dashboard",
  failed: "The answer failed",
  under: (clauses, subset) =>
    subset
      ? `Read from ${number(subset.kept)} of ${number(subset.total)} ${subset.things}, filtered by ${clauses} when asked.`
      : `Filtered by ${clauses} when asked.`,
  unfiltered: "Read with no filter when asked.",
  unanswered: "Keeps none of this relation's rows, which lack the fields they filter:",
  data: "The rows the answer was read from",
  truncated: "the first, cut short by the cap",
};

/** How much of the graph the page's filter left the answer: its pattern's first vertices, kept and in all. */
export interface AnswerSubset {
  kept: number;
  total: number;
  /** Their type in words, counted: `laureates`. */
  things: string;
}

const number = (value: number) =>
  new Intl.NumberFormat(typeof document === "undefined" ? undefined : document.documentElement.lang || undefined).format(value);

export type AnswerCardProps = Omit<React.ComponentProps<typeof ark.div>, "children"> & {
  /** The answer, as a `data-answer` part holds it — `Chat`'s `data` renderers hand it over — read or still being read. */
  answer: AnswerOutput;
  /** The read will never land: the reader pressed Stop, or a kept transcript was cut mid-read. */
  stopped?: boolean;
  /** The graph the agent was given: the answer's pattern is read over it. */
  graph: Graph;
  /** The host's words for a coded failure, as `Problem` takes them. */
  describe?: ProblemProps["describe"];
  translations?: Partial<AnswerCardTranslations>;
} & AnswerCardAdding;

/**
 * *Add to the dashboard*: both or neither, and *Open on the dashboard* only with them. The next
 * document is built from `dashboards`, so a write without it would replace every other pattern's
 * spec with nothing.
 */
type AnswerCardAdding =
  | { dashboards?: never; onAdd?: never; onOpen?: never }
  | {
      /**
       * The host's saved dashboards, a spec per pattern, as it draws them: the tile is on the
       * dashboard while its pattern's spec holds it, so a remount still says so, and a removal saved
       * offers it again.
       */
      dashboards: Dashboards;
      /**
       * Makes *Add to the dashboard* an action. Called with the whole next document — `dashboards`
       * with the tile appended to the answer's pattern's spec, or to its automatic dashboard when it
       * has none, as `Dashboard` would draw it — and where it landed. A promise holds the button
       * pending until it settles, and a rejection is drawn as a `Problem`.
       */
      onAdd: (next: Dashboards, added: AnswerAdded) => void | Promise<unknown>;
      /**
       * Makes *Open on the dashboard* the action once the tile is there: the host switches to its
       * dashboard view of `added.pattern` and brings `added.id` into view. Without it, the button
       * says *On the dashboard*, disabled.
       */
      onOpen?: (added: AnswerAdded) => void;
    };

/** Where *Add to the dashboard* put the tile. */
export interface AnswerAdded {
  /** The answer's pattern, as the model wrote it: what a host's dashboard view is driven by. */
  pattern: Pattern;
  /** `patternKey(pattern)`: what a host keeps its dashboards by. */
  key: string;
  /** The tile's id in that pattern's spec — the answer's: what a host brings into view. */
  id: string;
}

/**
 * **An Ask answer, drawn as the dashboard tile it is**: `ChartCard`, `DashboardStat` or a
 * `DetailTable`, over the answer's pattern narrowed by its conditions, **under the page's filter as it
 * was when the answer was read** — the clauses held when its rows landed, copied into a selection of
 * its own. What the reader filters afterwards, the card does not follow: the sentence above it was
 * said of those rows, and a chart that moved on would contradict it. So it draws no whole in grey
 * behind its bars, and no pick on them — a selection nothing else reads would narrow only itself
 * (`MosaicProvider`'s `crossfilter`). Read again, by a remount of a kept transcript, it is read under
 * the page as it is then. An answer with no rows draws no tile: an empty frame reads as a result.
 * Nothing in it is SQL a transcript carried: a kept answer is names, compiled again over the host's
 * graph. What would reverse it: a sentence the card could say again of rows it reads afresh, with no
 * model — then card and words could follow the page together.
 *
 * Two verbs fall out of the shape, icon buttons in the tile's header. **Filter the page to these
 * rows** narrows the page to the answer — its conditions, and the categories its bars answered — as
 * one semi-join on the pattern's first vertex, published on its relation, so the graph and every
 * relation the page can cross it to follow; it is disabled when that would keep everything the page
 * keeps, and absent from a page where nothing follows a filter (`MosaicProvider`'s `crossfilter`). **Add to the dashboard** hands the host its dashboards with the tile in the pattern's spec,
 * reads whether it is there off
 * what the host hands back, and once it is, opens it there when the host says how.
 *
 * The card is `aria-busy` while the engine reads the answer, over a skeleton the chart's height, and
 * draws nothing of the tile when the read stopped before it landed. A failure to draw it — a pattern
 * the host's graph no longer has — is a `Problem`.
 */
export function AnswerCard(props: AnswerCardProps) {
  const { answer, stopped = false, graph, dashboards, onAdd, onOpen, describe, translations, className, slot, ...rest } = props;
  const t = { ...ENGLISH, ...translations };
  const output = answer.rows === undefined ? null : answer;
  // Busy until the rows land: the tile draws from them and the graph's facts at once, with nothing
  // more to read.
  const running = !stopped && output === null;

  return (
    <ark.div
      aria-busy={running || undefined}
      className={cn("flex min-w-0 flex-col gap-2", className)}
      {...rest}
      data-slot={slot ?? "answer-card"}
    >
      {output && (
        <Answered
          adding={onAdd && dashboards && { dashboards, onAdd, onOpen, describe }}
          graph={graph}
          output={output as Required<AnswerOutput>}
          t={t}
        />
      )}
      {running && <Skeleton className="h-[220px] w-full" slot="answer-card-pending" />}
    </ark.div>
  );
}

function Failure(props: { error: unknown; t: AnswerCardTranslations }) {
  const { error, t } = props;
  const message = error instanceof Error ? error.message : (error as { message?: string }).message ?? String(error);
  return (
    <DiagnosticList>
      <Problem error={{ message, title: t.failed }} />
    </DiagnosticList>
  );
}

/** The answer's pattern, read over the host's graph — which may no longer have it. */
function Answered(props: { graph: Graph; output: Required<AnswerOutput>; adding?: Adding; t: AnswerCardTranslations }) {
  const { graph, output, t } = props;
  const pattern = output.answer.pattern;
  const compiled = React.useMemo(() => {
    try {
      return { relation: relationOver(graph, pattern) };
    } catch (error) {
      return { error };
    }
  }, [graph, pattern]);
  if ("error" in compiled) return <Failure error={compiled.error} t={t} />;
  return <Drawn {...props} relation={compiled.relation} />;
}

/** What *Add to the dashboard* reads and writes: the host's document, its write, where it opens, and its words for a failure. */
interface Adding {
  dashboards: Dashboards;
  onAdd: (next: Dashboards, added: AnswerAdded) => void | Promise<unknown>;
  onOpen?: (added: AnswerAdded) => void;
  describe?: ProblemProps["describe"];
}

function Drawn(props: {
  graph: Graph;
  /** The pattern as the page reads it: its rows, and the vertices they carry. */
  relation: Relation;
  output: Required<AnswerOutput>;
  adding?: Adding;
  t: AnswerCardTranslations;
}) {
  const { graph, relation, output, adding, t } = props;
  // The fields the answer was asked over, as the graph describes them — what the model was told, and
  // what a dashboard over the pattern reads, so the tile it is added to is drawn the same. Nothing
  // is read for them.
  const readable = React.useMemo(() => {
    const about = answerRelation(output.answer.pattern, graph);
    return plotRelation(relation.table, { fields: about.fields, columns: about.columns });
  }, [relation, graph, output.answer.pattern]);
  const write = useAdd(adding, output);
  const page = useMosaic();

  const tile = output.answer.tile;
  // The tile's own header holds them, beside its title, as a dashboard tile's pencil is held.
  const actions = (
    <>
      <FilterToRows fields={readable.fields} output={output} page={page} relation={relation} t={t} table={readable.table} />
      {write && <AddToDashboard fields={readable.fields} t={t} write={write} />}
    </>
  );
  return (
    // The page's filter as the answer was read under it, in a selection of the card's own.
    <MosaicProvider crossfilter={false} engine={page.engine} graph={page.graph} onFailure={page.onFailure}>
      <AsRead clauses={page.selection.clauses}>
        <MosaicClients relation={relation}>
          {output.rows.length > 0 && <TileView actions={actions} fields={readable.fields} relation={readable.table} tile={tile} />}
          {write?.status.state === "failed" && (
            <DiagnosticList>
              <Problem describe={adding?.describe} error={write.status.error} />
            </DiagnosticList>
          )}
          <AnswerData output={output} t={t} />
          <PageFilter output={output} relation={relation} t={t} />
        </MosaicClients>
      </AsRead>
    </MosaicProvider>
  );
}

/**
 * The page's clauses as they stood when the rows landed, put in the card's own selection before any
 * client under it asks a query — a layout effect runs before every child's effect — and never again.
 */
function AsRead({ clauses, children }: { clauses: readonly SelectionClause[]; children: React.ReactNode }) {
  const { selection } = useMosaic();
  const [held] = React.useState(() => [...clauses]);
  React.useLayoutEffect(() => {
    for (const clause of held) selection.update(clause);
  }, [selection, held]);
  return children;
}

/**
 * **One verb of the tile, as an icon with its name in a tooltip** — the pencil's shape, a ghost icon
 * button in the header. `hint` is why it is disabled: its description, and the tooltip in its name's
 * place. A disabled button takes no pointer, so what holds it is the tooltip's trigger.
 */
function TileAction(props: React.ComponentProps<typeof Button> & { label: string; hint?: string }) {
  const { label, hint, children, ...rest } = props;
  const described = React.useId();
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex">
          <Button
            aria-describedby={hint ? described : undefined}
            aria-label={label}
            className="text-muted-foreground hover:text-foreground focus-visible:text-foreground aria-pressed:text-foreground"
            size="icon-sm"
            variant="ghost"
            {...rest}
          >
            {children}
          </Button>
          {hint && (
            <span className="sr-only" id={described}>
              {hint}
            </span>
          )}
        </span>
      </TooltipTrigger>
      <TooltipContent>{hint ?? label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * **The rows the answer was read from, as a table** — its tile's data for whoever cannot see the
 * chart, after the W3C WAI Images Tutorial's *Complex Images*: a chart's long description is its data,
 * best structured as a table on the same page. It is visually hidden, as Highcharts' accessibility
 * module keeps its screen-reader data table, and holds the read's rows as it returned them — what the
 * engine answered under the page's filter when the call ran, as the tile above draws them. Nothing when the read returned no rows.
 */
function AnswerData({ output, t }: { output: Required<AnswerOutput>; t: AnswerCardTranslations }) {
  const columns = Object.keys(output.rows[0] ?? {});
  if (columns.length === 0) return null;
  return (
    <table className="sr-only" data-slot="answer-card-data">
      <caption>{output.truncated ? `${t.data}, ${t.truncated}` : t.data}</caption>
      <thead>
        <tr>
          {columns.map((column) => (
            <th key={column} scope="col">
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {output.rows.map((row, i) => (
          <tr key={i}>
            {columns.map((column) => (
              <td key={column}>{row[column] === null || row[column] === undefined ? "" : String(row[column])}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * What of the page's filter the answer was read under, and what its relation could not answer — as
 * the model was told. It is the read's, when it ran, as the tile above is — and so it says so when the
 * page had no filter too: a filter put on afterwards does not reach the card, which would otherwise
 * not say what data it is.
 */
function PageFilter({ output, relation, t }: { output: Required<AnswerOutput>; relation: Relation; t: AnswerCardTranslations }) {
  const { under, unanswered } = output;
  const subset = useSubset(relation, under.length > 0);
  const said = [under.length > 0 ? t.under(under.join("; "), subset) : unanswered.length === 0 && t.unfiltered, unanswered.length > 0 && `${t.unanswered} ${unansweredText(unanswered)}.`];
  return (
    <p className="text-muted-foreground text-xs" data-slot="answer-card-filter">
      {said.filter(Boolean).join(" ")}
    </p>
  );
}

/**
 * **How many of the pattern's first vertices the page's filter kept, of all of them** — counted in
 * the card's own selection, which holds the page's clauses as the answer was read, so the figure is
 * the read's as the tile is. Distinct, since a pattern across an edge repeats its first vertex. Two
 * counts of one column, asked only when the page had a filter: without one there is no subset to name.
 */
function useSubset(relation: Relation, asked: boolean): AnswerSubset | undefined {
  const root = relation.roots[0]!;
  const query = React.useCallback(
    (filter: FilterExpr) => (asked ? Query.select({ n: count(root.index).distinct() }).from(relation.table).where(filter) : null),
    [asked, relation, root],
  );
  const kept = useChartQuery({ query, deps: [query] });
  const total = useChartQuery({ query, filterBy: null, deps: [query] });
  if (kept.row === undefined || total.row === undefined) return undefined;
  return { kept: Number(kept.row.n), total: Number(total.row.n), things: typeWords(root.type) };
}

/**
 * The categories a bar chart answered, as the clause a pick on its bars publishes — `null` for any
 * other tile, and for an answer the cap cut short, whose categories are not all there.
 */
function domainClause(output: Required<AnswerOutput>, fields: readonly FieldStat[], source: object): SelectionClause | null {
  const show = output.answer.tile;
  if (show.kind !== "chart" || show.type !== "bar" || output.truncated) return null;
  if (fields.find((f) => f.name === show.x)?.kind !== "categorical") return null;
  const values = [...new Set(output.rows.map((row) => row[show.x]))];
  return clausePoints([show.x], values.map((v) => [v]), { source });
}

/**
 * **Whether the answer's clause keeps every row of its relation** — what makes *Filter the page to
 * these rows* a no-op. True when the answer has no conditions, its pattern is a vertex alone (an edge
 * keeps only the vertices that have one), and its bars answered every category of their column: none
 * missing against the field's `distinct`, and none of them null, which the clause would drop. A
 * `distinct` of 0 is a count the statistics do not state, so nothing is known missing and it is false. It
 * reads what the card already holds, so it costs no query. `distinct` is the graph's count from the
 * chunks' statistics, the least they allow where they only bound it; and it counts the whole type, so
 * an answer read under a page that already narrowed the column is not caught, and stays enabled.
 */
function keepsEverything(output: Required<AnswerOutput>, fields: readonly FieldStat[]): boolean {
  const { tile: show, pattern } = output.answer;
  if ((show.where ?? []).length > 0 || ("top" in show && show.top !== undefined) || pattern.length > 1) return false;
  if (show.kind !== "chart" || !domainClause(output, fields, {})) return false;
  const values = new Set(output.rows.map((row) => row[show.x]));
  const field = fields.find((f) => f.name === show.x)!;
  return field.distinct > 0 && !values.has(null) && !values.has(undefined) && values.size >= field.distinct;
}

/**
 * The answer's conditions and its bars' categories, published to the page as one semi-join on the
 * pattern's first vertex, on the answer's relation: a column clause would filter only what has the
 * pattern's columns, and the vertex is what the page crosses into every other relation. Its chip names
 * what it filters — *Ask: p.gender female* — each clause read as the filter bar reads one. Pressed
 * again, it takes the clause back. Disabled when it would keep everything in view.
 */
function FilterToRows(props: {
  table: TableExpr;
  relation: Relation;
  output: Required<AnswerOutput>;
  fields: readonly FieldStat[];
  /** The page's context: the card's own selection is not what this filters. */
  page: MosaicContextValue;
  t: AnswerCardTranslations;
}) {
  const { table, relation, output, fields, page, t } = props;
  const identity = relation.roots[0]!.variable!;
  const { selection, crossfilter } = page;
  // Its own source, so its chip retracts it and nothing else.
  const [source] = React.useState(() => ({ reset() {} }));
  const held = useClauses(selection).some((clause) => clause.source === source);
  const { tile } = output.answer;
  const domain = domainClause(output, fields, source);
  const where = tile.where ?? [];
  const ranked = "top" in tile && tile.top !== undefined;
  if (!crossfilter || (where.length === 0 && !domain && !ranked)) return null;
  const said = [...where.map(conditionWords), ...(domain ? [clauseLabel(domain)] : [])];
  const label = `${t.label}: ${said.join("; ")}`;
  const idle = !held && keepsEverything(output, fields);
  const publish = () => {
    // The rows the tile reads — its own question, compiled once, as the chart and the rows are.
    const compiled = tileQuery(table, tile, { fields, relation });
    if ("missing" in compiled) return;
    const members = Query.select(identity).from(compiled.table).where(domain ? [domain.predicate!] : []);
    selection.update(onRelation(clauseSemiJoin(identity, members, { source, label }), relation));
  };
  return (
    <TileAction
      aria-pressed={held}
      disabled={idle}
      hint={idle ? t.keeps : undefined}
      label={t.filter}
      onClick={() => (held ? selection.update(onRelation(clauseSemiJoin(identity, null, { source }), relation)) : publish())}
    >
      <FunnelIcon />
    </TileAction>
  );
}

/** A tile's condition, as a chip reads one: its field, then what it keeps. */
const conditionWords = (c: Condition) =>
  "in" in c ? `${c.field} ${c.in.join(", ")}` : "between" in c ? `${c.field} ${c.between.join("–")}` : `${c.field} ~ ${c.contains}`;

type WriteStatus = { state: "idle" } | { state: "pending" } | { state: "failed"; error: unknown };

/**
 * The tile goes on under the answer's own id — the call's — so whether the pattern's spec holds it
 * is a lookup in what the host hands back, not a flag this card keeps and a remount loses. The host's
 * write is what confirms it: while a promise it returned is pending the button says so, whatever the
 * spec already shows, and a rejection is drawn under the tile with the button back. Here rather than
 * in the button, since the button is in the tile's header and the failure is not.
 */
function useAdd(adding: Adding | undefined, output: Required<AnswerOutput>) {
  const [status, setStatus] = React.useState<WriteStatus>({ state: "idle" });
  if (!adding) return null;
  const { dashboards, onAdd, onOpen } = adding;
  const { pattern, tile } = output.answer;
  const key = patternKey(pattern);
  const where: AnswerAdded = { pattern, key, id: tile.id };
  const added = dashboards.byPattern[key]?.tiles.some((each) => each.id === tile.id) ?? false;
  const add = (fields: readonly FieldStat[]) => {
    const current = dashboards.byPattern[key] ?? autoDashboard(fields);
    const next = { ...dashboards, byPattern: { ...dashboards.byPattern, [key]: { ...current, tiles: [...current.tiles, tile] } } };
    let written: void | Promise<unknown>;
    try {
      written = onAdd(next, where);
    } catch (error) {
      return setStatus({ state: "failed", error });
    }
    if (typeof (written as PromiseLike<unknown> | undefined)?.then !== "function") return setStatus({ state: "idle" });
    setStatus({ state: "pending" });
    (written as PromiseLike<unknown>).then(
      () => setStatus({ state: "idle" }),
      (error: unknown) => setStatus({ state: "failed", error }),
    );
  };
  return { status, added, add, open: onOpen && (() => onOpen(where)) };
}

/** *Add to the dashboard*; once it is there, *Open on the dashboard* when the host says how, and *On the dashboard* when not. */
function AddToDashboard(props: { write: NonNullable<ReturnType<typeof useAdd>>; fields: readonly FieldStat[]; t: AnswerCardTranslations }) {
  const { write, fields, t } = props;
  const pending = write.status.state === "pending";
  if (write.added && !pending) {
    return write.open ? (
      <TileAction label={t.open} onClick={write.open}>
        <SquareArrowOutUpRightIcon />
      </TileAction>
    ) : (
      <TileAction disabled label={t.added}>
        <CheckIcon />
      </TileAction>
    );
  }
  return (
    <TileAction disabled={pending} isLoading={pending} label={pending ? t.adding : t.add} onClick={() => write.add(fields)}>
      <ChartColumnIcon />
    </TileAction>
  );
}
