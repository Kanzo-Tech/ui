import { MosaicProvider, useMosaic, type MosaicContextValue } from "@kanzo-tech/mosaic/react";
import { engineOver } from "../test/engine";
import { graphOf } from "../test/graph";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Coordinator } from "@uwdata/mosaic-core";
import { ChartAxisX } from "./chart-axes.js";
import { ChartLegend } from "./chart-legend.js";
import { ChartToggleX } from "./chart-interactors.js";
import { ChartBarY } from "./chart-marks.js";
import { ChartRoot, releasePinnedTips, useChartContext, type ChartContextValue } from "./chart-root.js";

/**
 * Render smoke only. vgplot needs a live coordinator to produce an SVG, and `TokenizedPlot`
 * measures its container before building anything — under jsdom the width stays 0, so the plot is
 * never built here. The grammar itself is covered by `chart-spec.test.tsx`.
 */
const coordinator = { clear() {} } as unknown as Coordinator;

const Chart = ({ children }: { children?: React.ReactNode }) => (
  <MosaicProvider engine={engineOver(coordinator)}>
    <ChartRoot config={{ cpu: { label: "CPU" }, mem: { label: "Memory", color: "#123456" } }} relation="telemetry">
      <ChartBarY x="host" y="n" />
      <ChartAxisX tickRotate={45} />
      <ChartToggleX />
      {children}
    </ChartRoot>
  </MosaicProvider>
);

describe("ChartRoot", () => {
  it("renders the root and its plot host, and no DOM for the descriptors", () => {
    const { container } = render(<Chart />);

    const root = container.querySelector("[data-slot=chart-root]");
    expect(root).not.toBeNull();
    expect(root?.querySelector("[data-slot=chart]")).not.toBeNull();
    // Marks, axes and interactors are inert: the plot host, and — until its marks first answer, which
    // under jsdom they never do — a skeleton over it, so a slow page does not read as an empty chart.
    expect([...(root?.children ?? [])].map((child) => child.getAttribute("data-slot"))).toEqual(["chart", "skeleton"]);
  });

  it("feeds ChartLegend the root's config, with the label as the accessible channel", () => {
    render(<Chart>{<ChartLegend />}</Chart>);

    const items = screen.getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual(["CPU", "Memory"]);
    // Colour is never the only channel: the swatch is hidden from assistive tech.
    expect(items[1]?.querySelector("[aria-hidden]")).toHaveProperty("style.background", "rgb(18, 52, 86)");
  });

  it("exposes the series colour and a locale number formatter through useChartContext", () => {
    const Readout = () => {
      const chart = useChartContext();
      return <span data-testid="readout">{`${chart.color("mem")} ${chart.formatNumber(1234.5)}`}</span>;
    };
    render(<Chart>{<Readout />}</Chart>);

    expect(screen.getByTestId("readout").textContent).toBe(`#123456 ${new Intl.NumberFormat().format(1234.5)}`);
  });

  it("throws outside a ChartRoot rather than silently rendering an empty chart", () => {
    const Orphan = () => {
      useChartContext();
      return null;
    };
    expect(() => render(<Orphan />)).toThrow(/useChartContext/);
  });
});

/**
 * The page's one selection. Every root filters by it and publishes into it; the provider owns it, so
 * nobody passes one. jsdom never builds the plot, so what is pinned here is the wiring: which
 * selection and which relation.
 */
describe("ChartRoot on the page's selection", () => {
  const GRAPH = graphOf([{ type: "Person", properties: [{ name: "age", dataType: "int32" }] }]);

  function wire(node: React.ReactNode) {
    const roots: ChartContextValue[] = [];
    let mosaic!: MosaicContextValue;
    const Probe = () => {
      roots.push(useChartContext());
      return null;
    };
    const Context = () => {
      mosaic = useMosaic();
      return null;
    };
    const view = render(
      <MosaicProvider engine={engineOver(coordinator)}>
        <Context />
        {node}
        <ChartRoot relation="telemetry">
          <ChartBarY x="region" y="n" />
          <Probe />
        </ChartRoot>
      </MosaicProvider>,
    );
    return { roots, mosaic: () => mosaic, view };
  }

  it("filters by and publishes into the provider's one selection, a crossfilter", () => {
    const { roots, mosaic } = wire(null);
    expect(roots.at(-1)?.selection).toBe(mosaic().selection);
    expect(mosaic().selection.resolver.cross).toBe(true);
  });

  it("names its relation to the page: none for a table, a pattern's for a pattern of the graph", () => {
    const { roots } = wire(null);
    expect(roots.at(-1)).toMatchObject({ relation: null, table: "telemetry" });

    const typed: ChartContextValue[] = [];
    const Probe = () => {
      typed.push(useChartContext());
      return null;
    };
    render(
      <MosaicProvider engine={engineOver(coordinator)} graph={GRAPH}>
        <ChartRoot relation={[{ as: "p", type: "Person" }]}>
          <Probe />
        </ChartRoot>
      </MosaicProvider>,
    );
    expect(typed[0]?.relation).toMatchObject({ key: '[{"as":"p","type":"Person"}]', roots: [{ type: "Person", variable: "p" }] });
    // What the marks read is the graph's `match`, as it answers.
    expect(String(typed[0]?.table)).toBe('(SELECT "p", "p.age" FROM "match")');
  });
});

describe("ChartLegend", () => {
  it("still works standalone from a `series` list, on the categorical scheme", () => {
    render(<ChartLegend series={["a", "b"]} />);

    const items = screen.getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual(["a", "b"]);
    // The swatch wears the slot token rather than a resolved colour: the browser resolves it, and
    // that is what makes the legend follow the active scheme and the theme without re-rendering.
    expect(items[0]?.querySelector("[aria-hidden]")).toHaveProperty("style.background", "var(--chart-1)");
  });
});

describe("releasePinnedTips", () => {
  /** A plot's svg holding one tip, pinned or not, as Plot draws it, and the presses Plot is given. */
  function plot(pinned: boolean) {
    const host = document.createElement("div");
    host.innerHTML = `<svg><g aria-label="tip"${pinned ? "" : ' pointer-events="none"'}><g><text>x 75–80</text></g></g></svg>`;
    const presses: string[] = [];
    host.querySelector("svg")!.addEventListener("pointerdown", (event) => presses.push((event as PointerEvent).pointerType));
    return { host, presses };
  }

  it("gives Plot the press that lets a pinned tip go, as a drag over the plot begins", () => {
    const { host, presses } = plot(true);
    releasePinnedTips(host);
    expect(presses).toEqual(["mouse"]);
  });

  it("leaves a tip that is only shown, so a drag pins nothing Plot had not pinned", () => {
    const { host, presses } = plot(false);
    releasePinnedTips(host);
    expect(presses).toEqual([]);
  });

  it("presses nowhere with no tip drawn", () => {
    const host = document.createElement("div");
    host.innerHTML = '<svg><g aria-label="tip"></g></svg>';
    const presses: Event[] = [];
    host.querySelector("svg")!.addEventListener("pointerdown", (event) => presses.push(event));
    releasePinnedTips(host);
    expect(presses).toEqual([]);
  });
});
