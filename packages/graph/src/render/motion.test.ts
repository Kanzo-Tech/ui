import { crossfilterOver } from "@kanzo-tech/mosaic";
import type { Graph } from "@kanzo-tech/graphar";
import { describe, expect, it } from "vitest";
import { keptLinksOf, keptOf } from "../core/kept";
import type { Geometry } from "../core/load";
import { decayFor, highlighted, simulating } from "./motion";

/** Four vertices on a path `0 → 1 → 2 → 3`, links `0, 1, 2`. */
const path = {
  structure: { vertexTypes: [], edgeTypes: [] } as unknown as Graph,
  size: 4,
  positions: new Float32Array(8),
  bound: false,
  links: Float32Array.of(0, 1, 1, 2, 2, 3),
  extent: null,
  space: 4096,
} satisfies Geometry;

describe("what is in full colour", () => {
  it("is everything, said as nothing, when nothing is filtered or picked", () => {
    expect(highlighted({ kept: null, keptLinks: null })).toEqual({ highlightedPointIndices: undefined, highlightedLinkIndices: undefined });
  });

  it("is what is kept, and the kept links", () => {
    const kept = keptOf(4, Uint8Array.of(1, 1, 0, 1), [1, 2, 3, 9]);
    expect(highlighted({ kept, keptLinks: keptLinksOf(path.links, kept) })).toEqual({ highlightedPointIndices: [1, 3], highlightedLinkIndices: [] });
  });
});

describe("the layout's rules", () => {
  it("cools in 600 frames up to 200,000 vertices and 240 past them", () => {
    expect(decayFor(200_000)).toBe(600);
    expect(decayFor(200_001)).toBe(240);
  });

  it("runs when the positions are a start unless simulate says not, and never when they are data", () => {
    const options = { graph: null, engine: null, filterBy: crossfilterOver(), onFailure: () => {} };
    expect(simulating(options, path)).toBe(true);
    expect(simulating(options, { ...path, bound: true })).toBe(false);
    expect(simulating({ ...options, simulate: false }, path)).toBe(false);
    expect(simulating({ ...options, simulate: true }, { ...path, bound: true })).toBe(false);
    expect(simulating(options, null)).toBe(false);
  });
});
