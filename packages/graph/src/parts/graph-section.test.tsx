import { Page } from "../../test/page";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { KanzoThemeProvider, PreferencesSections, usePref } from "@kanzo-tech/ui";
import { describe, expect, it } from "vitest";
import { attach, settle, type Attached } from "../../test/corpus";
import { GraphRoot } from "./graph-root";
import { useGraphPrefs } from "../react/use-graph-prefs";
import { GRAPH_SECTION } from "../section";

/**
 * The graph's settings as its section, drawn by `@kanzo-tech/ui`'s generic renderer, with the root
 * as the section's owner: which columns each choice offers, which preference is drawn when, and the
 * pictures. What it cannot prove is the picture a binding draws — `store.test.ts` has the positions,
 * and `render/placement.test.ts` the orientation.
 */
const SECTIONS = [GRAPH_SECTION];

/** What a `<Pref>` beneath the root reads — the options the root answered for one column. */
function Columns({ name, into }: { name: "graph.x-by" | "graph.cluster-by" | "graph.time-by"; into: { options?: unknown } }) {
  into.options = usePref(name)?.options;
  return null;
}

function Workspace({
  corpus,
  into = {},
  column = "graph.x-by",
}: {
  corpus: Pick<Attached, "engine"> & { graph: Attached["graph"] | null };
  into?: { options?: unknown };
  column?: "graph.x-by" | "graph.time-by";
}) {
  const { look, sim, placement } = useGraphPrefs();
  return (
    <Page corpus={corpus}>
      <GraphRoot look={look} sim={sim} {...placement}>
        <PreferencesSections namespace="graph" />
        <Columns into={into} name={column} />
      </GraphRoot>
    </Page>
  );
}

function page(corpus: Pick<Attached, "engine"> & { graph: Attached["graph"] | null }, into?: { options?: unknown }, column?: "graph.x-by" | "graph.time-by") {
  return (
    <KanzoThemeProvider sections={SECTIONS} storage={null}>
      <Workspace column={column} corpus={corpus} into={into} />
    </KanzoThemeProvider>
  );
}

const mount = (...args: Parameters<typeof page>) => render(page(...args));


const FORCES = ["Gravity", "Repulsion", "Link spring", "Link distance", "Friction"];
const sliders = () => [...document.querySelectorAll("[data-slot=slider-label]")].map((label) => label.textContent);


describe("the graph's settings, as its section", () => {
  it("starts at Force, with its five forces, the label's and the timeline's columns the only ones to choose, and no cluster pull", async () => {
    const corpus = await attach();
    mount(corpus);
    await act(() => settle(corpus));
    expect((screen.getByRole("radio", { name: "Force" }) as HTMLInputElement).checked).toBe(true);
    expect(document.querySelectorAll("[data-slot=select-trigger]")).toHaveLength(2);
    expect(screen.queryByText("Cluster pull")).toBeNull();
    expect(sliders()).toEqual(FORCES);
  });

  it("offers the five forces under Force alone: Map has none, Clustered only its pull", async () => {
    const corpus = await attach();
    mount(corpus);
    await act(() => settle(corpus));
    const user = userEvent.setup();
    await user.click(screen.getByRole("radio", { name: "Map" }));
    expect(sliders()).toEqual([]);
    await user.click(screen.getByRole("radio", { name: "Clustered" }));
    expect(sliders()).toEqual(["Cluster pull"]);
    const pull = [...document.querySelectorAll("[data-slot=slider]")].find((s) => s.textContent?.includes("Cluster pull"));
    const ends = [...(pull?.querySelectorAll("[data-slot=slider-marker]") ?? [])].map((m) => m.textContent);
    expect(ends).toEqual(["Links decide", "Tight groups"]);
  });

  it("draws each listed choice as words, with no picture, and says what the chosen option does", async () => {
    const corpus = await attach();
    mount(corpus);
    await act(() => settle(corpus));
    for (const group of ["Point size", "Labels", "Edges", "Placement"]) {
      const set = screen.getByRole("radiogroup", { name: group });
      expect(set.querySelector("svg"), group).toBeNull();
    }
    await userEvent.setup().click(screen.getByRole("radio", { name: "Map" }));
    expect(screen.getByText("Placed by two numeric columns.")).toBeTruthy();
  });

  it("offers the corpus's numeric fields to the map, from the root that attached it", async () => {
    const corpus = await attach();
    const into: { options?: unknown } = {};
    mount(corpus, into);
    await act(() => settle(corpus));
    expect(into.options).toEqual(["born", "lat", "lon", "score", "team"].map((value) => ({ value, label: value })));
    await userEvent.setup().click(screen.getByRole("radio", { name: "Map" }));
    expect(document.querySelectorAll("[data-slot=select-trigger]")).toHaveLength(4);
  });

  it("offers the timeline the graph's temporal fields, by the type the graph states", async () => {
    // `opened` is a GraphAr `date`. `born` was written as an `int32`, not as the user-defined
    // `year`: the graph says it is a number, and a number is not offered.
    const corpus = await attach();
    const into: { options?: unknown } = {};
    mount(corpus, into, "graph.time-by");
    await act(() => settle(corpus));
    expect(into.options).toEqual([{ value: "opened", label: "opened" }]);
  });

  it("pulls clusters only under Clustered, and offers Additive links only while edges are drawn", async () => {
    const corpus = await attach();
    mount(corpus);
    await act(() => settle(corpus));
    const user = userEvent.setup();
    await user.click(screen.getByRole("radio", { name: "Clustered" }));
    expect(screen.getByText("Cluster pull")).toBeTruthy();
    expect(document.querySelectorAll("[data-slot=select-trigger]")).toHaveLength(3);
    expect(screen.getByText("Additive links")).toBeTruthy();
    await user.click(within(screen.getByRole("radiogroup", { name: "Edges" })).getByRole("radio", { name: "None" }));
    expect(screen.queryByText("Additive links")).toBeNull();
  });

  it("answers no columns before a graph is attached, so no column is offered", async () => {
    const corpus = await attach();
    const into: { options?: unknown } = {};
    mount({ ...corpus, graph: null }, into);
    expect(into.options).toBeNull();
  });
});
