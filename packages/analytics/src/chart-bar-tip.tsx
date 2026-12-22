"use client";

import { type ExprValue, type TableExpr, Query, type Relation } from "@kanzo-tech/mosaic";
import { useRef, useState } from "react";
import type React from "react";
import { chartTableKey } from "./chart-spec.js";
import { useChartQuery } from "./use-chart-query.js";

/**
 * The bar under a pointer, from the centres of the bars' labels down the band axis: the nearest
 * one, if the pointer is within half a step of it. `null` off the bars. Exported for its test.
 */
export function barAt(y: number, centres: readonly number[]): number | null {
  if (centres.length === 0) return null;
  const step = centres.length > 1 ? Math.abs(centres[1]! - centres[0]!) : 24;
  let best = -1;
  let distance = Infinity;
  centres.forEach((centre, i) => {
    const d = Math.abs(centre - y);
    if (d < distance) [best, distance] = [i, d];
  });
  return distance <= step / 2 ? best : null;
}

/** Where the box sits from the pointer, in px. */
const OFFSET = 12;

/**
 * Where the box goes in the chart's frame: beside the pointer on the side with more room, so it
 * stays inside a frame the card or its panel clips. Exported for its test.
 */
export function tipPlace(at: { x: number; y: number; width: number; height: number }): React.CSSProperties {
  const { x, y, width, height } = at;
  return {
    ...(x <= width / 2 ? { left: x + OFFSET } : { right: width - x + OFFSET }),
    ...(y <= height / 2 ? { top: y + OFFSET } : { bottom: height - y + OFFSET }),
  };
}

const twoDecimals = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 2 });

export interface ChartBarTipProps {
  /** What the bars read, narrowed by the tile. */
  table: TableExpr;
  /** The relation the page knows the chart by, for the page's filter. */
  reading: Relation | null;
  /** The band field: one bar per value. */
  field: string;
  /** What each bar measures. */
  measure: ExprValue;
  /** The bars' values, in the order the band axis draws them. */
  bars: readonly string[];
  /** How the box writes a bar's value; as the axis does. Unset, up to two decimals. */
  format?: (value: number) => string;
  /** Past this height in px, the chart scrolls inside the box, and the hover box stays outside it. */
  maxHeight?: number;
  children: React.ReactNode;
}

/**
 * **A bar's full label and exact value, on hover** — a box of our own over a bar chart. Plot's `tip`
 * would do it, but it catches the click a bar chart filters with (`ChartToggleY`), so it is not used
 * here: this box takes no pointer events, and the click goes through to the bar. The bar under the
 * pointer is read off the band axis's labels, the value off the page's filter.
 */
export function ChartBarTip({ table, reading, field, measure, bars, format, maxHeight, children }: ChartBarTipProps) {
  const box = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ bar: number; x: number; y: number; width: number; height: number } | null>(null);
  const { rows } = useChartQuery({
    relation: reading,
    deps: [chartTableKey(table), field, String(measure)],
    query: (filter) => Query.from(table).select({ key: field, value: measure }).where(filter).groupby(field),
  });
  const values = new Map((rows ?? []).map((row) => [String(row.key), Number(row.value)]));

  const move = (event: React.PointerEvent<HTMLDivElement>) => {
    const host = box.current;
    if (!host) return;
    const labels = host.querySelectorAll('[aria-label="y-axis tick label"] text');
    const centres = [...labels].map((label) => {
      const r = label.getBoundingClientRect();
      return r.top + r.height / 2;
    });
    const bar = labels.length === bars.length ? barAt(event.clientY, centres) : null;
    const frame = host.getBoundingClientRect();
    setHover(bar === null ? null : { bar, x: event.clientX - frame.left, y: event.clientY - frame.top, width: frame.width, height: frame.height });
  };

  const label = hover ? bars[hover.bar] : undefined;
  const value = label === undefined ? undefined : values.get(label);
  return (
    <div className="relative" onPointerLeave={() => setHover(null)} onPointerMove={move} ref={box}>
      <div className={maxHeight === undefined ? undefined : "overflow-y-auto"} data-slot="chart-bar-scroll" style={{ maxHeight }}>
        {children}
      </div>
      {hover && label !== undefined ? (
        <div
          className="pointer-events-none absolute z-10 max-w-64 rounded-md border bg-popover px-2 py-1 text-popover-foreground text-xs shadow-md"
          data-slot="chart-bar-tip"
          role="tooltip"
          style={tipPlace(hover)}
        >
          <div className="break-words font-medium">{label}</div>
          <div className="text-muted-foreground tabular-nums">
            {value === undefined || Number.isNaN(value) ? "—" : (format ?? twoDecimals)(value)}
          </div>
        </div>
      ) : null}
    </div>
  );
}
