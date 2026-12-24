import { MosaicProvider, useMosaic } from "@kanzo-tech/mosaic/react";
import type { Pattern } from "@kanzo-tech/graphar";
import { ChartHarness, DashboardHarness, FilterBarHarness, RelationPickerHarness } from "@kanzo-tech/testing";
import { dom } from "@kanzo-tech/testing/dom";
import { act, render } from "@testing-library/react";
import { clausePoint, Selection } from "@uwdata/mosaic-core";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { stubCoordinator } from "../test/coordinator";
import { engineOver } from "../test/engine";
import { graphOf, SIGHTINGS, SIGHTINGS_GRAPH } from "../test/graph";
import { ChartBarY } from "./chart-marks.js";
import { ChartRoot } from "./chart-root.js";
import { Dashboard } from "./dashboard.js";
import type { DashboardSpec } from "./dashboard-spec.js";
import { FilterBar } from "./filter-bar.js";
import { RelationPicker } from "./relation-picker.js";

/** The page's selection, which the provider owns: handed out from inside it. */
function Page({ into }: { into: (selection: Selection) => void }) {
  into(useMosaic().selection);
  return null;
}

/**
 * `@kanzo-tech/testing`'s harnesses over this package's components, in the `dom` environment —
 * Testing Library in jsdom. What they read is the ARIA a host's end-to-end suite reads too; what
 * needs a layout or a drawn plot (a brush, a pick) is held by the suite in `packages/testing/e2e`.
 */

/** Ten sightings, or four when the query has a filter. */
const sightings = () =>
  stubCoordinator((sql) => {
    const n = sql.includes("WHERE") ? 4 : 10;
    return [{ n, value: n }];
  }).coordinator;

const saltmere = () => clausePoint("region", "Saltmere", { source: { reset() {} } });

describe("FilterBarHarness", () => {
  it("reads the readout once it has counted, and a clause as a chip it removes by its field", async () => {
    const env = dom();
    let crossfilter!: Selection;
    render(
      <MosaicProvider engine={engineOver(sightings())} graph={SIGHTINGS_GRAPH}>
        <Page into={(s) => (crossfilter = s)} />
        <FilterBar rowNoun="sightings" relation="sightings" />
      </MosaicProvider>,
    );
    const bar = await env.getHarness(FilterBarHarness);
    expect(await bar.readout()).toBe("10 sightings");
    // The page's one count, first in the row: dc.js's dataCount, before the chips it counts for.
    expect(document.querySelector("[data-slot=filter-bar]")?.firstElementChild?.getAttribute("data-slot")).toBe("filter-bar-readout");

    act(() => crossfilter.update(saltmere()));
    await expect.poll(() => bar.readout()).toBe("4 of 10 sightings");
    expect(await bar.chips()).toEqual(["region Saltmere"]);

    await bar.remove("region");
    expect(await bar.chips()).toEqual([]);
    expect(crossfilter.clauses).toHaveLength(0);
  });

  it("reads a dashboard's filter as column: value, and opens its control by the column", async () => {
    const env = dom();
    const spec: DashboardSpec = { filters: [{ field: "s.bounty" }], tiles: [] };
    render(
      <MosaicProvider engine={engineOver(sightings())} graph={SIGHTINGS_GRAPH}>
        <FilterBar />
        <Dashboard relation={SIGHTINGS} value={spec} />
      </MosaicProvider>,
    );
    const bar = await env.getHarness(FilterBarHarness);
    await expect.poll(() => bar.chips()).toEqual(["s.bounty: Any"]);
    await bar.open("s.bounty");
  });
});

describe("DashboardHarness", () => {
  it("settles once the fields are read and no tile is loading, then finds a tile by its title", async () => {
    const env = dom(document.body, { timeout: 1_000 });
    const spec: DashboardSpec = {
      filters: [],
      tiles: [
        { id: "n", kind: "stat", title: "Sightings", measure: { op: "count" } },
        { id: "b", kind: "stat", title: "Bounty paid", measure: { op: "sum", field: "s.bounty" } },
      ],
    };
    render(
      <MosaicProvider engine={engineOver(sightings())} graph={SIGHTINGS_GRAPH}>
        <Dashboard relation={SIGHTINGS} value={spec} />
      </MosaicProvider>,
    );
    const dashboard = await env.getHarness(DashboardHarness);
    await dashboard.settled();
    expect(await (await dashboard.tile("Bounty paid")).text()).toMatch(/^Bounty paid/);
    await expect(dashboard.tile("Sightings by hour")).rejects.toThrow(/no article holding text "Sightings by hour"/);
  });
});

describe("ChartHarness", () => {
  it("finds a chart as a figure by its title, and busy until it has drawn", async () => {
    const env = dom();
    const { unmount } = render(
      <MosaicProvider engine={engineOver(sightings())} graph={SIGHTINGS_GRAPH}>
        <ChartRoot aria-label="Count by region" relation="sightings">
          <ChartBarY x="region" y="n" />
        </ChartRoot>
      </MosaicProvider>,
    );
    const chart = await env.getHarness(ChartHarness.with({ title: "Count by region" }));
    expect(await chart.title()).toBe("Count by region");
    // jsdom lays nothing out, so the chart never measures a width to draw at: busy is the truth.
    expect(await chart.busy()).toBe(true);
    unmount();
  });

  it("reads where a value falls from the scale Plot puts on its own output, with no chart registered anywhere", async () => {
    const env = dom();
    document.body.innerHTML = '<div role="figure" aria-label="Count by lon"><div class="plot"><svg></svg></div></div>';
    const svg = document.querySelector("svg")!;
    Object.assign(svg, { scale: () => ({ apply: (value: number) => value * 2 }) });
    svg.getBoundingClientRect = () => ({ x: 10, y: 0, width: 100, height: 50 }) as DOMRect;
    const chart = await env.getHarness(ChartHarness.with({ title: "Count by lon" }));
    await expect(chart.settled()).resolves.toBeUndefined();
  });
});

describe("RelationPickerHarness", () => {
  // Ark's select scrolls its content to the top on open, and jsdom has no `scrollTo`.
  if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};
  const graph = graphOf(
    ["Place", "Comment", "Person"].map((type) => ({ type, count: 10 })),
    [
      { srcType: "Place", edgeType: "isPartOf", dstType: "Place", count: 9 },
      { srcType: "Comment", edgeType: "isLocatedIn", dstType: "Place", count: 100 },
      { srcType: "Person", edgeType: "isLocatedIn", dstType: "Place", count: 10 },
    ],
  );
  function Picked() {
    const [value, setValue] = useState<Pattern>([{ as: "person", type: "Person" }]);
    return <RelationPicker graph={graph} onValueChange={setValue} value={value} />;
  }

  it("picks a root and hops by sentence, by step or by label, and removes any", async () => {
    const env = dom();
    render(<Picked />);
    const picker = await env.getHarness(RelationPickerHarness);
    await picker.pick("Place");
    expect(await picker.root()).toBe("Place");
    await picker.add("<isLocatedIn<Comment");
    expect(await picker.path()).toEqual(["Comment isLocatedIn → this Place"]);
    await picker.remove("Comment isLocatedIn → this Place");
    // A self-edge's label names two hops, so it takes the step; a unique label is enough.
    await expect(picker.add("isPartOf")).rejects.toThrow(/names 2 hops/);
    await picker.add(">isPartOf>Place");
    await picker.add("Person isLocatedIn → this Place");
    expect(await picker.path()).toEqual(["isPartOf → Place", "Person isLocatedIn → this Place"]);
    await picker.remove("isPartOf → Place");
    expect(await picker.path()).toEqual([]);
  });
});
