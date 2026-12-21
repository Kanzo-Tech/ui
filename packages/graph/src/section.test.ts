import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { placementFrom, timelineFrom, titleFrom } from "./core/channels";
import type { Look } from "./core/types";
import { DEFAULT_LOOK, lookFrom } from "./render/graph-looks";
import { DEFAULT_SIM, simFrom } from "./render/graph-sim";
import { GRAPH_SECTION } from "./section";

/**
 * The axes, and the claim that makes them affordable.
 *
 * `design/graph` replaced a `choice` of three names — Nebula, Atlas,
 * Ink — with five axes, on the measurement that six of the ten fields separating two of those names
 * moved by 7–17%. The risk of that trade is **expressiveness**: a panel of axes that cannot draw the
 * pictures the names drew is a worse panel however honest its numbers are.
 *
 * So the three arrangements are written out here, once, as the guard rather than as source
 * constants. That is the whole of what those three tables were worth keeping — a claim that the
 * space still contains them — and it belongs where a claim gets checked.
 */
const NEBULA: Look = {
  size: [2, 8],
  link: { render: true, opacity: 0.42, width: 0.6, curve: 0, blend: true, fade: [200, 1400] },
  labels: "hovered",
  vignette: true,
  grid: true,
};
const ATLAS: Look = {
  size: [2, 8],
  link: { render: true, opacity: 0.42, width: 0.6, curve: 0.12, blend: false, fade: [200, 1400] },
  labels: "top",
  vignette: false,
  grid: true,
};
const INK: Look = {
  size: [4, 13],
  link: { render: true, opacity: 0.28, width: 0.5, curve: 0, blend: false, fade: [200, 1400] },
  labels: "visible",
  vignette: false,
  grid: true,
};

describe("the look axes", () => {
  it("still draws the three pictures the three names drew", () => {
    // Nebula's links are additive AND straight — the default curve has to be turned off, which is
    // the one thing the list of names hid: two of its members differed in two link fields at once.
    expect(
      lookFrom({ edges: "straight", "additive-links": "true", labels: "hovered", vignette: "true" }),
    ).toEqual(NEBULA);
    expect(lookFrom({ edges: "curved", labels: "top" })).toEqual(ATLAS);
    expect(lookFrom({ marks: "legible", edges: "straight", labels: "visible" })).toEqual(INK);
  });

  it("draws what a graph drew before any of this existed, when nothing is stored", () => {
    expect(lookFrom()).toEqual(ATLAS);
    expect(DEFAULT_LOOK).toEqual(ATLAS);
  });

  it("declines a value it did not offer, rather than reading it", () => {
    // A stored value outside the declaration is the case `resolveSectionPref` exists for, and a
    // reader that trusted storage would paint an option this section never published.
    expect(lookFrom({ marks: "enormous" })).toEqual(ATLAS);
    expect(lookFrom({ labels: "26" }), "a count is not a level").toEqual(ATLAS);
    expect(lookFrom({ edges: "bowed" })).toEqual(ATLAS);
    expect(lookFrom({ "additive-links": "yes" }).link.blend, "only `true` is on").toBe(false);
  });

  it("simulates what a graph simulated before any of this existed, when nothing is stored", () => {
    const sim = { gravity: 0.14, repulsion: 1.1, linkSpring: 0.6, linkDistance: 18, friction: 0.86, cluster: 0.1 };
    expect(simFrom()).toEqual(sim);
    expect(DEFAULT_SIM).toEqual(sim);
    expect(simFrom({ gravity: "not a number" })).toEqual(sim);
  });

  it("declares every axis a reader reads, and exactly one reader reads each", () => {
    // The manifest and the three readers are four lists that have to stay one. A key declared and
    // read by nobody is a control that changes nothing; a key read and declared by nobody is a value
    // no panel can set; and a key two readers answer to is one word for two things. None of the
    // three fails anywhere else.
    //
    // The other legal value is derived from the declaration rather than typed here, so an axis added
    // to the manifest is covered by this the day it lands. A key is read where its `when` holds —
    // the columns under the mode that uses them — so that is where it is changed, against columns
    // already chosen, which is the only state in which picking a mode changes anything.
    type Decl = (typeof GRAPH_SECTION.prefs)[keyof typeof GRAPH_SECTION.prefs];
    const other = (decl: Decl): string => {
      if (decl.kind === "toggle") return String(decl.default !== "true");
      if (decl.kind === "choice") {
        if (!Array.isArray(decl.options)) return "another-column";
        const options: readonly { value: string }[] = decl.options;
        const option = options.find((o) => o.value !== decl.default);
        if (!option) throw new Error("a choice with one option is not a choice");
        return option.value;
      }
      const from = Number.parseFloat(decl.default);
      return String(from + decl.step <= decl.max ? from + decl.step : from - decl.step);
    };

    const declared = Object.entries(GRAPH_SECTION.prefs) as [string, Decl][];
    expect(declared.length, "the section declares nothing").toBeGreaterThan(0);
    const readers = { look: lookFrom, sim: simFrom, placement: placementFrom, title: titleFrom, timeline: timelineFrom };
    for (const [key, decl] of declared) {
      const when: Record<string, string> = {
        "x-by": "a-column",
        "y-by": "a-column",
        "cluster-by": "a-column",
        ...("when" in decl && "eq" in decl.when ? { [decl.when.pref]: decl.when.eq } : {}),
      };
      const reading = Object.entries(readers).filter(
        ([, read]) => JSON.stringify(read({ ...when, [key]: other(decl) })) !== JSON.stringify(read(when)),
      );
      expect(reading.length, `"${key}" is declared and nobody reads it`).toBeGreaterThan(0);
      expect(reading.map(([name]) => name), `"${key}" is read by more than one reader`).toHaveLength(1);
    }
  });
});

describe("where the points come from", () => {
  it("places by nothing until the reader picks a mode, and keeps the other mode's columns", () => {
    expect(placementFrom()).toEqual({});
    const stored = { "x-by": "lon", "y-by": "lat", "cluster-by": "kind" };
    expect(placementFrom({ ...stored, placement: "force" })).toEqual({});
    expect(placementFrom({ ...stored, placement: "map" })).toEqual({ x: "lon", y: "lat" });
    expect(placementFrom({ ...stored, placement: "clustered" })).toEqual({ cluster: "kind" });
  });

  it("reads a cleared column as unbound", () => {
    expect(placementFrom({ placement: "map", "x-by": "lon", "y-by": "" })).toEqual({ x: "lon" });
  });
});

describe("what a vertex is named by", () => {
  it("is the chosen column, and a cleared one names a vertex by its identity", () => {
    expect(titleFrom({ "title-by": "name" })).toBe("name");
    expect(titleFrom({ "title-by": "" })).toBeUndefined();
  });
});

describe("the tokens", () => {
  it("declares only tokens the canvas reads", () => {
    // `point-ring-hover` was declared, documented and read by nothing; a theme setting it changed no
    // pixel. A read is the token's custom property or its declaration, in a module that is not a test.
    const src = dirname(fileURLToPath(import.meta.url));
    const modules = (readdirSync(src, { recursive: true }) as string[])
      .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && name !== "section.ts")
      .map((name) => readFileSync(join(src, name), "utf8"));
    for (const name of Object.keys(GRAPH_SECTION.tokens)) {
      const read = modules.some((text) => text.includes(`--graph-${name}`) || text.includes(`tokens.${name}`));
      expect(read, `"${name}" is declared and nothing reads it`).toBe(true);
    }
  });
});
