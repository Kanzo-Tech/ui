import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * What "repo-wide" means, in one place, for every guard that claims it.
 *
 * Every one of them used to open with `const SRC = dirname(fileURLToPath(import.meta.url))` and walk
 * from there — which is `packages/ui/src` and nothing else. That was true enough to be invisible
 * while `ui` was the only package with components in it. `@kanzo-tech/ai` shipped ten modules that
 * no guard had ever read a line of, and one of the appearance guards said so in its own blind-spot
 * section while every reader took `CLAUDE.md`'s "the repo-wide guard tests" at face value.
 *
 * The fix is a corpus, not one copy of a rule per package. A second `no-literal-hues.test.ts` under
 * `packages/ai` would be the shape this repository collapses on sight, and it would rot the first
 * time somebody edited one copy. How many guards import this module is not written down here for the
 * same reason the corpus is not: `grep -rl 'from "./guard-corpus"'` is current and a transcription
 * is not — the last count that lived in this sentence was wrong within two packages of being typed.
 *
 * ## Which packages are in, and why that is derived rather than listed
 *
 * **A package is scanned when it declares `tailwind-variants` as a dependency.** That is the tell
 * that it writes appearance in this house's idiom — a `tv()` recipe over token-backed utilities —
 * and it is the exact population every one of these rules is about. It selects `ui`, `ai`,
 * `graph` and `analytics`, and rejects the rest, each for a reason that is the right reason and not
 * an accident of the filter:
 *
 * · `@kanzo-tech/theme` ships `tokens.css`, the theme catalogue and an axis table. No JSX, no
 *   classes, and what colour it holds is either hand-written source (`themes/*.css`) or generated —
 *   `pnpm check:generated` and `themes.test.ts` are what hold it, not a scan of `.ts` under `src/`.
 * · `@kanzo-tech/mosaic` is the Mosaic conversation without React: five modules, no JSX, and
 *   `className` appears nowhere in it.
 * · `@kanzo-tech/graph` was rejected here when it drew with WebGL and wrote classes in one file, on a
 *   judgement this docblock said would expire the moment that file grew. It grew — the parts wrote
 *   their appearance in dozens of `className`s, with no recipe, physical `left-0` and arbitrary
 *   sizes, seen by no guard — and on 13 October 2026 it declared `tailwind-variants` and joined by
 *   the rule, not by an exception (`/docs/design/graph`, *The parts are under the guards*).
 * · `@kanzo-tech/auth` draws nothing at all. Its one component, `Gate`, renders `children` or does
 *   not; there is no element in the package that could carry a class. `tailwind-variants` is
 *   deliberately absent from its manifest and its `//peers` note says so, so the day somebody gives
 *   it a screen the dependency arrives with the screen and the package joins this corpus by itself.
 * · `@kanzo-tech/navigation` (added 2026-09-30, after the measurement above) draws nothing either:
 *   a hook, two listeners and `next/link` passed through. Its confirm dialog is the product's, and
 *   its `//peers` note carries the same sentence as auth's.
 *
 * The alternative — "every publishable package's `src`" — reads better and is wrong: it takes
 * `theme` with it, and the first thing it would do is fail on the package whose job is the thing
 * being banned. (It used to take `@kanzo-tech/palette` too — thirteen stages of colour derivation,
 * hues written as numbers, `no-literal-hues` reporting the whole package as one long violation. That
 * package is deleted, and its guards with it; the argument survives it.)
 *
 * ## What a reported path looks like
 *
 * `ui/simples/button.tsx`, `ai/message.tsx`: the package's **workspace directory name**, then the
 * path under that package's `src/`. A bare `simples/button.tsx` was unambiguous while there was one
 * root and is not now, and `packages/ui/src/simples/button.tsx` is four segments of ceremony on
 * every line of every failure message. {@link label} produces it and {@link resolvePath} inverts it,
 * so a pinned list in a guard is written in the same spelling its failures are.
 *
 * ## What this module cannot prove
 *
 * - **It reads manifests, not imports.** A package that writes Tailwind classes by hand without
 *   `tailwind-variants` is outside every scan and nothing says so. That was `graph`, until the
 *   judgement about its one file expired as it said it would.
 * - **It reads `src/`, and only `.ts`/`.tsx` under it.** A `tailwind.css` in either package is passed
 *   over by a filter rather than by a decision — see the note each guard carries about its own.
 * - **It cannot see a package that is not in `packages/`.** The workspace globs are `packages/*`,
 *   `docs` and `fixtures`; neither of the last two is a library, and neither is in scope for the idiom
 *   rules. `docs` IS in {@link READERS}, the wider population below, and the reason is on that
 *   constant; `fixtures` is test data and the door tests read it through, and reads no token.
 */

const HERE = dirname(fileURLToPath(import.meta.url));

export const REPO = resolve(HERE, "../../..");

export interface Root {
  /** The workspace directory name — `ui`, `ai`. The first segment of every path a guard reports. */
  readonly name: string;
  /** Absolute path to that package's `src/`. */
  readonly src: string;
}

/** The tell that a package writes appearance the way this repository does. See the docblock. */
const IDIOM = "tailwind-variants";

const rejected: string[] = [];

interface Published extends Root {
  readonly dependencies: Record<string, string>;
}

/**
 * Every shipped package with a `src/`, before the idiom filter.
 *
 * `packages/*` is one of the three globs in `pnpm-workspace.yaml`, read here as a directory listing:
 * the others are `docs` and `fixtures`, neither of them a library.
 */
const PUBLISHED: readonly Published[] = readdirSync(join(REPO, "packages"), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort()
  .flatMap((name): Published[] => {
    const dir = join(REPO, "packages", name);
    const manifest = join(dir, "package.json");
    if (!existsSync(manifest)) {
      rejected.push(`${name}: no package.json`);
      return [];
    }
    const pkg = JSON.parse(readFileSync(manifest, "utf8")) as {
      private?: boolean;
      dependencies?: Record<string, string>;
    };
    if (pkg.private === true) {
      rejected.push(`${name}: private, so nothing it contains is shipped`);
      return [];
    }
    const src = join(dir, "src");
    if (!existsSync(src)) {
      rejected.push(`${name}: has no src/`);
      return [];
    }
    return [{ name, src, dependencies: pkg.dependencies ?? {} }];
  });

/** Every package the idiom scans cover, derived from the workspace rather than hard-coded. */
export const ROOTS: readonly Root[] = PUBLISHED.filter((root) => {
  if (IDIOM in root.dependencies) return true;
  rejected.push(`${root.name}: does not depend on ${IDIOM}, so it writes no recipe`);
  return false;
}).map(({ name, src }) => ({ name, src }));

/**
 * The population for the one rule that is not about the idiom: **a custom property that is read
 * has to exist.** Every shipped package's `src/`, and `docs/`.
 *
 * The idiom filter above is right for the rules about how a recipe is written and wrong for this
 * one, and the failure that proved it is the reason this constant exists: `graph-canvas.tsx`
 * filled the lasso with `var(--brand-a5)`, a token the theme refoundation deleted, and it drew
 * BLACK in a host — an undefined property makes an SVG `fill` invalid, and `fill`'s initial value is
 * black. `graph` writes no `tv()` recipe, so no guard read a line of it. What a file reads from the
 * theme does not depend on how it spells its classes.
 *
 * **`docs` is in, and only here.** The showcases and examples are what a consumer copies, and two of
 * them were teaching deleted names (`bg-base-a5`, `var(--brand-a3)`) — a page that paints nothing
 * is a defect whether or not it ships in a tarball. It stays out of {@link ROOTS}: a showcase
 * deliberately hand-rolls what a recipe would own, and the idiom rules would be arguing with the
 * one place that is allowed to.
 *
 * `theme` is in as well, although it declares the vocabulary: its `src/` is TypeScript that READS
 * names (`categoricalColor` returns `var(--chart-N)`), and a read there resolves like any other.
 */
export const READERS: readonly Root[] = [
  ...PUBLISHED.map(({ name, src }) => ({ name, src })),
  { name: "docs", src: join(REPO, "docs") },
];

/**
 * The population for the rules about failure — that a wait ends and a failure reaches the host
 * (fossil's `/docs/design/failure`): every shipped package's `src/`. How a package draws has nothing
 * to do with whether it swallows a rejection, and the engine, the graph and auth draw no recipe.
 * `docs` is out: a showcase is not a surface a host receives a failure through.
 */
export const SHIPPED: readonly Root[] = PUBLISHED.map(({ name, src }) => ({ name, src }));

/**
 * A glob that silently matches nothing is worse than the two hard-coded paths it replaced, because
 * it reports the same green. Every assertion downstream of this module is an assertion of absence,
 * so an empty or halved corpus passes all of them — the throw is at import time so that the failure
 * arrives as six broken suites rather than six quiet passes.
 *
 * The floor is three, the packages that write recipes: a manifest edit that drops
 * `tailwind-variants` from `ai` or `graph` would otherwise take that package out of every scan
 * without a word. Raise it when a fourth joins.
 *
 * `one-meaning.test.ts` takes the same precaution from the other end, with `UNBUILT` and
 * `BUILD_FIRST`: a guard that reads an artefact says so when the artefact is not there.
 */
if (ROOTS.length < 3) {
  throw new Error(
    `The guard corpus resolved to ${ROOTS.length} package(s) — ${ROOTS.map((r) => r.name).join(", ") || "none"}.\n` +
      `Every rule built on it asserts an absence, so a shrunken corpus passes silently.\n` +
      `Rejected:\n  ${rejected.join("\n  ")}`,
  );
}
for (const needed of ["ui", "ai", "graph"]) {
  if (!ROOTS.some((root) => root.name === needed)) {
    throw new Error(`packages/${needed} is not in the guard corpus — the derivation is broken, not the tree`);
  }
}
for (const needed of ["ui", "graph", "mosaic", "auth"]) {
  if (!SHIPPED.some((root) => root.name === needed)) {
    throw new Error(`${needed} is not among the SHIPPED — the derivation is broken, not the tree`);
  }
}
for (const needed of ["ui", "graph", "docs"]) {
  if (!READERS.some((root) => root.name === needed)) {
    throw new Error(`${needed} is not among the READERS — the derivation is broken, not the tree`);
  }
}

/** `/Users/…/packages/ai/src/message.tsx` → `ai/message.tsx`. Throws rather than guessing. */
export function label(file: string): string {
  const root = READERS.find((r) => file === r.src || file.startsWith(r.src + sep));
  if (!root) throw new Error(`${file} is outside every scanned root — it cannot be reported`);
  return `${root.name}/${relative(root.src, file)}`;
}

/** The inverse, so a pinned list in a guard is spelled the way that guard's failures are. */
export function resolvePath(reported: string): string {
  const [name = "", ...rest] = reported.split("/");
  const root = READERS.find((r) => r.name === name);
  if (!root) {
    throw new Error(
      `"${reported}" names package "${name}", which is not in the corpus (${READERS.map((r) => r.name).join(", ")}).\n` +
        `A pinned entry that resolves to no root is an assertion about a file nobody is reading.`,
    );
  }
  return join(root.src, ...rest);
}

/** Build output and installed code, never source. The last three only occur under `docs/`. */
const SKIPPED = new Set(["node_modules", "dist", ".next", "out", ".source"]);

/**
 * Every source file in the corpus, absolute, ordered by the path a failure would report.
 *
 * Tests are excluded: they quote the very spellings the rules ban, on purpose, and several of them
 * assemble one at runtime to keep it out of Tailwind's scan.
 */
export function sourceFiles(extensions = /\.tsx?$/, roots: readonly Root[] = ROOTS): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (SKIPPED.has(entry.name)) continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (extensions.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) out.push(path);
    }
  };
  for (const root of roots) walk(root.src);
  return out.sort((a, b) => (label(a) < label(b) ? -1 : 1));
}

/**
 * Every subtree a scan has to reach, spelled as a path prefix: `ui/simples/`, `ui/table/`, `ai/`.
 *
 * This replaces the hand-written `LAYERS` array that four of these guards each kept a copy of. Those
 * arrays could only name what somebody remembered to add, which is the failure mode they existed to
 * prevent — a walk that stops descending reports the same green as a real pass, and so does a walk
 * that never learned about a directory added last week. Derived, a new layer and a new package are
 * both covered without an edit; the assertion is that each entry contributed at least one file, so
 * an empty directory added to the tree fails here rather than passing everywhere.
 *
 * A package with sources at the top of its `src/` contributes its bare name. `ai` is flat and that
 * is not drift — it has ten modules and no layer to sort them into, which is why the layer-shaped
 * rules in `logical-properties.test.ts` stay scoped to the package that has layers.
 */
export function subtrees(): string[] {
  const found: string[] = [];
  for (const root of ROOTS) {
    let loose = false;
    for (const entry of readdirSync(root.src, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === "dist") continue;
      if (entry.isDirectory()) found.push(`${root.name}/${entry.name}/`);
      else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) loose = true;
    }
    if (loose) found.push(`${root.name}/`);
  }
  return found.sort();
}

/**
 * The two assertions every one of these guards was making by hand, in the same words.
 *
 * A NUL byte makes `file(1)` and every `grep -I` treat a source file as binary and skip it in
 * silence; `charts/chart-inputs.tsx` held one, in the largest file of the layer with the most colour
 * in it. `readFileSync(…, "utf8")` reads it regardless, so none of these scans ever had that hole —
 * but the next reader reaches for grep first, and a corpus that lies to grep is worth failing on.
 * An empty file is the other half: a scan over nothing proves nothing.
 */
export function unreadable(files: string[]): { binary: string[]; empty: string[] } {
  return {
    binary: files.filter((f) => readFileSync(f).includes(0)).map(label),
    empty: files.filter((f) => readFileSync(f, "utf8").trim() === "").map(label),
  };
}

/**
 * A source file with its comments taken out, for every guard that asserts on code.
 *
 * Comments are prose, and prose quotes the very spellings these rules ban: a docblock reading
 * `role="list"` satisfied `list-semantics` on a file that never wrote the attribute, and a JSDoc
 * inside a `size: {}` block was read by `pressable-floor` as a variant. Six source-reading tests
 * kept their own copy of this, in three spellings; this is the strictest of them, and every one of
 * them passed unchanged on it.
 *
 * - A block comment becomes a space, not nothing, so the code either side of it cannot join into a
 *   token neither half wrote.
 * - A line comment goes wherever it starts on the line, not only at the start of one: the copies that
 *   anchored on `^\s*\/\/` read a trailing comment as code.
 * - A `//` right after a `:` is kept, so `https://` inside a string survives.
 *
 * It is a regex, not a parser, and what that cannot prove: a `//` or `/*` inside a string literal
 * (other than after a colon) is taken as the start of a comment and the rest is dropped, so a ban
 * written after one on the same line is not seen.
 */
export function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

/** {@link stripComments} over a file on disk — what a guard reads when it reads a corpus file. */
export function code(file: string): string {
  return stripComments(readFileSync(file, "utf8"));
}

// ── Chroma, for the guard that bans a hand-written hue ───────────────────────────────────────────
//
// The maths came here when `@kanzo-tech/palette` was deleted, as the twelve lines a guard actually
// needed from an eight-thousand-line package. It has now earned a second caller — the theme studio
// derives an ink from a fill with it — so it lives in `@kanzo-tech/theme` beside the thing it
// describes, and this file holds only the number that is the *guard's* and no one else's.

/**
 * Where a colour stops being a grey and starts being somebody's palette.
 *
 * `0.1` in OKLab chroma, and it is the number the retired package used — carried over rather than
 * re-picked, because moving it would silently change which literals the guard bites on and that
 * migration was not the place to re-argue it.
 */
export const CHROMA_FLOOR = 0.1;

export { oklch } from "@kanzo-tech/theme";
