import { Page, pageSelection, type PageSelection } from "../../test/page";
import { clauseInterval } from "@kanzo-tech/mosaic";
import { LocaleProvider } from "@kanzo-tech/ui";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { attach, refusal, settle, type Attached } from "../../test/corpus";
import { GraphRoot } from "./graph-root";
import { useGraphContext } from "../react/use-graph-context";
import { internalsOf, type GraphApi } from "../react/use-graph";
import { usePick } from "../react/use-pick";
import { GraphCanvas } from "./graph-canvas";
import { GraphCounts } from "./graph-counts";
import { GraphInspector } from "./graph-inspector";
import { GraphLegend } from "./graph-legend";
import { GraphSearch } from "./graph-search";
import { GraphStatus } from "./graph-status";
import { GraphToolbar } from "./graph-toolbar";
import { useOverlays } from "./overlays";
import type { LabelLevel } from "../core/types";

vi.mock("./overlays", async (actual) => {
  const module = await actual<typeof import("./overlays")>();
  return { ...module, useOverlays: vi.fn(module.useOverlays) };
});

/**
 * The parts over a root with no renderer — jsdom has no WebGL — which is enough to see what each
 * reads off the context, what it draws, and which command it calls.
 */

function Hold({ into }: { into: { api: GraphApi | null } }) {
  into.api = useGraphContext();
  return null;
}

/** The root's two source props, for an attached corpus. */
const ready = (corpus: Attached) => act(() => settle(corpus));

describe("GraphLegend", () => {
  it("draws the domain before the graph has loaded, named by the root", async () => {
    const corpus = await attach();
    render(
      <Page corpus={corpus}>
        <GraphRoot categories={{ 0: "Amber", 3: "Salt" }} fill="team">
          <GraphLegend />
        </GraphRoot>
      </Page>,
    );
    expect(screen.getAllByRole("listitem").map((row) => row.textContent)).toEqual(["Amber", "Salt"]);
  });

  it("draws the vertex types when nothing is bound, a key with no count", async () => {
    const corpus = await attach();
    render(
      <Page corpus={corpus}>
        <GraphRoot>
          <GraphLegend />
        </GraphRoot>
      </Page>,
    );
    await ready(corpus);
    expect(screen.getAllByRole("listitem").map((row) => row.textContent)).toEqual(["Person", "Place", "Tag"]);
  });

  it("keys the categories under the page's filter, and leaves the count to the FilterBar readout", async () => {
    const corpus = await attach();
    const crossfilter = pageSelection();
    render(
      <Page corpus={corpus} selection={crossfilter}>
        <GraphRoot>
          <GraphLegend />
        </GraphRoot>
      </Page>,
    );
    await ready(corpus);
    await act(async () => {
      crossfilter.update(clauseInterval("score", [2, 5], { source: { reset() {} } }));
      await settle(corpus);
    });
    expect(screen.getAllByRole("listitem").map((row) => row.textContent)).toEqual(["Person", "Place", "Tag"]);
  });

  it("keeps a type with no position apart, under No position", async () => {
    const corpus = await attach();
    render(
      <Page corpus={corpus}>
        <GraphRoot x="lon" y="lat">
          <GraphLegend />
        </GraphRoot>
      </Page>,
    );
    await ready(corpus);
    expect(screen.getAllByRole("listitem").map((row) => row.textContent)).toEqual(["Person", "Place", "Tag"]);
    expect(screen.getByRole("list", { name: "No position" }).textContent).toBe("Tag");
    expect(screen.queryByText("No edges have both ends on the map.")).toBeNull();
  });

  it("keeps a type with no position apart under the page's filter too", async () => {
    const corpus = await attach();
    const crossfilter = pageSelection();
    render(
      <Page corpus={corpus} selection={crossfilter}>
        <GraphRoot x="lon" y="lat">
          <GraphLegend />
        </GraphRoot>
      </Page>,
    );
    await ready(corpus);
    await act(async () => {
      crossfilter.update(clauseInterval("score", [2, 5], { source: { reset() {} } }));
      await settle(corpus);
    });
    expect(screen.getAllByRole("listitem").map((row) => row.textContent)).toEqual(["Person", "Place", "Tag"]);
  });

  it("says so when no edge has both ends on the map", async () => {
    const corpus = await attach();
    // The relation the graph names for Person, replaced by one with no `lat`.
    const person = corpus.graph.vertexTypes.find((t) => t.type === "Person")!.table;
    const written = person.replace(/"[^"]*"$/, '"written"');
    await corpus.coordinator.exec(
      `ALTER VIEW ${person} RENAME TO written;
       CREATE VIEW ${person} AS SELECT * REPLACE (NULL::DOUBLE AS lat) FROM ${written};`,
    );
    render(
      <Page corpus={corpus}>
        <GraphRoot x="lon" y="lat">
          <GraphLegend />
        </GraphRoot>
      </Page>,
    );
    await ready(corpus);
    expect(screen.getAllByRole("listitem").map((row) => row.textContent)).toEqual(["Place", "Person", "Tag"]);
    expect(screen.getByText("No edges have both ends on the map.")).toBeTruthy();
  });

  it("draws nothing when colour is a constant and nothing carries a category", async () => {
    const corpus = await attach();
    const { container } = render(
      <Page corpus={corpus}>
        <GraphRoot fill="var(--foreground)">
          <GraphLegend />
        </GraphRoot>
      </Page>,
    );
    expect(container.innerHTML).toBe("");
  });
});

describe("GraphCounts", () => {
  const counts = () => document.querySelector('[data-slot="graph-counts"]');

  it("says what it does not know yet as a dash, and is busy while it loads", async () => {
    const corpus = await attach();
    render(
      <Page corpus={corpus}>
        <GraphRoot>
          <GraphCounts />
        </GraphRoot>
      </Page>,
    );
    // The nodes are the Graph's counts, known before anything is read; the edges are not.
    expect(counts()?.textContent).toBe("20 nodes · — edges");
    expect(counts()?.getAttribute("aria-busy")).toBe("true");
  });

  it("counts the corpus with no filter, and the edges whose two ends are drawn", async () => {
    const corpus = await attach();
    render(
      <Page corpus={corpus}>
        <GraphRoot>
          <GraphCounts />
        </GraphRoot>
      </Page>,
    );
    await ready(corpus);
    expect(counts()?.textContent).toBe("20 nodes · 20 edges");
  });

  it("says how many of the corpus the map places, and how many edges it draws of all of them", async () => {
    const corpus = await attach();
    render(
      <Page corpus={corpus}>
        <GraphRoot x="lon" y="lat">
          <GraphCounts />
        </GraphRoot>
      </Page>,
    );
    await ready(corpus);
    // Bound to lon/lat, Tag has no position: it is hidden, not greyed, so the verb is "placed".
    expect(counts()?.textContent).toBe("16 of 20 nodes placed · 19 of 20 edges");
    expect(screen.getByText("placed").getAttribute("title")).toBe("On the map: vertices with a value in lon and lat. The rest have no position.");
  });

  it("says what the map places and what it draws under the page's filter, and not what matches", async () => {
    const corpus = await attach();
    const crossfilter = pageSelection();
    render(
      <Page corpus={corpus} selection={crossfilter}>
        <GraphRoot x="lon" y="lat">
          <GraphCounts />
        </GraphRoot>
      </Page>,
    );
    await ready(corpus);
    await act(async () => {
      crossfilter.update(clauseInterval("score", [2, 5], { source: { reset() {} } }));
      await settle(corpus);
    });
    // Kept are Person 1–4 — Place and Tag have no `score`, so the clause keeps none of them — and
    // the edges whose ends are both kept and placed are knows 1→2, 2→3, 3→4 (design/crossfilter).
    expect(counts()?.textContent).toBe("16 of 20 nodes placed · 3 of 20 edges");
  });

  it("leaves what the page's filter keeps to the FilterBar readout, and says what it draws of every edge", async () => {
    const corpus = await attach();
    const crossfilter = pageSelection();
    render(
      <Page corpus={corpus} selection={crossfilter}>
        <GraphRoot>
          <GraphCounts />
        </GraphRoot>
      </Page>,
    );
    await ready(corpus);
    await act(async () => {
      crossfilter.update(clauseInterval("score", [2, 5], { source: { reset() {} } }));
      await settle(corpus);
    });
    // Person 1–4 by score; Place and Tag have no `score`, so the clause keeps none of them.
    // Of every edge, so a filter keeping one end of each reads as 0 of 20 rather than a graph with none.
    expect(counts()?.textContent).toBe("20 nodes · 3 of 20 edges");
  });
});

describe("GraphStatus", () => {
  async function status() {
    const corpus = await attach();
    const held: { api: GraphApi | null } = { api: null };
    const onFailure = vi.fn();
    render(
      <Page corpus={corpus} onFailure={onFailure}>
        <GraphRoot>
          <GraphStatus />
          <Hold into={held} />
        </GraphRoot>
      </Page>,
    );
    const badge = () => document.querySelector('[data-slot="graph-status"]');
    return { corpus, held, badge };
  }
  const word = () => document.querySelector('[data-slot="graph-status"] [aria-live="polite"]');

  it("says Loading, busy, until the graph is read and drawn", async () => {
    const { badge } = await status();
    expect(badge()?.textContent).toBe("Loading");
    expect(badge()?.getAttribute("aria-busy")).toBe("true");
  });

  it("says Laying out with how far over a drawn graph, the percentage outside the live word, then Ready", async () => {
    const { corpus, held, badge } = await status();
    await ready(corpus);
    if (!held.api) throw new Error("no api");
    const { store } = internalsOf(held.api);
    act(() => store.reportDrawn(store.getSnapshot()));
    expect(badge()?.textContent).toBe("Ready");
    expect(badge()?.getAttribute("aria-busy")).toBeNull();
    act(() => store.report("running"));
    act(() => store.reportProgress(0.42));
    expect(badge()?.textContent).toBe("Laying out42%");
    expect(word()?.textContent).toBe("Laying out");
    expect(badge()?.getAttribute("aria-busy")).toBe("true");
    act(() => store.report("settled"));
    expect(badge()?.textContent).toBe("Ready");
  });

  it("says Failed when the canvas cannot draw", async () => {
    const { corpus, held, badge } = await status();
    await ready(corpus);
    if (!held.api) throw new Error("no api");
    act(() => internalsOf(held.api as GraphApi).store.unrenderable(new Error("no device")));
    expect(word()?.textContent).toBe("Failed");
    expect(badge()?.getAttribute("aria-busy")).toBeNull();
  });
});

describe("GraphToolbar", () => {
  async function toolbar(crossfilter?: PageSelection, placed: { x?: string; y?: string } = {}) {
    const corpus = await attach();
    const held: { api: GraphApi | null } = { api: null };
    render(
      <Page corpus={corpus} selection={crossfilter}>
        <GraphRoot {...placed}>
          <GraphToolbar />
          <GraphCounts />
          <Hold into={held} />
        </GraphRoot>
      </Page>,
    );
    await ready(corpus);
    return { corpus, held };
  }

  it("arms a tool and disarms it, through the root's state", async () => {
    await toolbar();
    const lasso = screen.getByRole("button", { name: "Lasso" });
    fireEvent.click(lasso);
    expect(lasso.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(lasso);
    expect(lasso.getAttribute("aria-pressed")).toBe("false");
  });

  it("carries no count, and names the one Frame for what it frames", async () => {
    const { held } = await toolbar();
    expect(screen.getByRole("button", { name: "Frame everything" })).toBeTruthy();
    act(() => internalsOf(held.api!).store.select([1, 2], "lasso", "Two"));
    // The figure is GraphCounts', once: an unlabelled box beside the tools repeated it.
    expect(document.querySelector("[data-slot=graph-toolbar]")?.textContent).not.toMatch(/\d/);
    expect(screen.getByRole("group", { name: "Camera" }).querySelector('[aria-label="Frame what the filters keep"]')).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Clear the selection" })).toBeNull();
    act(() => held.api!.clear());
    expect(screen.getByRole("button", { name: "Frame everything" })).toBeTruthy();
  });

  it("frames what the filters keep, and GraphCounts says how many other filters hide", async () => {
    const crossfilter = pageSelection();
    const { corpus, held } = await toolbar(crossfilter);
    await act(async () => {
      crossfilter.update(clauseInterval("score", [2, 5], { source: { reset() {} } }));
      await settle(corpus);
    });
    const counts = () => document.querySelector("[data-slot=graph-counts]")?.textContent ?? "";
    expect(counts()).toMatch(/^20 nodes · /);
    expect(screen.getByRole("button", { name: "Frame what the filters keep" })).toBeTruthy();
    // Person 0 scores 1, so the filter hides one of the three the canvas holds.
    act(() => internalsOf(held.api!).store.select([0, 1, 2], "lasso", "Three"));
    expect(counts()).toMatch(/^20 nodes · 1 hidden by other filters · /);
    act(() => held.api!.clear());
    expect(counts()).not.toContain("hidden");
  });

  it("offers to run the layout without a simulate prop", async () => {
    await toolbar();
    const layout = screen.getByRole("group", { name: "Layout" });
    expect(layout.querySelector('[aria-label="Run the layout"]')).toBeTruthy();
  });

  it("offers no layout while the data places the points, and offers it again when an axis is unbound", async () => {
    const { corpus, held } = await toolbar(undefined, { x: "lon", y: "lat" });
    const transport = () => [...screen.getByRole("group", { name: "Layout" }).querySelectorAll("button")];
    expect(transport().map((button) => button.hasAttribute("disabled"))).toEqual([true, true]);
    const { store } = internalsOf(held.api!);
    act(() => store.setOptions({ ...store.getOptions(), y: undefined }));
    await ready(corpus);
    expect(transport().map((button) => button.hasAttribute("disabled"))).toEqual([false, false]);
  });
});

/** The SQL of `Graph.vertex`: one row of a type, by its index. */
const VERTEX_READ = /^SELECT \* FROM .+ WHERE "[^"]+" = \d+$/;

/** The SQL of `readTitles`: one type's titles, by their global ids. */
const TITLE_READ = /AS "title" FROM .+ IN \(/;

describe("GraphInspector", () => {
  async function inspecting(children?: (detail: { fields: readonly { name: string; value: unknown }[] }) => React.ReactNode, refused?: unknown) {
    const corpus = await attach();
    // The graph's one read of a vertex, watched: what the inspector asks is the graph's to answer.
    const vertex = vi.spyOn(corpus.graph, "vertex");
    if (refused !== undefined) corpus.refuse(VERTEX_READ, refused);
    const held: { api: GraphApi | null } = { api: null };
    const onFailure = vi.fn();
    render(
      <Page corpus={corpus} onFailure={onFailure}>
        <GraphRoot fill="team" title="name">
          <GraphInspector>{children}</GraphInspector>
          <Hold into={held} />
        </GraphRoot>
      </Page>,
    );
    await ready(corpus);
    return { corpus, held, onFailure, vertex };
  }
  const section = (name: string) => screen.getByRole("region", { name });
  /** Each tile's label, figure and the line under it. */
  const tiles = () =>
    [...document.querySelectorAll('[data-slot="graph-inspector-figures"] > *')].map((tile) =>
      ["stat-label", "stat-value"].map((slot) => tile.querySelector(`[data-slot=${slot}]`)?.textContent).concat(tile.lastElementChild?.textContent),
    );

  it("reads the focused vertex's row with one read of the graph, grouped, and draws a host's extra fields after its values", async () => {
    const extra = vi.fn((detail: { fields: readonly { name: string; value: unknown }[] }) => (
      <p data-testid="extra">score plus one: {Number(detail.fields.find((f) => f.name === "score")?.value) + 1}</p>
    ));
    const { held, vertex } = await inspecting(extra);
    expect(screen.getByText("Click a vertex on the canvas to inspect it.")).toBeTruthy();
    act(() => held.api?.setFocus(6));
    await waitFor(() => expect(screen.getByTestId("extra").textContent).toBe("score plus one: 8"));
    const labels = (name: string) => [...section(name).querySelectorAll("dt")].map((dt) => dt.textContent);
    // The title's column heads the vertex and is no row, and a number is a tile; a field is its name in
    // words, the name its tooltip.
    expect(labels("Values")).toEqual(["Nickname"]);
    expect(tiles().map(([label]) => label)).toEqual(["Team", "Score", "Lon", "Lat", "Born"]);
    expect(section("Values").querySelector("dt")?.getAttribute("title")).toBe("nickname");
    // A `list` property reads as its values, not as an object.
    expect([...section("Values").querySelectorAll("dd")].map((dd) => dd.textContent)).toContain("nick 6");
    expect(screen.queryByRole("region", { name: "Dates" })).toBeNull();
    expect(vertex.mock.calls.filter(([type, index]) => type === "Person" && index === 6)).toHaveLength(1);
    expect(screen.queryByRole("region", { name: "Identity" })).toBeNull();
    // The IRI once, by what tells it apart, the whole of it on hover and in the copy.
    expect(document.querySelector('[data-slot="graph-inspector-iri"] [data-slot=badge]')?.getAttribute("title")).toBe("https://example.org/person/6");
    expect(document.querySelector('[data-slot="graph-inspector-title"]')?.textContent).toBe("Person 6");
  });

  it("prints a number in the page's locale, to the right in even figures, and a year-sized one ungrouped", async () => {
    const corpus = await attach();
    const held: { api: GraphApi | null } = { api: null };
    render(
      <LocaleProvider locale="de-DE">
        <Page corpus={corpus}>
          <GraphRoot title="name">
            <GraphInspector />
            <Hold into={held} />
          </GraphRoot>
        </Page>
      </LocaleProvider>,
    );
    await ready(corpus);
    act(() => held.api?.setFocus(6));
    const value = async (label: string) =>
      (await screen.findByText(label, { selector: "[data-slot=stat-label]" })).parentElement?.querySelector("[data-slot=stat-value]") as HTMLElement;
    expect((await value("Score")).textContent).toBe("7");
    expect((await value("Score")).className).toContain("tabular-nums");
    expect((await value("Born")).textContent).toBe("1906");
    expect((await screen.findByText("Nickname", { selector: "dt" })).parentElement?.querySelector("dd")?.className).not.toContain("tabular-nums");
  });

  it("places each figure among its type's, biggest first", async () => {
    const { corpus, held } = await inspecting();
    act(() => held.api?.setFocus(6));
    // What the type holds, read beside the inspector: how many carry a score, and how many score more.
    const answer = await corpus.engine.query(`SELECT count(score) AS n, count_if(score > 7) AS above FROM ${corpus.graph.vertexTypes[0]!.table}`, { signal: new AbortController().signal });
    const [n, above] = [Number(answer.getChild("n")?.get(0)), Number(answer.getChild("above")?.get(0))];
    const suffix = { one: "st", two: "nd", few: "rd", other: "th" }[new Intl.PluralRules("en", { type: "ordinal" }).select(above + 1) as "one"];
    await waitFor(() => expect(tiles().find(([label]) => label === "Score")).toEqual(["Score", "7", `${above + 1}${suffix} of ${n}`]));
  });

  it("lists the relations by the type across them, goes to the one, and selects the many", async () => {
    const { held } = await inspecting();
    act(() => held.api?.setFocus(6));
    // Each relation to one is a badge: what it reaches, then its name.
    const badges = async () => [...(await screen.findByRole("region", { name: "Relations" })).querySelectorAll("button")].map((badge) => [...badge.children].map((part) => part.textContent));
    await waitFor(async () =>
      expect(await badges()).toEqual([
        ["Person → Knows", "Person 7"],
        ["Person ← Knows", "Person 5"],
        ["Place", "Place 0"],
      ]),
    );
    fireEvent.click(screen.getByRole("button", { name: "Place Place 0" }));
    expect(held.api?.getState().focus).toBe(10);
    // A relation to many is a tile, its count and what pressing it does.
    await waitFor(() => expect(tiles()).toContainEqual(["Person", "2", "Select on graph ›"]));
    expect(screen.queryByRole("region", { name: "Relations" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Select on graph/ }));
    await waitFor(() => expect(held.api?.getState().selection).toEqual({ vertices: [0, 6], source: "node", label: "Person · Place 0", excludes: false }));
    expect(held.api?.getState().focus).toBe(10);
  });

  it("heads with the IRI's local name when there is no title, prints the IRI under it with Copy, and lists no neighbours", async () => {
    const corpus = await attach();
    const held: { api: GraphApi | null } = { api: null };
    render(
      <Page corpus={corpus}>
        <GraphRoot>
          <GraphInspector />
          <Hold into={held} />
        </GraphRoot>
      </Page>,
    );
    await ready(corpus);
    act(() => held.api?.setFocus(6));
    await waitFor(() => expect(document.querySelector('[data-slot="graph-inspector-title"]')?.textContent).toBe("6"));
    const iri = document.querySelector('[data-slot="graph-inspector-iri"]');
    // The scheme and host every vertex shares are left to the copy.
    expect(iri?.textContent).toBe("person/6");
    expect(iri?.querySelector('[aria-label="Copy the IRI"]')).toBeTruthy();
    expect(section("Values")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Neighbours" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Copy its fields/ })).toBeNull();
  });

  it("locates the vertex, and offers nothing a click on the canvas already does", async () => {
    const { held } = await inspecting();
    act(() => held.api?.setFocus(6));
    fireEvent.click(await screen.findByRole("button", { name: "Locate" }));
    expect(held.api?.getState().selection).toEqual({ vertices: [6], source: "node", label: "Node", excludes: false });
    expect(screen.queryByRole("button", { name: /neighbours/i })).toBeNull();
  });

  it("says a vertex is not in the graph, and reports nothing", async () => {
    const { held, onFailure } = await inspecting();
    act(() => held.api?.setFocus(99));
    await waitFor(() => expect(screen.getByText("This vertex is not in the graph.")).toBeTruthy());
    expect(screen.queryByText("This vertex could not be read.")).toBeNull();
    expect(onFailure).not.toHaveBeenCalled();
  });

  it("says a vertex could not be read, and hands onFailure the thrown value", async () => {
    const refused = refusal();
    const { held, onFailure } = await inspecting(undefined, refused);
    act(() => held.api?.setFocus(6));
    await waitFor(() => expect(screen.getByText("This vertex could not be read.")).toBeTruthy());
    expect(screen.queryByText("This vertex is not in the graph.")).toBeNull();
    expect(onFailure).toHaveBeenCalledExactlyOnceWith(refused);
  });
});

describe("GraphSearch", () => {
  async function searching(onFailure = () => {}) {
    const corpus = await attach();
    const held: { api: GraphApi | null } = { api: null };
    render(
      <Page corpus={corpus} onFailure={onFailure}>
        <GraphRoot categories={{ Person: "People", Place: "Places" }} title="name">
          <GraphSearch limit={3} />
          <Hold into={held} />
        </GraphRoot>
      </Page>,
    );
    await ready(corpus);
    const cue = screen.getByRole("button", { name: /Find a node/ });
    await act(async () => fireEvent.click(cue));
    const input = (await screen.findByRole("combobox")) as HTMLInputElement;
    await act(async () => input.focus());
    return { corpus, held, cue, input };
  }
  // An option's name, without what tells it apart — that is `details`.
  const options = () => screen.queryAllByRole("option").map((option) => option.querySelector("span")?.textContent);
  const details = () => screen.queryAllByRole("option").map((option) => option.querySelector("span:last-child")?.textContent);
  const groups = () => [...document.querySelectorAll('[data-slot="command-group"]')].map((group) => group.firstElementChild?.textContent);
  const chips = () => [...document.querySelectorAll('[data-slot="tags-input-item-text"]')].map((chip) => chip.textContent);
  const type = (input: HTMLInputElement, value: string) => act(async () => fireEvent.input(input, { target: { value } }));

  it("is a cue in the page that holds nothing, and reads nothing until the reader types", async () => {
    const { corpus, cue } = await searching();
    expect(cue.getAttribute("aria-keyshortcuts")).toBe("Meta+K Control+K");
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(corpus.sent.some((sql) => sql.includes("contains(lower("))).toBe(false);
  });

  it("opens and closes the palette on ⌘K or Ctrl+K", async () => {
    const corpus = await attach();
    render(
      <Page corpus={corpus}>
        <GraphRoot>
          <GraphSearch />
        </GraphRoot>
      </Page>,
    );
    await ready(corpus);
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => fireEvent.keyDown(window, { key: "k", metaKey: true }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    await act(async () => fireEvent.keyDown(window, { key: "K", ctrlKey: true }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("asks the corpus once per pause, shortest match first, grouped by type with every match counted, and says when it stopped", async () => {
    const { corpus, input } = await searching();
    await type(input, "per");
    await type(input, "person");
    await waitFor(() => expect(options()).toEqual(["Person 0", "Person 1", "Person 2"]));
    expect(groups()).toEqual(["People10"]);
    // The list's statement is the one that counts what is inside; the canvas follows the clause with its own.
    expect(corpus.sent.filter((sql) => sql.includes('"inside"'))).toHaveLength(1);
    expect(details()).toEqual(["0", "1", "2"]);
    expect(screen.getByText("First 3 of 10 — keep typing to narrow it")).toBeTruthy();
  });

  it("offers, empty, every vertex type with its count, and picking one makes it a chip", async () => {
    const { input } = await searching();
    expect(groups()).toEqual(["Narrow to a type"]);
    expect(options()).toEqual(["People", "Places", "Tag"]);
    expect(details()).toEqual(["10", "6", "4"]);
    expect(screen.getByText(/Narrow with/)).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("option", { name: /Places/ })));
    expect(chips()).toEqual(["type:Place"]);
    await waitFor(() => expect(groups()).toEqual(["Places6"]));
    expect(input.value).toBe("");
  });

  it("matches without case, falls back to a table's identity, and Enter reveals the vertex, closes, and remembers it", async () => {
    const { held, cue, input } = await searching();
    await type(input, "place 3");
    await waitFor(() => expect(options()).toEqual(["Place 3"]));
    expect(document.querySelector("mark")?.textContent).toBe("Place 3");
    await act(async () => fireEvent.keyDown(input, { key: "ArrowDown" }));
    await act(async () => fireEvent.keyDown(input, { key: "Enter" }));
    await waitFor(() => expect(held.api?.getState().focus).toBe(13));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await act(async () => fireEvent.click(cue));
    await waitFor(() => expect(groups()).toEqual(["Recent", "Narrow to a type"]));
    expect(options()[0]).toBe("Place 3");
    expect(details()[0]).toBe("Places");
    const again = screen.getByRole("combobox") as HTMLInputElement;
    await act(async () => again.focus());
    // Going to a vertex picks it with its neighbours, and the next search asks within that pick.
    await type(again, "tag/2");
    await waitFor(() => expect(screen.getByText("None in the subset · 1 outside it")).toBeTruthy());
    await act(async () => held.api?.clear());
    await type(again, "tag/");
    await type(again, "tag/2");
    await waitFor(() => expect(options()).toEqual(["https://example.org/tag/2"]));
  });

  it("keeps a type with type:, a column with <column>:<value>, and an IRI typed whole as text", async () => {
    const { input } = await searching();
    await type(input, "type:Place");
    await waitFor(() => expect(groups()).toEqual(["Places6"]));
    await type(input, "team:2");
    await waitFor(() => expect(options()).toEqual(["Person 2", "Person 6"]));
    await type(input, "type:tag lat:1");
    await waitFor(() => expect(screen.getByText("Nothing by that name.")).toBeTruthy());
    await type(input, "https://example.org/tag/3");
    await waitFor(() => expect(options()).toEqual(["https://example.org/tag/3"]));
    await type(input, "subject:place/4");
    await waitFor(() => expect(options()).toEqual(["Place 4"]));
  });

  it("lists what the input says now, when an answer to an older input arrives after it", async () => {
    const { corpus, input } = await searching();
    // The first search's statement waits for `late`, and answers even though its search was stopped.
    let late!: () => void;
    const held = new Promise<void>((release) => (late = release));
    const query = corpus.engine.query.bind(corpus.engine);
    vi.spyOn(corpus.engine, "query").mockImplementation(async (sql, options) => {
      if (!sql.includes("place 3")) return query(sql, options);
      await held;
      return query(sql, { ...options, signal: new AbortController().signal });
    });
    await type(input, "place 3");
    await waitFor(() => expect(corpus.engine.query).toHaveBeenCalledWith(expect.stringContaining("place 3"), expect.anything()));
    await type(input, "person 2");
    await waitFor(() => expect(options()).toEqual(["Person 2"]));
    await act(async () => late());
    await ready(corpus);
    expect(options()).toEqual(["Person 2"]);
  });

  it("turns a type: or column: word into a chip on Space, keeps free text as text, and takes the last chip back on Backspace", async () => {
    const { input } = await searching();
    await type(input, "type:Person");
    await type(input, "type:Person ");
    expect(chips()).toEqual(["type:Person"]);
    expect(input.value).toBe("");
    await type(input, "2");
    await waitFor(() => expect(options()).toEqual(["Person 2"]));
    await type(input, "2 ");
    expect(chips()).toEqual(["type:Person"]);
    await type(input, "");
    await act(async () => fireEvent.keyDown(input, { key: "Backspace" }));
    await act(async () => fireEvent.keyDown(input, { key: "Backspace" }));
    expect(chips()).toEqual([]);
  });

  it("filters the page as it is typed: Mosaic's clauses, one per part, that a new search replaces and an empty one withdraws", async () => {
    const { corpus, held, input } = await searching();
    const { store } = internalsOf(held.api!);
    const searched = () => store.scope().clauses.map((c) => c.meta?.type);
    const kept = () => [...(store.getSnapshot().kept ?? [])].flatMap((on, id) => (on ? [id] : []));
    await type(input, "type:Person");
    await waitFor(() => expect(searched()).toEqual(["point"]));
    await ready(corpus);
    expect(kept()).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    await type(input, "place team:2");
    await waitFor(() => expect(searched()).toEqual(["match", "match"]));
    await ready(corpus);
    // Only people have a team, and none is named "place": nothing is kept.
    expect(kept()).toEqual([]);
    await type(input, "place 3");
    await waitFor(() => expect(searched()).toEqual(["match"]));
    await ready(corpus);
    expect(kept()).toEqual([13]);
    expect(options()).toEqual(["Place 3"]);
    await type(input, "");
    await waitFor(() => expect(searched()).toEqual([]));
    await ready(corpus);
    expect(store.getSnapshot().kept).toBeNull();
  });

  it("hands onFailure the thrown value, and says the names could not be read", async () => {
    const onFailure = vi.fn();
    const { corpus, input } = await searching(onFailure);
    const refused = refusal();
    corpus.refuse(/contains\(lower\(/, refused);
    await type(input, "person");
    await waitFor(() => expect(screen.getByPlaceholderText("The names could not be read.")).toBeTruthy());
    expect(onFailure).toHaveBeenCalledWith(refused);
  });
});

describe("GraphCanvas", () => {
  it("hands onFailure the thrown value when a label's read rejects", async () => {
    const corpus = await attach();
    const refused = refusal();
    corpus.refuse(TITLE_READ, refused);
    const onFailure = vi.fn();
    render(
      <Page corpus={corpus} onFailure={onFailure}>
        <GraphRoot>
          <GraphCanvas />
        </GraphRoot>
      </Page>,
    );
    await ready(corpus);
    await waitFor(() => expect(onFailure.mock.calls.map(([error]) => error)).toContain(refused));
  });

  // jsdom paints nothing, so this reads what CSS decides by: two positioned siblings with no
  // z-index stack in tree order. A z-index set on either would get past it. The pixels are
  // `packages/testing/e2e/grid.e2e.test.ts`'s: jsdom has no canvas to read.
  it("draws the grid under the surface, so no dot lands on a point", async () => {
    const corpus = await attach();
    render(
      <Page corpus={corpus}>
        <GraphRoot>
          <GraphCanvas />
        </GraphRoot>
      </Page>,
    );
    await ready(corpus);
    const surface = document.querySelector("[data-slot=graph-canvas-surface]");
    if (!surface?.parentElement) throw new Error("no surface");
    const layers = [...surface.parentElement.children];
    const grid = layers.findIndex((layer) => layer.getAttribute("data-slot") === "graph-canvas-grid");
    expect(grid).toBeGreaterThanOrEqual(0);
    expect(layers[grid]?.tagName).toBe("CANVAS");
    expect(grid).toBeLessThan(layers.indexOf(surface));
    expect(surface.classList.contains("relative")).toBe(true);
  });

  it("mounts no grid layer at all when look.grid is off", async () => {
    const corpus = await attach();
    render(
      <Page corpus={corpus}>
        <GraphRoot look={{ grid: false }}>
          <GraphCanvas />
        </GraphRoot>
      </Page>,
    );
    await ready(corpus);
    expect(document.querySelector("[data-slot=graph-canvas-surface]")).not.toBeNull();
    expect(document.querySelector("[data-slot=graph-canvas-grid]")).toBeNull();
  });

  describe("as a widget", () => {
    const mount = async (props: Partial<React.ComponentProps<typeof GraphCanvas>> = {}) => {
      const corpus = await attach();
      const held: { api: GraphApi | null } = { api: null };
      render(
        <Page corpus={corpus}>
          <GraphRoot>
            <GraphCanvas {...props} />
            <Hold into={held} />
          </GraphRoot>
        </Page>,
      );
      await ready(corpus);
      if (!held.api) throw new Error("no api");
      return { api: held.api, canvas: screen.getByRole("application") };
    };

    it("has a role, a name the host replaces, and a description that resolves to what is drawn", async () => {
      const { canvas } = await mount();
      expect(canvas.getAttribute("aria-roledescription")).toBe("graph canvas");
      expect(canvas.getAttribute("aria-label")).toBe("Graph");
      expect(canvas.tabIndex).toBe(0);
      const description = document.getElementById(canvas.getAttribute("aria-describedby") ?? "");
      expect(description?.textContent).toMatch(/^20 vertices and 20 links drawn\. Arrow keys move/);
    });

    it("counts what is drawn in the page's locale, not the browser's", async () => {
      const corpus = await attach();
      render(
        <LocaleProvider locale="ar-EG">
          <Page corpus={corpus}>
            <GraphRoot>
              <GraphCanvas />
            </GraphRoot>
          </Page>
        </LocaleProvider>,
      );
      await ready(corpus);
      const canvas = screen.getByRole("application");
      const description = document.getElementById(canvas.getAttribute("aria-describedby") ?? "");
      expect(description?.textContent).toMatch(/^٢٠ vertices and ٢٠ links drawn\./);
    });

    it("takes the host's name and words", async () => {
      const { canvas } = await mount({ "aria-label": "Archive", translations: { roledescription: "grafo" } });
      expect(canvas.getAttribute("aria-label")).toBe("Archive");
      expect(canvas.getAttribute("aria-roledescription")).toBe("grafo");
    });

    it("says the focused vertex in a polite status region: its type and its neighbours", async () => {
      const { api } = await mount();
      expect(screen.getByRole("status").textContent).toBe("");
      act(() => api.setFocus(10));
      await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/, Place, 0 neighbours$/));
      expect(screen.getByRole("status").getAttribute("aria-live")).toBe("polite");
    });

    it("selects the focused vertex with Enter, adds with Ctrl and takes with Alt, as the canvas's gestures do", async () => {
      const { api, canvas } = await mount();
      act(() => api.setFocus(3));
      fireEvent.keyDown(canvas, { key: "Enter" });
      expect(api.getState().selection?.vertices).toEqual([3]);
      act(() => api.setFocus(4));
      fireEvent.keyDown(canvas, { key: " ", ctrlKey: true });
      expect(api.getState().selection?.vertices.sort()).toEqual([3, 4]);
      fireEvent.keyDown(canvas, { key: "Enter", altKey: true });
      expect(api.getState().selection?.vertices).toEqual([3]);
    });

    it("leaves a key to a control laid over the canvas, and to the host's own handler", async () => {
      const onKeyDown = vi.fn((event: React.KeyboardEvent) => event.preventDefault());
      const { api, canvas } = await mount({ onKeyDown });
      act(() => api.setFocus(3));
      fireEvent.keyDown(canvas, { key: "Enter" });
      expect(onKeyDown).toHaveBeenCalledOnce();
      expect(api.getState().selection).toBeNull();
    });
  });

  describe("labels", () => {
    const labels = () => [...document.querySelectorAll("[data-slot=graph-canvas-label]")].map((el) => el.textContent);
    const mount = async (labelled: LabelLevel) => {
      const corpus = await attach();
      const held: { api: GraphApi | null } = { api: null };
      render(
        <Page corpus={corpus}>
          <GraphRoot look={{ labels: labelled }} title="name">
            <GraphCanvas />
            <Hold into={held} />
          </GraphRoot>
        </Page>,
      );
      await ready(corpus);
      if (!held.api) throw new Error("no api");
      return { corpus, store: internalsOf(held.api).store };
    };

    it("names nothing at None, not even the hovered point", async () => {
      const { corpus, store } = await mount("none");
      act(() => store.focus(1));
      act(() => store.hover(1));
      await act(() => settle(corpus));
      expect(labels()).toEqual([]);
      expect(document.querySelector("[data-slot=graph-canvas-card]")).toBeNull();
    });

    it("names the focused point and nothing standing at Hovered", async () => {
      const { corpus, store } = await mount("hovered");
      expect(labels()).toEqual([]);
      act(() => store.focus(2));
      await waitFor(() => expect(labels()).toEqual(["Person 2"]));
      await act(() => settle(corpus));
    });

    it("names the biggest points first at Top, within its budget", async () => {
      await mount("top");
      // Degree is the size, so the three Tags no relation reaches come last.
      await waitFor(() => expect(labels()).toHaveLength(20));
      expect(labels().slice(-3).every((text) => text?.startsWith("https://example.org/tag/"))).toBe(true);
    });
  });

  it("backs out of a tool on Escape without writing the store from inside a render", async () => {
    const corpus = await attach();
    const held: { api: GraphApi | null } = { api: null };
    render(
      <Page corpus={corpus}>
        <GraphRoot>
          <GraphCanvas />
          <GraphToolbar />
          <Hold into={held} />
        </GraphRoot>
      </Page>,
    );
    await ready(corpus);
    if (!held.api) throw new Error("no api");
    const api = held.api;
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    act(() => api.setTool("lasso"));
    // Two in one batch: the second update is queued behind the first, so React runs it while it
    // renders the canvas, which is where a store write would land in the toolbar's render.
    act(() => {
      fireEvent.keyDown(window, { key: "Escape" });
      fireEvent.keyDown(window, { key: "Escape" });
    });
    expect(api.getState().tool).toBeNull();
    expect(error.mock.calls.flat().join(" ")).not.toMatch(/while rendering a different component/);
    error.mockRestore();
  });

  it("re-renders the card on a hover, and not the canvas", async () => {
    const corpus = await attach();
    const held: { api: GraphApi | null } = { api: null };
    render(
      <Page corpus={corpus}>
        <GraphRoot>
          <GraphCanvas />
          <Hold into={held} />
        </GraphRoot>
      </Page>,
    );
    if (!held.api) throw new Error("no api");
    const { store } = internalsOf(held.api);
    const renders = vi.mocked(useOverlays).mock.calls.length;
    act(() => store.hover(3));
    act(() => store.hover(4));
    act(() => store.hover(null));
    expect(vi.mocked(useOverlays).mock.calls.length).toBe(renders);
  });
});

describe("usePick", () => {
  /** A place beside the canvas, picking what it is handed. */
  function Place({ id, into }: { id: string; into: Record<string, ReturnType<typeof usePick>> }) {
    into[id] = usePick(id);
    return <span>{into[id].picked ?? "nothing"}</span>;
  }

  async function picking(ids: string[]) {
    const corpus = await attach();
    const held: { api: GraphApi | null } = { api: null };
    const places: Record<string, ReturnType<typeof usePick>> = {};
    const filterBy = pageSelection();
    render(
      <Page corpus={corpus} selection={filterBy}>
        <GraphRoot>
          {ids.map((id) => (
            <Place id={id} into={places} key={id} />
          ))}
          <Hold into={held} />
        </GraphRoot>
      </Page>,
    );
    await ready(corpus);
    const of = (id: string) => filterBy.clauses.filter((c) => c.source === internalsOf(held.api!).store.source(id));
    return { corpus, held, places, filterBy, of };
  }

  it("publishes a place's pick as a clause of its own, which greys the rest of the graph out", async () => {
    const { corpus, held, places, of } = await picking(["rules"]);
    await act(async () => places.rules!.pick([1, 2], "Missing email"));
    await waitFor(() => expect(of("rules").map((c) => c.value)).toEqual([[1, 2]]));
    expect(of("rules")[0]?.meta).toMatchObject({ label: "Missing email" });
    await waitFor(() => expect(screen.getByText("Missing email")).toBeTruthy());
    await ready(corpus);
    expect(held.api?.getState().matching).toBe(2);
    expect(held.api?.getState().selection).toBeNull();
  });

  it("replaces its own pick when the place picks again, and withdraws it with null", async () => {
    const { places, of } = await picking(["rules"]);
    await act(async () => places.rules!.pick([1, 2], "Missing email"));
    await act(async () => places.rules!.pick([3], "Bad birthday"));
    await waitFor(() => expect(of("rules").map((c) => c.value)).toEqual([[3]]));
    await act(async () => places.rules!.pick(null, "Bad birthday"));
    await waitFor(() => expect(of("rules")).toEqual([]));
    expect(screen.getByText("nothing")).toBeTruthy();
  });

  it("intersects with another place's pick and with the canvas's, one clause each", async () => {
    const { held, places, filterBy } = await picking(["rules", "ask"]);
    await act(async () => places.rules!.pick([1, 2, 3], "Missing email"));
    await act(async () => places.ask!.pick([2, 3, 4], "Who posts the most?"));
    act(() => internalsOf(held.api!).store.select([3, 9], "lasso", "Lasso"));
    await waitFor(() => expect(filterBy.clauses.map((c) => (c.meta as { label?: string }).label)).toEqual(["Missing email", "Who posts the most?", "Lasso"]));
  });

  it("reads the subset as every clause but its own", async () => {
    const { places, filterBy } = await picking(["rules", "ask"]);
    await act(async () => places.rules!.pick([1, 2, 3], "Missing email"));
    await act(async () => places.ask!.pick([2, 3, 4], "Who posts the most?"));
    await waitFor(() => expect(filterBy.clauses).toHaveLength(2));
    expect(places.rules!.predicate().map(String)).toEqual([`("dense_id" IN (2, 3, 4))`]);
    expect(places.ask!.predicate().map(String)).toEqual([`("dense_id" IN (1, 2, 3))`]);
  });

  it("is still the publisher of its clause after its holder mounts again, so picking replaces it", async () => {
    const corpus = await attach();
    const filterBy = pageSelection();
    const places: Record<string, ReturnType<typeof usePick>> = {};
    const tree = (shown: boolean) => (
      <Page corpus={corpus} selection={filterBy}>
        <GraphRoot>
          {shown ? <Place id="rules" into={places} /> : null}
        </GraphRoot>
      </Page>
    );
    const view = render(tree(true));
    await ready(corpus);
    await act(async () => places.rules!.pick([1, 2], "Missing email"));
    view.rerender(tree(false));
    view.rerender(tree(true));
    await waitFor(() => expect(screen.getByText("Missing email")).toBeTruthy());
    await act(async () => places.rules!.pick([3], "Bad birthday"));
    await waitFor(() => expect(filterBy.clauses.map((c) => c.value)).toEqual([[3]]));
  });
});
