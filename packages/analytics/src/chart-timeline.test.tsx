import { MosaicProvider } from "@kanzo-tech/mosaic/react";
import { engineOver } from "../test/engine";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Coordinator } from "@uwdata/mosaic-core";
import { binSpec } from "@uwdata/mosaic-sql";
import { BINS, ChartTimeline, closedWindow, edgesOf, rangeOf, readWindow, spansAll, stepMs, stickWindow, tickLabel } from "./chart-timeline.js";

/** Pixels are years here: an axis of 0 – 600 drawn as 60 bars of 10, the brushed mark's data. */
const scale = { apply: (v: unknown) => Number(v), type: "linear" };
const x1 = Array.from({ length: 60 }, (_, i) => i * 10);
const mark = { data: { columns: { x1, x2: x1.map((x) => x + 10) } } };
const brushed = (value?: readonly number[]) => ({ value, scale, mark });

describe("rangeOf", () => {
  it("reads a brushed range as the edges it spans, in axis order — the frames play shows", () => {
    expect(rangeOf(brushed([100, 200]))).toMatchObject({ from: 10, to: 20 });
    expect(rangeOf(brushed([200, 100]))).toMatchObject({ from: 10, to: 20 });
  });

  it("has nothing to play without a range, so Play never sweeps a range nobody chose", () => {
    expect(rangeOf(brushed(undefined))).toBeNull();
    expect(rangeOf({ scale, mark: { data: null }, value: [100, 200] })).toBeNull();
  });
});

describe("BINS", () => {
  it("never bins a year finer than one, so a window over fourteen years is whole years", () => {
    const { min, max, steps } = binSpec(2013, 2026, BINS);
    expect([min, max, steps]).toEqual([2013, 2026, 13]);
    // Without the floor sixty bars would be a fifth of a year each: the chip read `2012.9 – 2016.6`.
    expect(binSpec(2013, 2026, { steps: BINS.steps }).steps).toBeGreaterThan(13);
  });
});

describe("stepMs", () => {
  it("is 50 ms a bar on 60 bars or more, and slower on fewer, so a sweep takes as long", () => {
    expect(stepMs(60, false)).toBe(50);
    expect(stepMs(120, false)).toBe(50);
    expect(stepMs(10, false)).toBe(300);
  });

  it("is 500 ms at least under prefers-reduced-motion", () => {
    expect(stepMs(60, true)).toBe(500);
    expect(stepMs(2, true)).toBe(1500);
  });
});

describe("stickWindow", () => {
  it("sticks a brushed window to the nearest edges of the bars", () => {
    expect(stickWindow(brushed(), [103, 197])).toEqual([100, 200]);
    expect(stickWindow(brushed(), [197, 103])).toEqual([100, 200]);
  });

  it("keeps a window at least one bar wide, inside the axis", () => {
    expect(stickWindow(brushed(), [104, 106])).toEqual([100, 110]);
    expect(stickWindow(brushed(), [598, 600])).toEqual([590, 600]);
  });

  it("has nothing to stick to before the bars are drawn", () => {
    expect(stickWindow({ scale, mark: { data: null } }, [10, 20])).toBeNull();
  });
});

describe("spansAll", () => {
  it("is a window from the first bar's edge to the last's, which filters nothing and is cleared", () => {
    expect(spansAll(brushed(), [0, 600])).toBe(true);
    expect(spansAll(brushed(), [600, 0])).toBe(true);
    // A brush dragged to both ends sticks to them.
    expect(spansAll(brushed(), stickWindow(brushed(), [-3, 604])!)).toBe(true);
  });

  it("is no window short of either end, which stays and can be played", () => {
    expect(spansAll(brushed(), [10, 600])).toBe(false);
    expect(spansAll(brushed(), [0, 590])).toBe(false);
  });

  it("is never true before the bars are drawn", () => {
    expect(spansAll({ scale, mark: { data: null } }, [0, 600])).toBe(false);
  });
});

describe("edgesOf", () => {
  it("reads a time axis's edges as dates, for the clause to compare with a date column", () => {
    const day = Date.UTC(2010, 0, 1);
    const edges = edgesOf({ scale: { apply: Number, type: "utc" }, mark: { data: { columns: { x1: [day], x2: [day + 864e5] } } } });
    expect(edges).toEqual([new Date(day), new Date(day + 864e5)]);
  });
});

describe("readWindow", () => {
  it("reads a year as its integer and a date as a day, the window as its clause holds it", () => {
    expect(readWindow([1949.6, 1960.2])).toBe("1950 – 1960");
    // Up to the edge 2011-01-01 is up to the last day before it.
    expect(readWindow([new Date(Date.UTC(2010, 1, 14)), new Date(Date.UTC(2011, 0, 1))], "en-US")).toBe("Feb 14, 2010 – Dec 31, 2010");
  });
});

describe("closedWindow", () => {
  /** Fourteen yearly bars, 2013 to 2026, their edges as the bin's arithmetic gives them. */
  const years = Array.from({ length: 14 }, (_, i) => 2013 + i);
  const bars = { scale: { apply: Number, type: "linear" }, mark: { data: { columns: { x1: years.map((y) => y - 1e-13), x2: years.map((y) => y + 1 - 1e-13) } } } };

  it("holds the bars a window spans and nothing past the last, for the filter, play's frames and the label alike", () => {
    expect(edgesOf(bars)).toEqual([...years, 2027]);
    const span = rangeOf({ ...bars, value: [2013, 2017] })!;
    // Every frame of play: from the first edge to edge `at`, the last one the range's end.
    const frames = Array.from({ length: span.to - span.from }, (_, i) => [span.edges[span.from], span.edges[span.from + 1 + i]] as const);
    expect(frames.map((f) => closedWindow(f))).toEqual([
      [2013, 2013],
      [2013, 2014],
      [2013, 2015],
      [2013, 2016],
    ]);
    expect(frames.map((f) => readWindow(f))).toEqual(["2013 – 2013", "2013 – 2014", "2013 – 2015", "2013 – 2016"]);
    // Play ends where the brushed window does: the same clause, not one bar past it.
    expect(closedWindow(frames.at(-1)!)).toEqual(closedWindow([2013, 2017]));
  });

  it("leaves a drag in progress as it is, and holds a time to the millisecond before its edge", () => {
    expect(closedWindow([2013.4, 2015.7])).toEqual([2013.4, 2015.7]);
    const edge = new Date(Date.UTC(2020, 0, 1));
    expect(closedWindow([new Date(0), edge])[1]).toEqual(new Date(+edge - 1));
  });
});

describe("tickLabel", () => {
  it("reads a year as its integer, never with a thousands separator", () => {
    expect(tickLabel(1900)).toBe("1900");
  });

  it("reads a date by the coarsest unit it starts", () => {
    expect(tickLabel(new Date(Date.UTC(2010, 0, 1)))).toBe("2010");
    expect(tickLabel(new Date(Date.UTC(2010, 5, 1)))).toMatch(/2010/);
  });
});

describe("ChartTimeline", () => {
  const coordinator = { clear() {} } as unknown as Coordinator;

  it("reserves the band's height and draws nothing in it — no Play, no ticks — until the bars are drawn", () => {
    render(
      <MosaicProvider engine={engineOver(coordinator)}>
        <ChartTimeline field="year" relation="awards" title="Awards by year" />
      </MosaicProvider>,
    );
    const figure = screen.getByRole("figure", { name: "Awards by year" });
    expect(figure.style.minHeight).toBe("44px");
    // Hidden, and Play absent from the accessibility tree, until the plot has drawn its bars.
    expect(figure.hasAttribute("data-drawn")).toBe(false);
    expect(figure.className).toMatch(/\bopacity-0\b/);
    expect(figure.className).toMatch(/\bdata-drawn:opacity-100\b/);
    expect(figure.className).toMatch(/\bmotion-safe:transition-opacity\b/);
    expect(screen.queryByRole("button", { name: /^(Play|Pause) time$/ })).toBeNull();
    expect(figure.querySelector("svg")).toBeNull();
  });

  it("draws no play button when it is not playable", () => {
    render(
      <MosaicProvider engine={engineOver(coordinator)}>
        <ChartTimeline field="year" playable={false} relation="awards" title="Awards by year" />
      </MosaicProvider>,
    );
    expect(screen.queryByRole("button", { name: "Play time" })).toBeNull();
  });
});
