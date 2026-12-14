import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO, ROOTS } from "./guard-corpus";

/**
 * **Every package that writes utilities ships the stylesheet entry that makes a host scan them.**
 *
 * Tailwind emits a utility only if a scanned source spells it. A package's classes live in its
 * `dist/`, inside a host's `node_modules`, which Tailwind never scans by itself, so each package
 * that writes classes carries `src/tailwind.css` with `@source "../dist/**\/*.js"` and the host
 * imports it after `ui`'s. `ui`, `ai` and `graph` did. `analytics` left `ui` with the charts and
 * without one: `ChartTimeline`'s band waits at `opacity-0` for `data-drawn:opacity-100`, no host
 * emitted the second, and the timeline drew its bars invisibly in keasy for as long as nobody
 * looked (2026-12-14). The idiom population (`guard-corpus.ts`) is the right one: a package that
 * declares `tailwind-variants` writes utilities.
 *
 * The docs site is a host, and the one this repository can check: its stylesheet imports every
 * entry.
 *
 * ## What this cannot prove
 *
 * - **That a host imports the entry.** keasy's `globals.css` is not in this repository; the
 *   package's README and changeset say the line, and that is all a library can do.
 * - **That `dist/` holds every class.** A class built from a template string at runtime is spelled
 *   nowhere a scan can read, here or in `ui`.
 *
 * **What would reverse it:** a package that writes utilities and is never installed beside `ui`'s
 * stylesheet — there is none — or Tailwind scanning `node_modules` dependencies on its own.
 */

const SOURCE = '@source "../dist/**/*.js";';

describe("every package that writes utilities ships its stylesheet entry", () => {
  for (const { name, src } of ROOTS) {
    it(`${name} ships src/tailwind.css, scanning its dist, in files and exports`, () => {
      const entry = join(src, "tailwind.css");
      expect(existsSync(entry), `${name}/tailwind.css`).toBe(true);
      expect(readFileSync(entry, "utf8")).toContain(SOURCE);
      const manifest = JSON.parse(readFileSync(join(dirname(src), "package.json"), "utf8")) as {
        name: string;
        files: string[];
        exports: Record<string, unknown>;
      };
      expect(manifest.files).toContain("src/tailwind.css");
      expect(manifest.exports["./tailwind.css"]).toBe("./src/tailwind.css");
    });
  }

  it("the docs site imports every entry", () => {
    const css = readFileSync(join(REPO, "docs/app/global.css"), "utf8");
    for (const { src } of ROOTS) {
      const { name } = JSON.parse(readFileSync(join(dirname(src), "package.json"), "utf8")) as { name: string };
      expect(css).toContain(`@import "${name}/tailwind.css";`);
    }
  });
});
