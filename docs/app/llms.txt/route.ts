import { llms } from "fumadocs-core/source";
import { source } from "@/lib/source";

/**
 * llmstxt.org-style index, generated from the live page tree.
 *
 * The tree — not `getPages()` — because the tree is where `meta.json`'s curated order lives.
 * Sorting the flat page list alphabetically discarded it: `Controls` and `Building a form` did
 * not lead Forms, and the `---Text---` / `---Choice---` structure that makes a 30-page group
 * navigable was lost entirely. This file's whole audience is machines, and a machine reading a
 * list has nothing but the order to tell it where to start.
 *
 * It also means there is no second list to keep true: a group's title and position come from its
 * own `meta.json`, so adding or renaming one needs no edit here. `llms()` walks that tree for us;
 * this file used to walk it by hand, which was a second implementation of one idea.
 */

export const revalidate = false;

const INTRO =
  "A domain-free component library built on Ark UI + Tailwind, token-themed. Ark supplies behaviour and accessibility; Kanzo adds the styled vocabulary, layout shells, and full-arrangement showcases. `kebab-case` names are the vendored primitives; `PascalCase` are the pre-assembled conveniences built on top.";

/**
 * The advertised origin.
 *
 * `new URL(request.url).origin` alone is the internal one: behind any reverse proxy the host is
 * whatever the app is bound to, so a deployed file happily advertises `http://0.0.0.0:3000/…` —
 * and a crawl of a dev server advertises `localhost`. `NEXT_PUBLIC_SITE_URL` is the answer for a
 * production build; the forwarded headers are the fallback; the request URL is the last resort,
 * which is exactly right in local development.
 */
function siteOrigin(request: Request) {
  const configured = process.env.NEXT_PUBLIC_SITE_URL;
  if (configured) return configured.replace(/\/+$/, "");

  const host = request.headers.get("x-forwarded-host");
  if (host) {
    const proto = request.headers.get("x-forwarded-proto") ?? "https";
    return `${proto}://${host}`;
  }

  return new URL(request.url).origin;
}

export function GET(request: Request) {
  const origin = siteOrigin(request);
  const index = llms(source);

  const out = [
    "# Kanzo UI",
    "",
    `> ${INTRO}`,
    "",
    `Paths below are relative to ${origin}. Append \`.mdx\` to any page URL for its Markdown source — e.g. ${origin}/docs/actions/button.mdx.`,
    "",
    ...source.pageTree.children.map((node) => index.indexNode(node)),
    "",
    // Without this block an agent handed the file cannot write a correct import for a data table
    // or a chart: the page list says what exists, never where it is imported from.
    "## Packages and entry points",
    "",
    "- `@kanzo-tech/ui` — every component. Add `@import \"tailwindcss\"; @import \"@kanzo-tech/ui/tailwind.css\";` to the Tailwind v4 stylesheet and wrap the app in `KanzoThemeProvider`.",
    "- `@kanzo-tech/ui/table` — the connected data table. Needs `@tanstack/react-table`.",
    "- `@kanzo-tech/analytics` — the charts, dashboards and their filters, each a Mosaic client drawn with `@kanzo-tech/ui`. Needs `@kanzo-tech/mosaic`, `@kanzo-tech/graphar`, `@uwdata/vgplot`, `@uwdata/mosaic-plot`, `@uwdata/mosaic-core`, `@uwdata/mosaic-sql`, `@tanstack/react-table` and `valibot`.",
    "- `@kanzo-tech/ui/editor` — the CodeMirror editors. Needs `@codemirror/*` and `@lezer/highlight`.",
    "- `@kanzo-tech/theme` — tokens, the theme files, the axis table, the value types. No React. Installed with the library.",
    "- `@kanzo-tech/mosaic` — the Mosaic coordinator and clauses, without React, and at `@kanzo-tech/mosaic/engine` the page's one DuckDB-WASM `engine()`. The one door to Mosaic: `@kanzo-tech/analytics` re-exports none of it.",
    "- `@kanzo-tech/ai` — `AssistProvider` + `Assist` (a model proposes a field's value: ghost text in a `Textarea`, chips under an `Input` or `TagsInput`) and `Chat` + `useAgentChat` (a whole conversation: markdown, reasoning, tool calls, composer; it keeps what the agent threw). Needs `ai` and `@ai-sdk/react`. Add `@import \"@kanzo-tech/ai/tailwind.css\";`.",
    "- `@kanzo-tech/llm` — no React: `stream` and `generate`, the two doors every model call goes through, each asking once; `localModel(id?)`, from `@kanzo-tech/llm/local`, a model in the page resolved through one provider registry — `setLocalProvider(localProvider({ baseURL }))` serves every model the host lists in WebLLM's `AppConfig` at `<baseURL>/app-config.json`; `scriptedModel`, from `@kanzo-tech/llm/testing`, the one model double. Nothing of the AI SDK is re-exported: import `ToolLoopAgent`, `tool` and the message types from `ai`.",
    "- `@kanzo-tech/graph` — a fossil corpus the host attached with fossil's `open`, read on the page's `engine()` — its own reads with their signal, its filter as one Mosaic client — and drawn with cosmos.gl; `GraphRoot from engine` is the facade. Every peer is required.",
    "- `@kanzo-tech/auth` — the person behind the platform's edge (oauth2-proxy), read from the forwarded Keycloak access token, and role evaluation; `/server` (`sessionReader`), and `/next` (`kanzoAuth`).",
    "- `@kanzo-tech/navigation` — the unsaved-changes guard; `/next` adapts the App Router.",
    "",
    "A component that needs one of those engines is two components: the presentational half on the root barrel, the connected half on the subpath. Theming is `data-*` attributes on `<html>` plus a light/dark class — never a wrapper element.",
    "",
  ];

  return new Response(out.join("\n"), {
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}
