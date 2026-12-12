import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { SHIPPED } from "./guard-corpus.js";

/**
 * **Every file is kebab-case** (`/docs/design/architecture`), as every file in Shark's registry is.
 *
 * Thirteen were not until 2026-12-11 — `CodeEditor.tsx`, `KanzoThemeProvider.tsx`,
 * `sortableHeader.tsx` among them — and the conventions page called that "drift", which is the word
 * for a rule nothing holds. This holds it: every file and every directory under every shipped
 * package's `src/`, tests included, since a test file is named after the module beside it.
 *
 * What it cannot prove: it reads names, not imports. A specifier spelled in another case than the
 * file it reaches is `forceConsistentCasingInFileNames`'s, in `tsconfig.base.json`, and `docs/` is
 * not scanned — its routes are Fumadocs' and its components are the site's, not the library's.
 */

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+(?:-[a-z0-9]+)*)*$/;

function walk(dir: string, root: string, out: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules") continue;
    const path = join(dir, entry.name);
    out.push(relative(root, path));
    if (entry.isDirectory()) walk(path, root, out);
  }
}

describe("file case", () => {
  const names: string[] = [];
  for (const { name, src } of SHIPPED) {
    const found: string[] = [];
    walk(src, src, found);
    names.push(...found.map((path) => `${name}/${path}`));
  }

  it("reads every shipped package", () => {
    expect(SHIPPED.length).toBeGreaterThanOrEqual(5);
    expect(names.length).toBeGreaterThan(200);
  });

  it("names every file and directory in kebab-case", () => {
    const offenders = names.filter((path) => !KEBAB.test(path.split("/").at(-1) ?? ""));
    expect(offenders, "rename these to kebab-case, as Shark's registry spells every file").toEqual([]);
  });
});
