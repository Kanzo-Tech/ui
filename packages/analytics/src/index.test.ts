import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * **The barrel is a client of Mosaic, not a second door to it.** mosaic-core and mosaic-sql are
 * reached through `@kanzo-tech/mosaic` (`@kanzo-tech/ui`'s `mosaic-public-api.test.ts` holds that
 * for every shipped file), and this package re-exports none of the door's names, so a host writes
 * each one way. A type leaves no runtime key, so the barrel's own specifiers are read as well.
 *
 * What it cannot see: a name the door does not export under the same key, re-exported here under
 * another.
 */
const BARREL = join(dirname(fileURLToPath(import.meta.url)), "index.ts");
const CORE = /^@uwdata\/mosaic-(core|sql)(\/|$)/;

describe("the analytics barrel", () => {
  it("passes none of Mosaic through, value or type", async () => {
    const analytics = (await import("./index.js")) as Record<string, unknown>;
    const mosaic = (await import("@kanzo-tech/mosaic")) as Record<string, unknown>;
    expect(Object.keys(analytics).filter((name) => name in mosaic)).toEqual([]);
    // The door's names, and vgplot's aggregates, which are the same functions.
    for (const name of ["Query", "count", "sql", "asc", "engine", "Selection", "relationOver"]) expect(analytics[name]).toBeUndefined();
    const named = ts.preProcessFile(readFileSync(BARREL, "utf8"), true, true).importedFiles.map((file) => file.fileName);
    expect(named.length, "the barrel's specifiers were read").toBeGreaterThan(10);
    expect(named.filter((name) => name === "@kanzo-tech/mosaic" || CORE.test(name))).toEqual([]);
  });
});
