"use client";

import { type Selection, type SelectionClause, Query, count, isNotNull } from "@kanzo-tech/mosaic";
import type { RelationExpr } from "./mosaic-provider.js";
import { Interval1D } from "@uwdata/mosaic-plot";
import { bin } from "./chart-bin.js";
import { PauseIcon, PlayIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn, useKeyed, useLocale } from "@kanzo-tech/ui";
import * as vg from "@uwdata/vgplot";
import { ChartAxisY } from "./chart-axes.js";
import { ChartIntervalX } from "./chart-interactors.js";
import { ChartRectY } from "./chart-marks.js";
import { ChartRoot, useChartContext, type ChartPlot } from "./chart-root.js";
import { chartTableKey } from "./chart-spec.js";
import { MosaicClients, useRelation } from "./mosaic-provider.js";

export interface ChartTimelineProps {
  /**
   * The relation the bars count, as `ChartRoot` takes it: a table, a pattern, or a relation. Over the
   * graph view, `verticesOf(graph)` — every vertex type as one relation — counts every vertex with the
   * column, and its window keeps only those.
   */
  relation?: RelationExpr;
  /** The temporal column: a date, a timestamp, or a year stored as its integer. */
  field: string;
  /** Names the figure — its accessible name, and its key in a test's hook. */
  title: string;
  /**
   * The bars' colour, or a column to stack them by — `type`, to read each type in its legend colour.
   * Default `var(--chart-1)`.
   */
  fill?: string;
  /** The band's height in px: the tick labels' row and the bars under it. Default 44. */
  height?: number;
  /** Draw the play button. Default `true`. */
  playable?: boolean;
  className?: string;
}

/**
 * Cosmograph's band: the tick labels in a row at the top, the bars under it, and Cosmograph's 5 px
 * either side (`DEFAULT_PADDING` in `@cosmograph/ui`'s timeline). Flush, a window brushed to the
 * axis's end lost its edge to the band's: its outline and its handle were cut off, and it read as a
 * window that ran on past the panel (reported on keasy's Discover, 2026-12-23). A label sits right
 * of its tick, so the axis's ends need no more room than that.
 */
const MARGIN = { top: 14, right: 5, bottom: 2, left: 5 };
/** How many bars the axis is cut into. */
const BARS = 60;

/**
 * How the bars are binned. A number on a timeline is a year (`field`), and a year has no fraction:
 * its bars are never narrower than one, so a window stuck to their edges is whole years
 * (`2013 – 2017`, not `2012.9 – 2016.6`, reported on keasy's bike share map, 2026-12-26, where
 * fourteen years at sixty bars made bars of a fifth). A date bins by its calendar and ignores it.
 */
export const BINS = { steps: BARS, minstep: 1 } as const;
/** The window drawn as an outline: d3's grey fill over it would read as the part left out. */
const BRUSH = { fillOpacity: 0, stroke: "currentColor", strokeOpacity: 0.6, rx: 3, ry: 3 };
/** Cosmograph's `animationSpeed`: one bar every 50 ms, on an axis of 60 bars. */
const TICK_MS = 50;
/** One bar every half second at least under `prefers-reduced-motion`: it still plays, ten times slower. */
const REDUCED_TICK_MS = 500;
/**
 * The axis as Cosmograph draws it: a thin rule at each tick through the band's height — up through
 * the labels' row as the axis's tick, down through the bars as the grid — and its label to the right
 * of it at the top, small and muted. Plot's own axis attributes cannot anchor a label beside its
 * tick, so it is the `axisX` mark. One array per locale, memoised by the caller: a new array rebuilds
 * the plot.
 */
const axisFor = (locale: string) => [
  vg.gridX({ strokeOpacity: 0.2, ticks: 5 }),
  vg.axisX({
    anchor: "top",
    ticks: 5,
    tickSize: MARGIN.top,
    tickFormat: (v: unknown, i: number, ticks: ArrayLike<unknown>) => topLabel(v, i, ticks, locale),
    textAnchor: "start",
    dx: 3,
    dy: MARGIN.top,
    fillOpacity: 0.6,
    strokeOpacity: 0.2,
    label: null,
  }),
];

/** Why Play is disabled, its description and the tooltip of what holds it. */
const NO_RANGE = "Brush a range to play";

/**
 * **A time filter: the distribution over time, a window brushed across it, and a play button that
 * moves the window forward** — Cosmograph's `Timeline`, on the page's selection. The bars behind
 * are the column unfiltered and the bars in front are what the page keeps; the window is one clause,
 * a chip in the `FilterBar` like any control's. `design/timeline` is why it is shaped so.
 *
 * The window sticks to the bars' edges, as Cosmograph's `stickySelection` does, so it reads
 * *1910 – 1940* rather than where the pointer let go. Playing asks the window's owner to move it —
 * the interval, through its own clause, a bar at a time — because a clause belongs to the source
 * that published it.
 *
 * **Play runs inside the brushed range, accumulating** — Kepler's `incremental` window, Gapminder's
 * time: the range never moves, and each step publishes *[the range's start, one bar further]* until
 * it holds the whole range. With no range there is nothing to play, as in Cosmograph. At the end it
 * stops with the whole range kept, and the next Play starts over from the range's first bar. A
 * pointer coming down on the bars pauses it; a drag makes a new range, which the next Play starts.
 * Each step waits for every client of the page to answer the last. *Play time* is a bare icon at the bars' left
 * edge, as Cosmograph's is, and Space on the focused figure plays and pauses.
 *
 * **A window over every bar is a window.** Brushed from end to end it stays, and filters as any
 * window does: a row without the column falls out of it, and over a graph a type without the column
 * greys. It was cleared, as Cosmograph's reads, until the owner tried it on keasy's bike share map
 * (2026-12-30): with fourteen bars a window sticks to an end from half a bar away, so a drag begun or
 * let go near either end vanished, and the band would not take its whole width. Asked whether it
 * should stay unfiltered or filter, the owner chose filter — Mosaic's and d3's own brush, with nothing
 * of ours on top. A press outside the window clears it (d3's brush), and so does a double click
 * anywhere on the bars, which is the way out of a window too wide to press beside; d3's handles at
 * its edges trim it. The chip's × clears the brush, through the clause's source (`Interval1D.reset`).
 * *What would reverse it:* a window over every bar that should not hide the rows without the column —
 * clearing it is then the way, and with it a stick that does not reach an end from half a bar away.
 */
export function ChartTimeline({
  relation,
  field,
  title,
  fill = "var(--chart-1)",
  height = 44,
  playable = true,
  className,
}: ChartTimelineProps) {
  const bars = bin(field, BINS);
  const { locale } = useLocale();
  const axis = useMemo(() => axisFor(locale), [locale]);
  const read = useRelation(relation);
  const table = useKeyed(() => read.table, chartTableKey(read.table));
  // The rows that have a time: one without has no bar to stand in, and a bucket of NULLs is no
  // place on a time axis. They are still the relation's rows — the window is published on it.
  const timed = useMemo(
    () => (table === undefined ? undefined : Query.from(table).select("*").where(isNotNull(field))),
    [table, field],
  );
  return (
    <MosaicClients relation={read.relation ?? undefined}>
    <ChartRoot
      aria-keyshortcuts={playable ? "Space" : undefined}
      aria-label={title}
      attributes={axis}
      // The band's height is held from the first render, and the band shows — Play with the bars —
      // once the plot has drawn them: nothing half-built, and no Play over an empty band. Play's
      // room is held from the first render too (see `TimelineWindow`), so the bars are drawn once
      // at their width.
      className={cn("flex-row items-stretch gap-0 opacity-0 motion-safe:transition-opacity data-drawn:opacity-100 outline-none focus-visible:ring-[3px] focus-visible:ring-ring", className)}
      height={height}
      margin={MARGIN}
      plotClassName="min-w-0 flex-1"
      style={{ minHeight: height }}
      relation={timed}
      tabIndex={playable ? 0 : undefined}
    >
      <ChartRectY fill="var(--muted-foreground)" filterBy={null} inset={0.5} opacity={0.22} x={bars} y={count()} />
      {/* The brush exempts its whole plot, so a drag queries nothing here and the plot is never
          redrawn under the pointer. The layers above are clipped instead: the range dimmed, and in
          front, in colour, what the clause holds — the range, or as far as play has reached into it.
          Its own fill would grey the range over, so the brush is drawn as an outline. */}
      <ChartIntervalX brush={BRUSH} />
      <ChartRectY fill={fill} inset={0.5} opacity={0.35} x={bars} y={count()} />
      <ChartRectY fill={fill} inset={0.5} x={bars} y={count()} />
      <ChartAxisY anchor={null} label={null} />
      <TimelineWindow playable={playable} />
    </ChartRoot>
    </MosaicClients>
  );
}

/**
 * *Play time*, a bare icon at the bars' left edge, as Cosmograph's is, and what is read rather than
 * seen: the window the clause holds, and what a pause or the end says.
 *
 * Playing is a loop of frames, each one bar further into the range, that waits for the frame before
 * it to be answered — by every client of the page's selection — and for a step's least
 * time. A frame is published through the interval's own clause, so the page holds one clause, and
 * its chip reads the frame. The range is the interval's value and stays where it was brushed.
 */
function TimelineWindow({ playable }: { playable: boolean }) {
  const { locale } = useLocale();
  const { selection: as, plot } = useChartContext();
  const [range, setRange] = useState<readonly unknown[] | null>(null);
  const [playing, setPlaying] = useState(false);
  /** The window the clause holds while a frame is shown — playing, paused or ended — else `null`. */
  const [frame, setFrame] = useState<readonly [unknown, unknown] | null>(null);
  /** The plot has drawn its bars: until then the band is empty and there is no Play. */
  const [drawn, setDrawn] = useState(false);
  /** Said on pause and at the end, and only then: a frame every 50 ms would flood a screen reader. */
  const [said, setSaid] = useState("");
  const anchor = useRef<HTMLDivElement>(null);
  // What the loop, the pointer and the keyboard read between renders.
  // `shown` is the frame's last clause: its window, and the source — the interval's place — it is under.
  const state = useRef<{ running: boolean; range: readonly unknown[] | null; frame: number | null; shown?: SelectionClause }>({
    running: false,
    range: null,
    frame: null,
  });
  const transport = useRef<{ play(): void; stop(why: Stop): void; show(interval: Interval1D, at: number): void; read(): void; hold(): void }>({
    play() {},
    stop() {},
    show() {},
    read() {},
    hold() {},
  });

  /**
   * Take the interval's value as the range. A frame published here leaves it as it is; a drag, a
   * stuck drag-end or a reset from the bar's chip changes it, and a changed range shows no frame.
   */
  transport.current.read = () => {
    const value = intervalOf(plot())?.value ?? null;
    // The same ends, or both none: a year or a date reads the same as itself.
    if (String(value) === String(state.current.range)) return;
    state.current.range = value;
    state.current.frame = null;
    setRange(value);
    setFrame(null);
    if (!value) transport.current.stop("gone");
  };

  /** Show frame `at` — the range from its first edge to edge `at` — through the range's clause. */
  transport.current.show = (interval, at) => {
    const { edges, from } = rangeOf(brushedBy(interval))!;
    const window = [edges[from], edges[at]] as const;
    state.current.frame = at;
    setFrame(window);
    interval.selection.update((state.current.shown = interval.clause(window)));
  };

  /**
   * Keep a frame held while paused or ended the page's. A plot rebuilt under it republishes its brush
   * — the whole range — under the frame's source, so the frame is shown again, through the interval
   * on screen. While playing, the next frame does it.
   */
  transport.current.hold = () => {
    const { running, frame, shown } = state.current;
    const interval = intervalOf(plot());
    const active = as.active;
    if (!running && frame !== null && shown && interval?.value && interval.scale && active?.source === shown.source && String(active.value) !== String(shown.value)) {
      transport.current.show(interval, frame);
    }
  };

  transport.current.stop = (why) => {
    if (!state.current.running) return;
    state.current.running = false;
    setPlaying(false);
    const interval = intervalOf(plot());
    const at = state.current.frame;
    if (why === "gone" || !interval?.value || at === null) return;
    const { edges, from } = rangeOf(brushedBy(interval))!;
    setSaid(`${why === "end" ? "Ended" : "Paused"} at ${readWindow([edges[from], edges[at]], locale)}`);
  };
  transport.current.play = () => {
    if (state.current.running) return;
    // The range as it is now, not as the last event delivered it: one that changed before this press
    // starts from its first bar, and its event, arriving later, finds it already read.
    transport.current.read();
    const interval = intervalOf(plot());
    if (!interval?.value || !interval.scale) return;
    const span = rangeOf(brushedBy(interval));
    if (!span) return;
    // From the first bar, or on from a pause; at the end, Play starts over.
    const at = state.current.frame;
    transport.current.show(interval, at === null || at >= span.to ? span.from + 1 : at);
    state.current.running = true;
    setSaid("");
    setPlaying(true);
  };
  const toggle = () => (state.current.running ? transport.current.stop("pause") : transport.current.play());

  // The range is read on each of the page's value events, and again on each press of Play: Mosaic
  // delivers a selection's events one at a time, each queued behind the clients' answers to the last,
  // and a newer update from the same source replaces a queued one. So a stuck drag-end's event can
  // arrive after Play was pressed — behind the first frame, or as it — and is no new range by then.
  // What the page delivers under the frame's source is checked against the frame held.
  useEffect(() => {
    const delivered = () => {
      transport.current.read();
      transport.current.hold();
    };
    as.addEventListener("value", delivered);
    return () => as.removeEventListener("value", delivered);
  }, [as]);

  // A pointer down on the bars or the brush is the reader's: play pauses for it. Space on the
  // focused figure plays and pauses; on the button, Space is the button's own.
  useEffect(() => {
    const figure = anchor.current?.closest<HTMLElement>("[role=figure]");
    const host = figure?.querySelector("[data-slot=chart]");
    if (!figure || !host) return;
    const pause = () => transport.current.stop("pause");
    const key = (event: KeyboardEvent) => {
      if (event.key !== " " || event.target !== figure) return;
      event.preventDefault();
      toggle();
    };
    // A double click lets the window go, wherever it lands on the bars.
    const clear = () => {
      const interval = intervalOf(plot());
      if (!interval?.value) return;
      transport.current.stop("gone");
      interval.publish(null);
      transport.current.read();
    };
    host.addEventListener("pointerdown", pause, { capture: true });
    host.addEventListener("dblclick", clear);
    figure.addEventListener("keydown", key);
    return () => {
      host.removeEventListener("pointerdown", pause, { capture: true });
      host.removeEventListener("dblclick", clear);
      figure.removeEventListener("keydown", key);
    };
  });

  // The clip follows the range and the frame, and is drawn again whenever Plot draws a new svg — a
  // page clause re-querying the bars, or a rebuild.
  useEffect(() => {
    const host = anchor.current?.closest("[role=figure]")?.querySelector("[data-slot=chart]");
    if (!host) return;
    const paint = () => {
      clipToWindow(plot() as DrawnPlot | null, frame);
      if (!intervalOf(plot())?.scale) return;
      setDrawn(true);
      host.parentElement!.setAttribute("data-drawn", "");
    };
    const drawn = new MutationObserver(paint);
    drawn.observe(host, { childList: true, subtree: true });
    paint();
    return () => drawn.disconnect();
  }, [plot, frame, range]);

  // Each interval's brush learns to stick as soon as Plot draws it, on every new svg, and again when
  // it activates its selection. A brush ends a gesture with `sourceEvent`; a move made here ends with
  // none, so sticking never feeds itself. The gesture's end is a new range, read then rather than
  // when the page delivers it: Play, the readout and the clip have it at once.
  //
  // Not on activation alone, as it was: Mosaic activates when the pointer enters the plot with no
  // button down, and a drag that began without that event — a page reloaded under the pointer, a
  // gesture straight onto the bars — ended unstuck. Its clause was the pixels inverted, a year as
  // `2013.04`: the chip read *2013.0 – 2016.5* and the filter left out the first bar (265 of keasy's
  // 548 bike share stations, 2014–2016), while the readout, which snaps, said 2013 – 2017.
  useEffect(() => {
    const host = anchor.current?.closest("[role=figure]")?.querySelector("[data-slot=chart]");
    const stuck = new WeakSet<Interval1D>();
    const learn = () => {
      const interval = intervalOf(plot());
      if (!interval || stuck.has(interval)) return;
      stuck.add(interval);
      interval.brush.on("end.stick", ({ selection, sourceEvent }: { selection: [number, number] | null; sourceEvent?: unknown }) => {
        const window = sourceEvent && selection ? stickWindow(brushedBy(interval), selection) : null;
        if (window) moveWindow(interval, window);
        if (sourceEvent) transport.current.read();
      });
    };
    const drawn = new MutationObserver(learn);
    if (host) drawn.observe(host, { childList: true, subtree: true });
    learn();
    as.addEventListener("activate", learn);
    return () => {
      drawn.disconnect();
      as.removeEventListener("activate", learn);
    };
  }, [as, plot]);

  useEffect(() => {
    if (!playing) return;
    let alive = true;
    const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    void (async () => {
      while (alive && state.current.running) {
        const drawn = intervalOf(plot());
        const bars = drawn?.scale ? edgesOf(brushedBy(drawn)).length - 1 : BARS;
        await Promise.all([sleep(stepMs(bars, reduced)), as.pending("value")]);
        if (!alive || !state.current.running) return;
        const interval = intervalOf(plot());
        // A plot rebuilt a moment ago has not drawn its interval yet: wait for it.
        if (interval && !interval.scale) continue;
        const span = interval?.value ? rangeOf(brushedBy(interval)) : null;
        const at = state.current.frame;
        if (!interval || !span || at === null) return transport.current.stop("gone");
        if (at >= span.to) return transport.current.stop("end");
        transport.current.show(interval, at + 1);
      }
    })();
    return () => {
      alive = false;
    };
  }, [playing, plot, as]);

  const shown = frame ?? range;
  const label = playing ? "Pause time" : "Play time";
  const disabled = !range && !playing;
  return (
    <>
      {playable ? (
        // Cosmograph's control, and no box: a solid 20 px glyph with 10 px either side, the band's
        // edge to it as far as it to the bars, muted until hovered or focused, a fifth when there is nothing to play. Not
        // `Button`, whose recipe is the box — border, wash and ring. Keyboard focus outlines the
        // glyph alone. Its title is its description; a disabled button takes no pointer, so what
        // holds it shows the tooltip.
        // Its room, `w-10` (the glyph's 20 px and 10 px either side), is held from the first
        // render, and the button comes into it once the bars are drawn. Mounted only then, the
        // control narrowed the plot after the bars showed, and Plot drew them again: a drag begun
        // on the first bars was dropped with their svg (CI's e2e lost one in three runs).
        // What would reverse it: a plot that keeps its svg across a resize.
        <span className="order-first flex w-10 shrink-0" title={disabled ? NO_RANGE : undefined}>
          {drawn ? (
          <button
            aria-label={label}
            aria-pressed={playing}
            className="flex items-center px-2.5 text-muted-foreground opacity-60 outline-none hover:text-foreground hover:opacity-100 focus-visible:text-foreground focus-visible:opacity-100 focus-visible:[&_svg]:outline-2 focus-visible:[&_svg]:outline-ring focus-visible:[&_svg]:outline-offset-2 disabled:opacity-20 [&_svg]:size-5 [&_svg]:fill-current"
            disabled={disabled}
            onClick={toggle}
            title={disabled ? NO_RANGE : label}
            type="button"
          >
            {playing ? <PauseIcon /> : <PlayIcon />}
          </button>
          ) : null}
        </span>
      ) : null}
      {/* Read, not drawn: the bars take the width, and the chip already reads the window. */}
      <div aria-label="Window" aria-valuetext={shown ? readWindow(shown, locale) : undefined} className="sr-only" ref={anchor} role="group">
        {shown ? readWindow(shown, locale) : null}
      </div>
      <div aria-label="Timeline" className="sr-only" role="status">
        {said}
      </div>
    </>
  );
}

/** Why play stopped: a pause, the end of the range, or the range let go. */
type Stop = "pause" | "end" | "gone";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * The least time a step takes: Cosmograph's 50 ms a bar on 60 bars, longer on fewer so a sweep
 * takes as long, and 500 ms at least under `prefers-reduced-motion`.
 */
export function stepMs(bars: number, reduced: boolean): number {
  const ms = Math.max(TICK_MS, (TICK_MS * BARS) / Math.max(bars, 1));
  return reduced ? Math.max(REDUCED_TICK_MS, ms) : ms;
}

/** The plot as the clip reads it: its element and marks, beside the interactors `ChartPlot` names. */
type DrawnPlot = ChartPlot & { element: HTMLElement; marks: readonly { index: number }[] };

/** The marks the clip holds: the range, dimmed, and in front what the clause holds. */
const RANGE = 1;
const FRONT = 2;

/**
 * Clip the dimmed bars to the interval's range and the bars in front to `frame`, or to the range
 * when no frame is shown. With no range the dimmed bars are whole and the bars in front hidden: the
 * band is a low-contrast fill, as Cosmograph's is, and only a range is bright. Idempotent, so the
 * observer it runs from does not feed itself: the clip paths are added to an svg once.
 */
function clipToWindow(plot: DrawnPlot | null, frame: readonly unknown[] | null): void {
  const svg = plot?.element.querySelector("svg");
  const interval = intervalOf(plot);
  if (!svg || !interval?.scale) return;
  const range = interval.value ?? null;
  clip(svg, interval.scale, plot!.marks[RANGE]?.index ?? RANGE, range);
  clip(svg, interval.scale, plot!.marks[FRONT]?.index ?? FRONT, range ? (frame ?? range) : []);
}

/** Clip mark `index` of `svg` to `window` on `scale` — to nothing when it is empty — or lift its clip. */
function clip(svg: SVGSVGElement, scale: Brushed["scale"], index: number, window: readonly unknown[] | null): void {
  const mark = svg.querySelector(`g[data-index="${index}"]`);
  if (!mark) return;
  if (!window) return void mark.removeAttribute("clip-path");
  const slot = `timeline-clip-${index}`;
  // Parsed in the svg's namespace, so the markup is SVG; the id is unique on the page.
  if (!svg.querySelector(`[data-slot=${slot}]`)) {
    svg.insertAdjacentHTML("afterbegin", `<clipPath data-slot="${slot}" id="${slot}-${(clips += 1)}"><rect height="100%" y="0"/></clipPath>`);
  }
  const path = svg.querySelector(`[data-slot=${slot}]`)!;
  const [a = 0, b = 0] = window.map((v) => scale.apply(v)).sort((x, y) => x - y);
  path.firstElementChild!.setAttribute("x", String(a));
  path.firstElementChild!.setAttribute("width", String(b - a));
  mark.setAttribute("clip-path", `url(#${path.id})`);
}

let clips = 0;

/** The interval the plot on screen publishes through, if it has drawn one. */
function intervalOf(plot: ChartPlot | null): Interval1D | null {
  const interval = plot?.interactors.find((i): i is Interval1D => i instanceof Interval1D) ?? null;
  if (!interval) return null;
  latest.set(interval.selection, interval);
  if (!closing.has(interval)) {
    closing.add(interval);
    reopen(interval);
    const clause = interval.clause.bind(interval);
    interval.clause = (value: readonly unknown[]) => {
      if (!value || latest.get(interval.selection) !== interval) return clause(value);
      const window = closedWindow(reopen(interval, value));
      opened.set(window, interval.value as readonly unknown[]);
      return clause(window);
    };
  }
  return interval;
}

/**
 * The window `interval` brushes, given the one its clause held: a timeline mounted again is handed the
 * page's clause as its value (`ChartRoot`'s hand-over), which is closed, and would draw and play one
 * bar short of what was brushed.
 */
function reopen(interval: Interval1D, value: readonly unknown[] | null = interval.value as readonly unknown[] | null) {
  const raw = value && opened.get(value);
  if (raw) interval.value = raw as Interval1D["value"];
  return raw ?? value!;
}

/**
 * The intervals whose every clause holds what their bars hold (`closedWindow`): a drag's end, a frame
 * of play, and the brush a rebuilt plot republishes alike. Each is made so the first time it is read
 * here, and every path to an interval is `intervalOf` — the plot's own drawing included, which reads
 * it on each new svg. Made only when the pointer first entered, a rebuilt plot's frames went out open.
 *
 * Only the interval on screen closes (`latest`, by the selection a rebuild hands on). One a rebuild
 * replaced publishes through its heir and gives the heir the window as its value (`ChartRoot`'s
 * hand-over), so it passes the window on as the brush drew it, and the heir closes it: closed by the
 * one that went before, the heir's value lost its last bar, a bar a rebuild.
 */
const closing = new WeakSet<Interval1D>();
const latest = new WeakMap<Selection, Interval1D>();
/** Each closed window, to the window its interval brushed. */
const opened = new WeakMap<readonly unknown[], readonly unknown[]>();

/**
 * What `interval` brushes. Its mark is typed as the interactor's narrow view, but it is a vgplot
 * `Mark`, which keeps the columns of its last answer as `data`.
 */
function brushedBy(interval: Interval1D): Brushed {
  return { value: interval.value, scale: interval.scale, mark: interval.mark as unknown as Brushed["mark"] };
}

/** What a window is read from: the interval's value, its scale, and the bars of the mark it brushes. */
export interface Brushed {
  value?: readonly unknown[];
  scale: { apply(value: unknown): number; type?: string };
  mark: { data?: { columns: Record<string, ArrayLike<unknown>> } | null };
}

/**
 * Where a window may begin and end: every edge of the bars the brushed mark drew, ascending, each
 * as the value the clause takes — a year as its number, a date as a `Date`.
 */
export function edgesOf({ scale, mark }: Pick<Brushed, "scale" | "mark">): unknown[] {
  const { x1 = [], x2 = [] } = mark.data?.columns ?? {};
  const time = scale.type === "utc" || scale.type === "time";
  const at = new Map<number, unknown>();
  for (const raw of [...Array.from(x1), ...Array.from(x2)]) {
    // A year's edge is a whole year (`BINS`); the bin's arithmetic gives it as `2016.9999999999998`.
    const value = time ? (raw instanceof Date ? raw : new Date(Number(raw))) : Math.round(Number(raw));
    at.set(+(value as number), value);
  }
  return [...at.keys()].sort((a, b) => a - b).map((k) => at.get(k));
}

/** The index of the edge nearest `pixel`. */
function nearest(edges: readonly unknown[], scale: Brushed["scale"], pixel: number): number {
  let best = 0;
  edges.forEach((edge, i) => {
    if (Math.abs(scale.apply(edge) - pixel) < Math.abs(scale.apply(edges[best]) - pixel)) best = i;
  });
  return best;
}

/**
 * A window brushed by hand, stuck to the nearest edges — at least one bar wide — or `null` where
 * the mark has drawn no bars.
 */
export function stickWindow(brushed: Pick<Brushed, "scale" | "mark">, extent: readonly [number, number]): [unknown, unknown] | null {
  const edges = edgesOf(brushed);
  if (edges.length < 2) return null;
  const [a, b] = [...extent].sort((x, y) => x - y).map((px) => nearest(edges, brushed.scale, px)) as [number, number];
  const lo = Math.min(a, edges.length - 2);
  return [edges[lo], edges[Math.max(b, lo + 1)]];
}

/**
 * The brushed range on the bars: every edge, and the indexes of the range's first and last, in
 * axis order — the frames play shows are `[edges[from], edges[at]]` for `at` in `(from, to]`. `null`
 * with no range or before the bars are drawn.
 */
export function rangeOf(brushed: Brushed): { edges: unknown[]; from: number; to: number } | null {
  const edges = edgesOf(brushed);
  if (!brushed.value || edges.length < 2) return null;
  const [from, to] = brushed.value.map((v) => nearest(edges, brushed.scale, brushed.scale.apply(v))).sort((x, y) => x - y) as [number, number];
  return to > from ? { edges, from, to } : null;
}

/**
 * The interval moved to `window`, as its own `publish` moves it but in data rather than pixels, so
 * the clause holds the edges themselves and not the value a pixel inverts to.
 */
function moveWindow(interval: Interval1D, window: readonly [unknown, unknown]) {
  interval.value = window;
  interval.g.call(interval.brush.moveSilent, window.map((v) => interval.scale.apply(v)));
  interval.selection.update(interval.clause(window));
}

const DAY: Intl.DateTimeFormatOptions = { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" };
const MONTH: Intl.DateTimeFormatOptions = { year: "numeric", month: "short", timeZone: "UTC" };

/**
 * **A window holds its bars, and nothing past the last.** A bar is `[x1, x2)`: the year 2016's bar
 * runs from 2016 to 2017, and 2017 is the next bar's. A window from edge to edge is the same
 * half-open run, and the clause a timeline publishes is `BETWEEN`, closed at both ends — so the
 * clause's upper end is the last value the window holds: a year one below the edge, a time one
 * millisecond below it. One criterion for the filter, every frame of play, the chip and the readout:
 * the window over the bars 2013 to 2016 counts 2013 to 2016, and reads *2013 – 2016*. Before it, the
 * filter missed 2017 by a float's luck (`2016.9999999999998`) and play's last frame took it in.
 *
 * A window whose end is no edge — a drag in progress, which `stickWindow` moves to the edges at its
 * end — is left as it is: a fractional year is not a bar's end.
 *
 * Rejected: a half-open predicate (`>= from AND < to`) in place of the lowered end, which needs no
 * unit. The clause's value is what Mosaic's pre-aggregation filters by (`PreAggregator`'s interval
 * dimensions rebuild the predicate from `clause.value` as `BETWEEN`), and what every chip reads, so
 * a predicate that disagreed with its value would filter one way here and another there. The cost
 * of the unit: a number that is not whole would lose the last bar's fraction above its last whole
 * value, and no number reaches here but a year (`field`; keasy offers a time or an `xsd:gYear`, and
 * `filterControl` a temporal field); a timestamp finer than JavaScript's millisecond loses a value
 * in the last millisecond before the edge. *What would reverse it:* a number that is not whole on
 * a timeline, or a sub-millisecond time whose edge matters, and an interval clause in Mosaic that
 * carries an open end through its pre-aggregation.
 */
export function closedWindow(window: readonly unknown[]): [unknown, unknown] {
  const [from, to] = window;
  if (to instanceof Date) return [from, new Date(+to - 1)];
  return [from, typeof to === "number" && Number.isInteger(to) ? to - 1 : to];
}

/** *1950 – 1959*: the window as its clause holds it (`closedWindow`), a year as its integer, a date as a day. */
export function readWindow(window: readonly unknown[], locale?: string): string {
  const [from, to] = closedWindow(window).map((v) =>
    v instanceof Date ? v.toLocaleDateString(locale, DAY) : typeof v === "number" ? String(Math.round(v)) : String(v),
  );
  return `${from} – ${to}`;
}

/**
 * A tick label at the top of the band: as `tickLabel`, and none for the last tick, which sits at the
 * axis's end with no room to its right for a label that starts there.
 */
function topLabel(v: unknown, i: number, ticks: ArrayLike<unknown>, locale?: string): string {
  return i === ticks.length - 1 ? "" : tickLabel(v, locale);
}

/** An axis tick: a year as its integer, never *1,900*, and a date by the coarsest unit it starts. */
export function tickLabel(v: unknown, locale?: string): string {
  if (!(v instanceof Date)) return String(v);
  if (v.getUTCMonth() === 0 && v.getUTCDate() === 1) return String(v.getUTCFullYear());
  return v.toLocaleDateString(locale, v.getUTCDate() === 1 ? MONTH : DAY);
}
