# Kanzo UI — read this first

## Three standing constraints

1. **No legacy, no backwards compatibility, no deprecation shims.** Rename and delete outright — an
   alias is permanent and a clean rename is free. A document that hedges on compatibility is wrong.
   **It holds after publishing.** Releases have gone out since `v0.1.0` on 2026-08-27 (`git tag`
   has the rest), so a rename is a breaking change a changeset states in the consumer's words. It
   is still taken. What would reverse it is a consumer we cannot ask to edit an import: an installed
   base large enough that the cost of the edit lands on people who did not choose it. There is none
   at `0.x`, and the day there is, this paragraph is the thing that changes.
2. **Minimal and generic.** The fundamental pieces to grow from, not a catalogue of conveniences.
   **Before adding a way to express something, grep for the ways it is already expressed.**
   Collapsing two or three implementations of one idea is among the most common commits here —
   `git log --oneline` and read the subjects if you want the shape of it.
3. **Any decision may be reopened.** Every rule ends with the evidence that would reverse it —
   *what would reverse it* — written **beside the code that enforces it**: the module's doc comment,
   or the guard test that fails when the code stops matching. Where the honest answer is nothing, it
   says nothing and says why. Reopening is editing that comment, not winning an argument again. A
   rule written without it is unfinished. The longer arguments are commit messages, not pages.

## Where the rules are

- `docs/content/docs/(root)/philosophy.mdx` — what the system is: the axes, the layers, the layout
  tree, the engine and naming rules, the taxonomy test, admission, the client boundary. It is a
  page on the site (`/docs/philosophy`), and it is the only copy: there is no `DESIGN.md`.
- `docs/content/docs/(root)/conventions.mdx` — how to write a file: the reference and what overrules
  it, structure and props, naming, comments, tests and what a guard owes. It is a page on the site
  (`/docs/conventions`), and it is the only copy: there is no `CONVENTIONS.md`. The half a consumer
  also needs is on the pages beside it — the recipe and the recipe/inline line on `styling.mdx`,
  the token vocabulary on `theming.mdx`.
- `docs/content/docs/design/index.mdx` — ONE page behind the maintainers' divider (`/docs/design`):
  which reference decides each layer, the layer table `package-layers.test.ts` reads, every departure
  from a reference with its measure, and the size gauges with their raises. Nothing else goes there,
  and there is no `decisions/`. The twenty-eight pages it replaced are git history: a comment citing
  `design/<page>` means `git show fffe078:docs/content/docs/design/<page>.mdx`. Do not restore them;
  a reason goes beside its code.
  - Two spellings in a *Held by* line are machine-checked by
    `packages/ui/src/documented-evidence.test.ts`: a test cited by its **quoted title** must be a
    real `it()` in the file beside it, and `` `!Name` `` declares that the cited file asserts `Name`
    is off `@kanzo-tech/ui`'s barrel. Write the second one whenever an argument depends on an
    absence — the outward-reaching sentence is the only kind that has ever rotted here.
- The repo-wide guard tests are the rules nobody should have to remember. **Read the file, not a
  summary of it** — each carries its own reasoning, and each says what it cannot prove.
  `packages/ui/src/guard-corpus.ts` is what "repo-wide" means: the appearance and boundary
  guards scan every package that declares `tailwind-variants` (`ui` and `ai` today) and report
  `<package>/<path under src>`. A second population, `READERS` (every published package's `src/`
  plus `docs/`), is what `theme-tokens.test.ts` checks: every token read resolves in every theme.
  Widen that corpus; never copy a guard into a second package.
  **They are the `*.test.ts` files beside the source they scan** — `packages/ui/src` and
  `packages/theme/src` — and there is deliberately no list of them here: `ls` is current and a
  transcription is not. The three things a guard owes are on `/docs/conventions`.

## Four one-way doors

- **Optional peers never enter the root barrel.** `/editor` and `/table` exist for that, and the
  charts are a package of their own, `@kanzo-tech/analytics`. A static import of an optional peer from `index.tsx` breaks `import { Button }` for
  everyone who did not install it.
- **Theme attributes go on `<html>`.** Ark's overlays portal to `document.body`, outside any
  wrapper, and density sets the root font-size the whole `rem` scale resolves against.
- **A theme is source, not output.** `packages/theme/themes/*.css` and `tokens.css` are
  hand-written; only `themes.css` and `theme-data.json` are generated. There is no colour
  derivation — see `design/colour`.
- **Exactly one `<main>` per page**, owned by `ShellMain`. `SidebarInset` is a neutral `<div>`.

## Working here

- **Build before typechecking.** Packages typecheck against each other's emitted `.d.ts`, so
  `pnpm typecheck` on a clean tree cannot resolve `@kanzo-tech/theme` at all. `docs/` consumes
  `dist/` for the same reason: a rename typechecks clean while the docs build fails.
- Before calling work done, in this order: `pnpm build`, `typecheck`, `lint`, `check:generated`,
  `test`, `size`, then `pnpm --filter @kanzo-tech/docs build` and `publint` — `pnpm verify` runs
  exactly that list. The docs build is the RSC fixture, and the only thing that *evaluates* the
  client boundary — Vite ignores the directive entirely. Nothing installs the packed tarballs, so
  a defect that lives only in `dist/` (a lost `"use client"`, an optional peer reached from a root
  barrel) is caught by no gate.
  - **Every step passes on a clean tree, so treat any failure as yours.** On `size` what you owe is
    that your change did not make it worse — note the figure before and after, and raise a limit
    only as a decision, never quietly.
- Do not hand-edit generated files. `check:generated` regenerates `themes.css` and
  `theme-data.json` and fails on a diff.
- **One changeset per change a consumer can see**, in the consumer's words. The tag decides the
  version, so a changeset is only release notes: it is copied onto the GitHub Release and deleted
  when that release ships (`.changeset/README.md`). There is no `CHANGELOG.md`. The *reason* goes
  beside the code, and in the commit message.
- Other sessions write to this checkout, and `.claude/worktrees/` holds further full copies of the
  repository. Attribute a stray edit before acting on it, commit by explicit path, and exclude
  those worktrees from any repo-wide count.
