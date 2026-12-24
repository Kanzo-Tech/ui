import { MosaicProvider, useMosaic } from "@kanzo-tech/mosaic/react";
import { stubCoordinator } from "../test/coordinator";
import { engineOver } from "../test/engine";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { onRelation, type Relation } from "@kanzo-tech/mosaic";
import { clauseInterval, clausePoint, clausePoints, type Coordinator, type Selection } from "@uwdata/mosaic-core";
import { describe, expect, it, vi } from "vitest";
import { FilterBar } from "./filter-bar.js";
import { useEffect } from "react";
import { InFilterBar, InFilterBarActions, MosaicClients, useClientsEnabled } from "./mosaic-provider.js";

const coordinator = {} as Coordinator;

/** A relation by its key alone: what a clause says it was published on. */
const on = (key: string): Relation => ({ key, table: key, vertices: [], roots: [] });

/** The page's selection, which the provider owns: handed out from inside it. */
function Page({ into }: { into: (selection: Selection) => void }) {
  into(useMosaic().selection);
  return null;
}

describe("a chip's ×", () => {
  it("retracts its clause from the one selection, calling the source that published it back", async () => {
    let page!: Selection;
    const reset = vi.fn();
    const user = userEvent.setup();
    render(
      <MosaicProvider engine={engineOver(coordinator)}>
        <Page into={(s) => (page = s)} />
        <FilterBar />
      </MosaicProvider>,
    );
    page.update(clausePoints(["beast"], [["harpy"]], { source: { reset } }));
    page.update(clausePoint("team", 1, { source: { reset() {} } }));

    await user.click(await screen.findByRole("button", { name: "Remove beast harpy" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Remove beast harpy" })).toBeNull());
    expect(reset).toHaveBeenCalledOnce();
    expect(page.clauses.map((c) => c.value)).toEqual([1]);
    expect(screen.getByRole("button", { name: "Remove team 1" })).toBeTruthy();
  });
});

describe("FilterBar", () => {
  it("reads a clause as its field and value, whatever relation it was published on", async () => {
    let page!: Selection;
    render(
      <MosaicProvider engine={engineOver(coordinator)}>
        <Page into={(s) => (page = s)} />
        <FilterBar />
      </MosaicProvider>,
    );
    page.update(onRelation(clauseInterval("birthday", [1981, 1985], { source: { reset() {} } }), on("vertices")));
    expect(await screen.findByRole("button", { name: "Remove birthday 1981 – 1985" })).toBeTruthy();
  });

  it("draws what a part puts in its slot, and leaves that part's clauses on its relation to it", async () => {
    let page!: Selection;
    render(
      <MosaicProvider engine={engineOver(coordinator)}>
        <Page into={(s) => (page = s)} />
        <FilterBar />
        <InFilterBar held={{ relation: "Person", fields: ["country"] }}>
          <span>country: Spain</span>
        </InFilterBar>
      </MosaicProvider>,
    );
    page.update(onRelation(clausePoint("country", "Spain", { source: { reset() {} } }), on("Person")));
    page.update(onRelation(clausePoint("team", 1, { source: { reset() {} } }), on("Person")));
    // Another relation's `country` is not the part's.
    page.update(onRelation(clausePoint("country", "France", { source: { reset() {} } }), on("Place")));

    const bar = await screen.findByRole("region", { name: "Filters" });
    await waitFor(() => expect(within(bar).getByText("country: Spain")).toBeTruthy());
    expect(within(bar).getByRole("button", { name: "Remove team 1" })).toBeTruthy();
    expect(within(bar).getByRole("button", { name: "Remove country France" })).toBeTruthy();
    expect(within(bar).queryByRole("button", { name: "Remove country Spain" })).toBeNull();
  });

  it("draws a hidden view's controls as it draws a shown one's, querying as the bar does and mounted once", async () => {
    let page!: Selection;
    let mounts = 0;
    function Control() {
      useEffect(() => {
        mounts += 1;
      }, []);
      return <button type="button">{useClientsEnabled() ? "country: Spain" : "asleep"}</button>;
    }
    const view = (enabled: boolean) => (
      <MosaicProvider engine={engineOver(coordinator)}>
        <Page into={(s) => (page = s)} />
        <FilterBar />
        <MosaicClients enabled={enabled}>
          <InFilterBar held={{ relation: "Person", fields: ["country"] }}>
            <Control />
          </InFilterBar>
        </MosaicClients>
      </MosaicProvider>
    );
    const { rerender } = render(view(false));
    page.update(onRelation(clausePoint("country", "Spain", { source: { reset() {} } }), on("Person")));

    const bar = await screen.findByRole("region", { name: "Filters" });
    await waitFor(() => expect(within(bar).getByRole("button", { name: "country: Spain" })).toBeTruthy());
    expect(within(bar).queryByRole("button", { name: "Remove country Spain" })).toBeNull();

    rerender(view(true));
    expect(within(bar).getByRole("button", { name: "country: Spain" })).toBeTruthy();
    expect(within(bar).queryByRole("button", { name: "Remove country Spain" })).toBeNull();
    expect(mounts).toBe(1);
  });

  it("clears every clause on the page, and keeps the button in place, disabled, while there is none", async () => {
    let page!: Selection;
    const user = userEvent.setup();
    render(
      <MosaicProvider engine={engineOver(coordinator)}>
        <Page into={(s) => (page = s)} />
        <FilterBar />
      </MosaicProvider>,
    );
    const clear = screen.getByRole("button", { name: "Clear every filter" });
    expect(clear).toHaveProperty("disabled", true);
    page.update(clausePoint("country", "Spain", { source: { reset() {} } }));
    await waitFor(() => expect(clear).toHaveProperty("disabled", false));
    await user.click(clear);
    await waitFor(() => expect(page.clauses).toHaveLength(0));
    expect(screen.getByRole("button", { name: "Clear every filter" })).toBe(clear);
    expect(clear).toHaveProperty("disabled", true);
  });

  it("draws its words from translations, over the English ones it leaves", async () => {
    let page!: Selection;
    render(
      <MosaicProvider engine={engineOver(coordinator)}>
        <Page into={(s) => (page = s)} />
        <FilterBar translations={{ filters: "Filtros", clear: "Quitar todos", remove: (label) => `Quitar ${label}` }} />
      </MosaicProvider>,
    );
    const bar = screen.getByRole("region", { name: "Filtros" });
    expect(within(bar).getByRole("button", { name: "Quitar todos" })).toBeTruthy();
    expect(within(bar).getByText("No filters")).toBeTruthy();
    page.update(clausePoint("country", "Spain", { source: { reset() {} } }));
    expect(await within(bar).findByRole("button", { name: "Quitar country Spain" })).toBeTruthy();
  });

  it("draws what a part puts among its actions after the chips, before Clear every filter", async () => {
    let page!: Selection;
    render(
      <MosaicProvider engine={engineOver(coordinator)}>
        <Page into={(x) => (page = x)} />
        <FilterBar />
        <InFilterBarActions>
          <button type="button">Add a filter</button>
        </InFilterBarActions>
      </MosaicProvider>,
    );
    page.update(clausePoint("country", "Spain", { source: { reset() {} } }));
    const bar = await screen.findByRole("region", { name: "Filters" });
    await waitFor(() => expect(within(bar).getByRole("button", { name: "Remove country Spain" })).toBeTruthy());
    const names = within(bar)
      .getAllByRole("button")
      .map((b) => b.getAttribute("aria-label") ?? b.textContent);
    expect(names).toEqual(["Remove country Spain", "Add a filter", "Clear every filter"]);
  });

  it("scrolls its chips in one row rather than wrapping, and says there are none while there are none", async () => {
    let page!: Selection;
    const { container } = render(
      <MosaicProvider engine={engineOver(coordinator)}>
        <Page into={(x) => (page = x)} />
        <FilterBar />
      </MosaicProvider>,
    );
    const row = container.querySelector<HTMLElement>('[data-slot="filter-bar-row"]')!;
    expect(row.closest('[data-slot="scroll-area-viewport"]')).not.toBeNull();
    expect(row.className).not.toMatch(/flex-wrap/);
    expect(screen.getByText("No filters")).toBeTruthy();
    page.update(clausePoint("country", "Spain", { source: { reset() {} } }));
    await waitFor(() => expect(screen.queryByText("No filters")).toBeNull());
  });

  it("scrolls a chip added on its own into view, by the row alone", async () => {
    let page!: Selection;
    const { container } = render(
      <MosaicProvider engine={engineOver(coordinator)}>
        <Page into={(x) => (page = x)} />
        <FilterBar />
      </MosaicProvider>,
    );
    const viewport = container.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]')!;
    let scrollLeft = 0;
    Object.defineProperty(viewport, "scrollLeft", { get: () => scrollLeft, set: (v: number) => (scrollLeft = v) });
    viewport.getBoundingClientRect = () => new DOMRect(0, 0, 100, 24);
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(260, 0, 40, 24));
    try {
      page.update(clausePoint("country", "Spain", { source: { reset() {} } }));
      await screen.findByRole("button", { name: "Remove country Spain" });
      await waitFor(() => expect(scrollLeft).toBe(200));
    } finally {
      rect.mockRestore();
    }
  });
});

describe("the readout", () => {
  // "Counting…" for ever was how every failed count read: the readout ignored the client's error.
  it("says a count that failed, rather than counting for ever, and hands the host the thrown value", async () => {
    const failure = new Error("Catalog Error: Table sightings does not exist");
    const onFailure = vi.fn();
    const { coordinator: failing } = stubCoordinator(() => {
      throw failure;
    });
    render(
      <MosaicProvider engine={engineOver(failing)} onFailure={onFailure}>
        <FilterBar relation="sightings" />
      </MosaicProvider>,
    );
    const readout = await screen.findByText("Could not be counted");
    expect(readout.getAttribute("aria-busy")).toBeNull();
    expect(readout.hasAttribute("data-failed")).toBe(true);
    expect(screen.queryByText("Counting…")).toBeNull();
    await waitFor(() => expect(onFailure).toHaveBeenCalled());
    expect(onFailure.mock.calls[0]![0]).toBe(failure);
  });
});
