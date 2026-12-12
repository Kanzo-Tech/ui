import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A package's README IS the top of its page on the site: one text, read on npm, on GitHub and here.
 *
 * Each page `<include>`s its package's `README.md`, and each README has the one template — a lead
 * sentence naming the package, then `In the chain`, `Reference`, `Installation` and `Example`, in
 * that order, with no H1 (the page's title is the frontmatter's, and a second would be the README
 * restating it). The package's `homepage` is that page, so npm's link lands where the rest of the
 * API is.
 *
 * Before this, the README and the page were two texts about one package, and they had drifted:
 * READMEs told a host to install peers a package no longer declared, and two still linked a design
 * route that had been deleted. A README that is included cannot drift from its page, and this test
 * is what keeps it included.
 *
 * What it cannot prove: that the README's install line names exactly the package's peers, or that
 * its example compiles. The lead and the four headings are checked; the prose under them is read.
 *
 * What would reverse it: a package with no page of its own — then the README is the whole reference
 * and the template's last section becomes its API.
 */
const repoRoot = join(import.meta.dirname, "..", "..");
const content = join(repoRoot, "docs", "content", "docs");
const SITE = "https://kanzo-tech.github.io/ui";
const TEMPLATE = ["In the chain", "Reference", "Installation", "Example"];

function pages(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return pages(path);
    return name.endsWith(".mdx") ? [path] : [];
  });
}

/** Every `<include>` of a package README, as `[package dir, page path]`. */
function inclusions(): [string, string][] {
  return pages(content).flatMap((page) =>
    [...readFileSync(page, "utf8").matchAll(/<include>([^<#]+)<\/include>/g)].flatMap(([, target]) => {
      const file = relative(repoRoot, resolve(dirname(page), target));
      const match = /^packages\/([^/]+)\/README\.md$/.exec(file);
      return match ? [[match[1], page] as [string, string]] : [];
    }),
  );
}

/** The site route a page is served at: `(root)` and `index` are not segments. */
function route(page: string): string {
  const segments = relative(content, page)
    .replace(/\.mdx$/, "")
    .split("/")
    .filter((s) => s !== "(root)" && s !== "index");
  return `/docs${segments.length ? `/${segments.join("/")}` : ""}`;
}

const published = readdirSync(join(repoRoot, "packages")).filter((dir) => {
  const manifest = JSON.parse(readFileSync(join(repoRoot, "packages", dir, "package.json"), "utf8"));
  return manifest.private !== true;
});

describe("a package's README is the top of its page", () => {
  const included = inclusions();

  it.each(published)("%s is included by exactly one page", (dir) => {
    expect(included.filter(([d]) => d === dir).map(([, page]) => relative(content, page))).toHaveLength(1);
  });

  it.each(published)("%s's homepage is that page", (dir) => {
    const page = included.find(([d]) => d === dir)?.[1];
    const manifest = JSON.parse(readFileSync(join(repoRoot, "packages", dir, "package.json"), "utf8"));
    expect(manifest.homepage).toBe(page && `${SITE}${route(page)}`);
  });

  it.each(published)("%s's README has the template", (dir) => {
    const manifest = JSON.parse(readFileSync(join(repoRoot, "packages", dir, "package.json"), "utf8"));
    const readme = readFileSync(join(repoRoot, "packages", dir, "README.md"), "utf8");
    // Outside code blocks: a `#` comment in a shell example is not a heading.
    const prose = readme.replace(/```[\s\S]*?```/g, "");
    expect(readme.startsWith(`\`${manifest.name}\` `), "opens with a sentence naming the package").toBe(true);
    expect(prose.match(/^# /m), "no H1: the page's title is the frontmatter's").toBeNull();
    expect([...prose.matchAll(/^## (.+)$/gm)].map(([, heading]) => heading)).toEqual(TEMPLATE);
  });
});
