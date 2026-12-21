import type { Selection } from "@kanzo-tech/mosaic";
import { chartDescriptor, type ChartDescriptor, type ChartInteractorDirective } from "./chart-spec.js";

/**
 * The interactor vocabulary. Inert descriptors, like the marks.
 *
 * vgplot binds an interactor to the **last mark added before it**, so order inside `ChartRoot` is
 * semantic: put the interactor after the mark it should drive.
 */

export interface ChartInteractorProps {
  /** Where the interaction publishes. Defaults to `ChartRoot`'s `as` — the selection that root owns. */
  as?: Selection | null;
  /** Any other vgplot interactor option (`peers`, `brush`, `pixelSize`, `empty`…). */
  [option: string]: unknown;
}

/**
 * **A toggle on the root's selection publishes twice: into the page, and into the chart's own, which
 * `ChartHighlight` reads** — vgplot's own idiom: two `toggleY`s on one mark, one `as: $filter` and one
 * `as: $highlight`, with `highlight: { by: $highlight }` (`specs/yaml/observable-latency.yaml` in
 * uwdata/mosaic). The page is a crossfilter, which exempts a chart from its own clause, so it cannot be
 * what the chart highlights by; the chart's own selection holds only its own picks, over its own
 * columns, and nothing is copied from one selection to the other. `ChartRoot` keeps the twin in step
 * across a rebuild and a chip's ×.
 *
 * Only a toggle: a brush draws its own window, and a second one would draw a second window. A chart
 * without a `ChartHighlight` still builds the twin, which publishes into a selection nobody reads: one
 * more clause per click, and no scan of the other children to decide.
 *
 * What would reverse it: a `ChartHighlight` wanted beside a brush, which needs the brush's window in a
 * selection the highlight can read without a second brush on screen.
 */
function interactor(displayName: string, type: string): ChartDescriptor<ChartInteractorProps> {
  return chartDescriptor<ChartInteractorProps>(displayName, (props, ctx) => {
    const { as, ...rest } = props;
    const to = as === undefined ? ctx.as : as;
    const d: ChartInteractorDirective = { kind: "interactor", interactor: type, options: { ...rest, as: to } };
    return type.startsWith("toggle") && ctx.highlight && to === ctx.as ? [d, { ...d, options: { ...d.options, as: ctx.highlight } }] : d;
  });
}

export const ChartIntervalX = interactor("ChartIntervalX", "intervalX");
export const ChartIntervalY = interactor("ChartIntervalY", "intervalY");
export const ChartIntervalXY = interactor("ChartIntervalXY", "intervalXY");
export const ChartToggleX = interactor("ChartToggleX", "toggleX");
export const ChartToggleY = interactor("ChartToggleY", "toggleY");
export const ChartToggleColor = interactor("ChartToggleColor", "toggleColor");
export const ChartNearestX = interactor("ChartNearestX", "nearestX");
export const ChartNearestY = interactor("ChartNearestY", "nearestY");
export const ChartRegion = interactor("ChartRegion", "region");

export interface ChartHighlightProps {
  /**
   * The selection to highlight by — vgplot spells this `by`, not `as`. Defaults to `ChartRoot`'s
   * own selection, which is the only value guaranteed to be safe; see below before overriding it.
   */
  by?: Selection | null;
  /** The channels applied to the de-emphasised marks (`opacity`, `fill`, `stroke`…). */
  [channel: string]: unknown;
}

/**
 * Dims the marks outside `by` instead of publishing a selection — it reads, it does not write.
 *
 * **`by` is not a filter.** The highlight appends `by`'s predicate to the mark's own query as an
 * extra output column, and on an aggregating mark that query has a `GROUP BY` — so a predicate
 * naming a column the plot does not group by is a DuckDB binder error. Mosaic swallows it and the
 * plot keeps its previous render, silently. Leaving `by` off is what keeps that impossible: the
 * root's own selection can only hold clauses its own interactors published, over its own columns.
 * `ChartRoot` warns in development when an explicit `by` gives that away.
 */
export const ChartHighlight = chartDescriptor<ChartHighlightProps>("ChartHighlight", (props, ctx) => {
  const { by, ...channels } = props;
  return { kind: "interactor", interactor: "highlight", options: { ...channels, by: by === undefined ? (ctx.highlight ?? ctx.as) : by } };
});

export interface ChartPanZoomProps {
  /** Restrict panning/zooming to an axis, or bind the resulting domain to a `Selection`/`Param`. */
  x?: unknown;
  y?: unknown;
  zoom?: boolean;
  panx?: boolean;
  pany?: boolean;
  [option: string]: unknown;
}

/** Pan and zoom the plot's scales. Carries no selection — it rewrites the domains in place. */
export const ChartPanZoom = chartDescriptor<ChartPanZoomProps>("ChartPanZoom", (props) => ({
  kind: "interactor",
  interactor: "panZoom",
  options: { ...props },
}));
