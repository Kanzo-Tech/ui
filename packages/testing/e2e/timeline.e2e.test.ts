import { chromium, type Browser, type Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FilterBarHarness, playwright, TimelineHarness, type HarnessEnvironment } from "../src";

/**
 * `ChartTimeline`'s window in Chromium, on the docs' example of it (`/docs/analytics/charts`, a
 * timeline over the sightings' hour under the page's filter bar): what jsdom cannot hold, because a
 * brush is drawn through the chart's own scale. The behaviour is Cosmograph's timeline, the
 * reference the owner named on 2026-12-23: a window over every bar filters nothing, a window can
 * always be let go, and its ends stay in the band.
 */

const ORIGIN = process.env.KANZO_DOCS_URL ?? "http://localhost:3100";
const CHARTS = `${ORIGIN}/docs/analytics/charts`;
const TITLE = "Sightings by hour";

let browser: Browser;
let page: Page;
let env: HarnessEnvironment;

beforeAll(async () => {
  browser = await chromium.launch();
});

afterAll(async () => {
  await browser?.close();
});

beforeEach(async () => {
  page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  env = await playwright(page, { timeout: 30_000 });
  await page.goto(CHARTS);
});

afterEach(async () => {
  await page?.close();
});

/** The filter bar in the timeline's own example, not another example's on the page. */
async function parts() {
  const timeline = await env.getHarness(TimelineHarness.with({ title: TITLE }));
  const bar = await env.getHarness(FilterBarHarness);
  return { timeline, bar };
}

const hasHour = async (bar: FilterBarHarness) => (await bar.chips()).some((chip) => chip.includes("hour"));

describe("ChartTimeline's window", () => {
  it("clears a window brushed over every bar, which filters nothing, and then takes a new one", async () => {
    const { timeline, bar } = await parts();
    await timeline.brush([6, 12]);
    await timeline.brushAcross([0.1, 23.9]);
    await expect.poll(() => timeline.range(), { timeout: 30_000 }).toBeNull();
    expect(await hasHour(bar)).toBe(false);
    await timeline.brush([6, 12]);
    expect(await timeline.range()).not.toBeNull();
  });

  it("lets a window go on a double click, and its chip with it", async () => {
    const { timeline, bar } = await parts();
    await timeline.brush([6, 12]);
    await expect.poll(() => hasHour(bar), { timeout: 30_000 }).toBe(true);
    await timeline.clear();
    await expect.poll(() => hasHour(bar), { timeout: 30_000 }).toBe(false);
  });

  it("lets a window go when its chip is removed", async () => {
    const { timeline, bar } = await parts();
    await timeline.brush([6, 12]);
    await bar.remove("hour");
    await expect.poll(() => timeline.range(), { timeout: 30_000 }).toBeNull();
    expect(await timeline.window()).toBeNull();
  });

  it("keeps both ends of a window brushed to the axis's end inside the band", async () => {
    const { timeline } = await parts();
    await timeline.brush([12, 23.9]);
    const window = await timeline.window();
    expect(window).not.toBeNull();
    expect(window!.left).toBeGreaterThan(0);
    expect(window!.right).toBeLessThan(window!.width);
  });
  it("draws its bars once, at their width, so a first drag is not dropped with them", async () => {
    // Every svg the figure ever holds is tagged; Plot replaces its svg on each draw. Play mounted
    // after the first draw once narrowed the plot, and the bars were drawn three times.
    await page.addInitScript((title) => {
      const drawn = new Set<Element>();
      (window as unknown as { drawn: Set<Element> }).drawn = drawn;
      setInterval(() => {
        const figure = [...document.querySelectorAll("[role=figure]")].find((f) => f.getAttribute("aria-label") === title);
        const svg = figure?.querySelector("[data-slot=chart] svg");
        if (svg) drawn.add(svg);
      }, 5);
    }, TITLE);
    await page.reload();
    const { timeline } = await parts();
    await timeline.brush([6, 12]);
    expect(await page.evaluate(() => (window as unknown as { drawn: Set<Element> }).drawn.size)).toBe(1);
  });
});
