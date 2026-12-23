import { stubCoordinator } from "../test/coordinator";
import { engineOver } from "../test/engine";
import { SIGHTINGS, SIGHTINGS_GRAPH } from "../test/graph";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Dashboard } from "./dashboard.js";
import { FilterBar } from "./filter-bar.js";
import type { DashboardSpec } from "./dashboard-spec.js";
import { MosaicClients, MosaicProvider, TileEditorAside, useMosaic, useRelation, useTileEditorOpen } from "./mosaic-provider.js";
import { onRelation, type Relation } from "@kanzo-tech/mosaic";
import { clausePoint, type Selection } from "@uwdata/mosaic-core";
import { useState } from "react";
import { ShellAside } from "@kanzo-tech/ui";

/** Counts the times the editor's module is fetched: a read-only dashboard must never fetch it. */
const editorLoads = vi.hoisted(() => ({ count: 0 }));
vi.mock("./tile-editor.js", async (original) => {
  editorLoads.count++;
  return original();
});

const SPEC: DashboardSpec = {
  filters: [],
  tiles: [
    { id: "n", kind: "stat", title: "Sightings", measure: { op: "count" } },
    { id: "t", kind: "table", span: 3, columns: ["s.region"] },
  ],
};

/** The host's half: an aside of its own, shown while a tile is edited. */
function Aside() {
  return (
    <ShellAside aria-label="Format" hidden={!useTileEditorOpen()} side="end">
      <TileEditorAside />
    </ShellAside>
  );
}

function draw(props: { value?: DashboardSpec; onChange?: (spec: DashboardSpec | undefined) => void }) {
  return render(
    <MosaicProvider engine={engineOver(stubCoordinator().coordinator)} graph={SIGHTINGS_GRAPH}>
      <Dashboard relation={SIGHTINGS} {...props} />
      <Aside />
    </MosaicProvider>,
  );
}

const editor = () => screen.findByRole("region", { name: /tile$/ });
const editorShut = () => expect(screen.queryByRole("region", { name: /tile$/ })).toBeNull();
const figure = () => within(document.querySelector<HTMLElement>("[data-slot=dashboard-figures]")!);

/** Renames the figure where it is read: its title is an `Editable`, committed on Enter. */
async function rename(user: ReturnType<typeof userEvent.setup>, to: string) {
  await user.click(figure().getByLabelText("Rename"));
  const field = figure().getByRole("textbox", { name: "Title" });
  await user.clear(field);
  await user.type(field, `${to}{Enter}`);
}

// jsdom lays nothing out, so it has no `scrollIntoView`; the editor calls it on the tile it opens on.
const scrolled = vi.fn(function (this: Element) {
  return this;
});
Element.prototype.scrollIntoView = scrolled as unknown as Element["scrollIntoView"];

describe("Dashboard, read-only", () => {
  it("draws no edit control and never fetches the editor", async () => {
    draw({ value: SPEC });
    expect(await screen.findByText("Sightings")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Edit|Add tile|Dashboard options/ })).toBeNull();
    expect(editorLoads.count).toBe(0);
  });
});

describe("a tile's title", () => {
  it("is renamed in place and saved, and emptied it is the one its kind gives it again", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    draw({ value: SPEC, onChange });
    await screen.findByText("Sightings");
    // The title is the field's value, not a placeholder, so it reads as it always has.
    expect(figure().getByLabelText("Rename").hasAttribute("data-placeholder-shown")).toBe(false);

    await rename(user, "Seen");
    expect(onChange.mock.lastCall![0].tiles[0]).toMatchObject({ id: "n", title: "Seen" });

    await user.click(figure().getByLabelText("Rename"));
    await user.clear(figure().getByRole("textbox", { name: "Title" }));
    await user.keyboard("{Enter}");
    expect(onChange.mock.lastCall![0].tiles[0].title).toBeUndefined();
  });

  it("is text on a read-only dashboard", async () => {
    draw({ value: SPEC });
    await screen.findByText("Sightings");
    expect(screen.queryByLabelText("Rename")).toBeNull();
  });
});

describe("the tile editor", () => {
  it("opens from the pencil beside the tile it edits, which stays mounted and draws the draft", async () => {
    const user = userEvent.setup();
    draw({ value: SPEC, onChange: vi.fn() });
    const slot = (await screen.findByText("Sightings")).closest("[data-slot=dashboard-figures] > *")!;
    await user.click(within(slot as HTMLElement).getByRole("button", { name: "Edit figure" }));
    expect(within(await editor()).getByText("Edit tile")).toBeTruthy();
    expect(editorLoads.count).toBe(1); // the read-only test above is not blind
    // The same element, not a new one drawn by the editor: a remounted view rebuilds its plot.
    expect(slot.isConnected).toBe(true);

    // A rename made on the tile while it is in the editor goes into the draft.
    await rename(user, "Seen");
    expect(within(slot as HTMLElement).getByText("Seen")).toBeTruthy();
  });

  it("saves the draft in place, and Cancel and Escape drop it", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    draw({ value: SPEC, onChange });

    await user.click(await screen.findByRole("button", { name: "Edit figure" }));
    await rename(user, "Sightings today");
    await user.click(within(await editor()).getByRole("button", { name: "Cancel" }));
    await waitFor(editorShut);
    expect(await screen.findByText("Sightings")).toBeTruthy();

    await user.click(await screen.findByRole("button", { name: "Edit figure" }));
    await rename(user, "Sightings today");
    // Escape is the editor's once the title is committed and focus is back in the panel.
    within(await editor()).getByRole("button", { name: "Close" }).focus();
    await user.keyboard("{Escape}");
    await waitFor(editorShut);
    expect(onChange).not.toHaveBeenCalled();

    await user.click(await screen.findByRole("button", { name: "Edit figure" }));
    await rename(user, "Sightings today");
    await user.click(within(await editor()).getByRole("button", { name: "Save" }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0]![0].tiles[0]).toMatchObject({ id: "n", kind: "stat", title: "Sightings today" });
  });

  it("changes the kind, keeping the id, and a figure that becomes a table moves from the band to the grid", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    draw({ value: SPEC, onChange });
    const grid = () => document.querySelector("[data-slot=dashboard-tiles]")!.children;
    await user.click(await screen.findByRole("button", { name: "Edit figure" }));
    await user.click(within(await editor()).getByText("Table"));
    expect(grid()).toHaveLength(2);
    expect(document.querySelector("[data-slot=dashboard-figures]")).toBeNull();
    await user.click(within(await editor()).getByRole("button", { name: "Save" }));
    expect(onChange.mock.calls[0]![0].tiles.map((t: { id: string; kind: string }) => [t.id, t.kind])).toEqual([
      ["t", "table"],
      ["n", "table"],
    ]);
  });

  it("removes a tile", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    draw({ value: SPEC, onChange });
    await user.click(await screen.findByRole("button", { name: "Edit table" }));
    await user.click(within(await editor()).getByRole("button", { name: "Remove" }));
    expect(onChange.mock.calls[0]![0].tiles.map((t: { id: string }) => t.id)).toEqual(["n"]);
  });

  it("adds a tile in a slot of its own at the end, brought into view, which Cancel takes away again", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    draw({ value: SPEC, onChange });
    const tiles = () => document.querySelector("[data-slot=dashboard-tiles]")!.children;
    await waitFor(() => expect(tiles()).toHaveLength(1));
    await user.click(screen.getByRole("button", { name: "Add tile" }));
    expect(within(await editor()).getByText("Add tile")).toBeTruthy();
    expect(tiles()).toHaveLength(2);
    // Below the fold on a real page: opening brings the new slot into view.
    expect(scrolled.mock.results.at(-1)!.value).toBe(tiles()[1]);
    await user.click(within(await editor()).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(tiles()).toHaveLength(1));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("the tile editor in the page's aside", () => {
  it("draws in the host's aside, shown while a tile is edited, and locks nothing", async () => {
    const user = userEvent.setup();
    draw({ value: SPEC, onChange: vi.fn() });
    expect(screen.queryByRole("complementary", { name: "Format" })).toBeNull();
    await user.click(await screen.findByRole("button", { name: "Edit figure" }));
    const aside = await screen.findByRole("complementary", { name: "Format" });
    expect(within(aside).getByRole("region", { name: "Edit tile" })).toBe(await editor());
    // Focus moves into the panel, so Escape and Tab start there.
    expect(aside.contains(document.activeElement)).toBe(true);
    // A modal overlay hides the page from pointer and wheel and stops it scrolling.
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.body.style.overflow).toBe("");
    expect(document.body.style.pointerEvents).toBe("");
    // The board is still there to read and act on: a click on it leaves the draft open.
    await user.click(screen.getByRole("button", { name: "Edit table" }));
    expect(within(await editor()).getByText("Edit tile")).toBeTruthy();
    await user.click(within(await editor()).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Format" })).toBeNull());
  });

  it("offers no editing on a page without a TileEditorAside", async () => {
    render(
      <MosaicProvider engine={engineOver(stubCoordinator().coordinator)} graph={SIGHTINGS_GRAPH}>
        <Dashboard onChange={vi.fn()} relation={SIGHTINGS} value={SPEC} />
      </MosaicProvider>,
    );
    expect(await screen.findByText("Sightings")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Edit|Add tile|Dashboard options/ })).toBeNull();
  });
});

describe("Reset to automatic", () => {
  it("hands the host undefined, and is disabled while nothing is stored", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = draw({ value: SPEC, onChange });
    await user.click(await screen.findByRole("button", { name: "Dashboard options" }));
    await user.click(await screen.findByRole("menuitem", { name: "Reset to automatic" }));
    expect(onChange).toHaveBeenCalledWith(undefined);

    rerender(
      <MosaicProvider engine={engineOver(stubCoordinator().coordinator)} graph={SIGHTINGS_GRAPH}>
        <Dashboard onChange={onChange} relation={SIGHTINGS} />
        <Aside />
      </MosaicProvider>,
    );
    await user.click(await screen.findByRole("button", { name: "Dashboard options" }));
    expect((await screen.findByRole("menuitem", { name: "Reset to automatic" })).getAttribute("data-disabled")).not.toBeNull();
  });
});

describe("Dashboard's filters", () => {
  it("are drawn in the page's FilterBar", async () => {
    const user = userEvent.setup();
    render(
      <MosaicProvider engine={engineOver(stubCoordinator().coordinator)} graph={SIGHTINGS_GRAPH}>
        <FilterBar />
        <Dashboard onChange={() => {}} relation={SIGHTINGS} value={{ ...SPEC, filters: [{ field: "s.region" }] }} />
        <Aside />
      </MosaicProvider>,
    );
    const bar = await screen.findByRole("region", { name: "Filters" });
    await waitFor(() => expect(within(bar).getByText("s.region:")).toBeTruthy());
    expect(within(bar).getByRole("button", { name: "Remove the s.region filter" })).toBeTruthy();
    await user.click(within(bar).getByRole("button", { name: "Add a filter" }));
    expect(await screen.findByRole("menuitem", { name: "s.bounty" })).toBeTruthy();
  });

  it("are drawn from a dashboard under MosaicClients that is off as when it is shown: control, remove, Add a filter", async () => {
    const user = userEvent.setup();
    render(
      <MosaicProvider engine={engineOver(stubCoordinator().coordinator)} graph={SIGHTINGS_GRAPH}>
        <FilterBar />
        <MosaicClients enabled={false}>
          <Dashboard onChange={() => {}} relation={SIGHTINGS} value={{ ...SPEC, filters: [{ field: "s.region" }] }} />
        </MosaicClients>
        <Aside />
      </MosaicProvider>,
    );
    const bar = await screen.findByRole("region", { name: "Filters" });
    await waitFor(() => expect(within(bar).getByRole("button", { name: "Remove the s.region filter" })).toBeTruthy());
    expect(within(bar).getByText("s.region:")).toBeTruthy();
    await user.click(within(bar).getByRole("button", { name: "Add a filter" }));
    expect(await screen.findByRole("menuitem", { name: "s.bounty" })).toBeTruthy();
  });

  it("hold a removed filter's field on the bar until the page delivers its reset, so its clause never shows as a chip", async () => {
    const user = userEvent.setup();
    let page!: Selection;
    let relation: Relation | null = null;
    function Spy() {
      page = useMosaic().selection;
      relation = useRelation(SIGHTINGS).relation;
      return null;
    }
    function Host() {
      const [spec, setSpec] = useState<DashboardSpec>({ ...SPEC, filters: [{ field: "s.region" }] });
      return <Dashboard onChange={(next) => next && setSpec(next)} relation={SIGHTINGS} value={spec} />;
    }
    render(
      <MosaicProvider engine={engineOver(stubCoordinator().coordinator)} graph={SIGHTINGS_GRAPH}>
        <Spy />
        <FilterBar />
        <Host />
        <Aside />
      </MosaicProvider>,
    );
    const bar = await screen.findByRole("region", { name: "Filters" });
    await waitFor(() => expect(relation).not.toBeNull());
    page.update(onRelation(clausePoint("s.region", "North", { source: { reset() {} } }), relation!));
    await waitFor(() => expect(within(bar).getByText("North")).toBeTruthy());

    // A client still answering the update before holds the reset back, as a chart's query does.
    let answer!: () => void;
    page.addEventListener("value", () => new Promise<void>((resolve) => (answer = resolve)));
    page.update(onRelation(clausePoint("s.bounty", 3, { source: { reset() {} } }), relation!));
    await user.click(within(bar).getByRole("button", { name: "Remove the s.region filter" }));
    await waitFor(() => expect(within(bar).queryByText("s.region:")).toBeNull());
    expect(within(bar).queryByRole("button", { name: /^Remove s\.region/ })).toBeNull();

    answer();
    await waitFor(() => expect(page.clauses.some((c) => c.value === "North")).toBe(false));
    expect(within(bar).queryByRole("button", { name: /^Remove s\.region/ })).toBeNull();
    expect(within(bar).getByRole("button", { name: "Remove s.bounty 3" })).toBeTruthy();
  });

  it("are not drawn on a page without a FilterBar", async () => {
    draw({ value: { ...SPEC, filters: [{ field: "s.region" }] } });
    expect(await screen.findByText("Sightings")).toBeTruthy();
    expect(screen.queryByText("s.region:")).toBeNull();
  });
});

