import { chromium, type Browser, type Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FilterBarHarness, playwright, TimelineHarness, type HarnessEnvironment } from "../src";

/**
 * `ChartTimeline`'s window in Chromium, on the docs' example of it (`/docs/analytics/charts`, a
 * timeline over the sightings' hour under the page's filter bar): what jsdom cannot hold, because a
 * brush is drawn through the chart's own scale. The behaviour is Cosmograph's timeline, the
 * reference the owner named on 2026-12-23: a window can always be let go, and its ends stay in the
 * band. A window over every bar stays and filters, as Mosaic's brush does (the owner, 2026-12-30).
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
  it("keeps a window brushed over every bar, with its chip, and lets it go on a double click", async () => {
    const { timeline, bar } = await parts();
    await timeline.brush([6, 12]);
    await timeline.brush([0.1, 23.9]);
    expect(await timeline.range()).toBe("0 – 23");
    await expect.poll(() => hasHour(bar), { timeout: 30_000 }).toBe(true);
    await timeline.clear();
    await expect.poll(() => hasHour(bar), { timeout: 30_000 }).toBe(false);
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
  it("reads a window brushed between hours as whole hours, the same in its chip, and play ends on it", async () => {
    // Brushed in data at 5.3 and 9.6, which no bar's edge is: the window sticks to the edges 5 and
    // 10 and holds the bars 5 to 9, so its readout and its chip read *5 – 9*, never *5.0 – 10.0*,
    // and play's last frame is the same window (keasy's bike share timeline, 2026-12-26).
    const { timeline, bar } = await parts();
    await timeline.brush([5.3, 9.6]);
    await expect.poll(() => timeline.range(), { timeout: 30_000 }).toBe("5 – 9");
    await expect.poll(async () => (await bar.chips()).find((chip) => chip.includes("hour")), { timeout: 30_000 }).toBe("hour 5 – 9");
    await timeline.play();
    const button = page.getByRole("figure", { name: TITLE }).getByRole("button", { name: /^(Play|Pause) time$/ });
    await expect.poll(async () => (await button.getAttribute("aria-pressed")) === "false", { timeout: 30_000 }).toBe(true);
    expect(await timeline.range()).toBe("5 – 9");
    expect((await bar.chips()).find((chip) => chip.includes("hour"))).toBe("hour 5 – 9");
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
