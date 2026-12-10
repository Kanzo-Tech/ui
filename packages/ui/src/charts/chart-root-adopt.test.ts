import { describe, expect, it } from "vitest";
import { Selection, type SelectionClause } from "@kanzo-tech/mosaic";
import { adopt, type Slot } from "./chart-root.js";
import { claimPlace, heldClause } from "./clause-place.js";

/** A toggle as a rebuild sees it: a clause of its value, and an activation that readies the selection with `[[0]]`. */
function toggle(selection: Selection) {
  const interactor = {
    selection,
    value: null as unknown,
    clause: (value: unknown) => ({ source: null, clients: new Set(), value, predicate: value ? "p" : null }) as unknown as SelectionClause,
    activate() {
      interactor.clause([[0]]);
    },
  };
  return interactor;
}

describe("a chart's interactor, adopted into its place", () => {
  it("keeps what it publishes for the next build, and not the placeholder its activation readies the selection with", () => {
    const selection = new Selection();
    const place = claimPlace(selection, "Count by code / toggle");
    const bars = toggle(selection);
    adopt({ place, current: bars } as Slot, bars, null);

    // Hovering the plot activates the toggle: nobody picked a bar, so a rebuild has nothing to publish.
    bars.activate();
    expect(heldClause(place)).toBeUndefined();

    // A bar picked is what a rebuild publishes again.
    bars.clause([["GFLL"]]);
    expect(heldClause(place)?.value).toEqual([["GFLL"]]);
    bars.activate();
    expect(heldClause(place)?.value).toEqual([["GFLL"]]);
  });
});
