import {
  ComponentHarness,
  type By,
  type HarnessEnvironment,
  type TestElement,
  type HarnessQuery,
} from "../environment";
import { ChartHarness } from "./chart";

/** How long a drag is given to move the range before it is made again. */
const AGAIN = 3_000;

/**
 * **A `ChartTimeline`**: a chart, found by its title and brushed in data as `ChartHarness` brushes
 * one, plus what `design/timeline` names for a test to read — play and pause are one button,
 * `aria-pressed` while it plays, and the brushed range is a group whose `aria-valuetext` reads
 * *1950 – 1960*.
 */
export class TimelineHarness extends ComponentHarness {
  static readonly by: By = { role: "figure" };

  static with(options: {
    title: string | RegExp;
  }): HarnessQuery<TimelineHarness> {
    return {
      type: TimelineHarness,
      by: { role: "figure", name: options.title },
    };
  }

  private readonly chart: ChartHarness;

  constructor(env: HarnessEnvironment, host: TestElement) {
    super(env, host);
    this.chart = new ChartHarness(env, host);
  }

  /**
   * Brushes `[from, to]` on the time axis and waits for the range to read something else. A drag
   * that has not moved it in `AGAIN` ms is made again: a plot redrawn under the pointer (a query
   * answering after the chart first settled, which CI's slower runner shows and a laptop does not)
   * drops the gesture, as it would a reader's, who would simply brush again. Brushing the same
   * range twice is the same window, so the repeat cannot pass a window that one drag would not.
   * What would reverse it: a timeline that holds a gesture across a redraw; then one drag suffices.
   */
  async brush([from, to]: readonly [unknown, unknown]): Promise<void> {
    const before = await this.range();
    let dragged = 0;
    await this.env.until(async () => {
      if ((await this.range()) !== before) return true;
      if (Date.now() - dragged > AGAIN) {
        dragged = Date.now();
        await this.chart.brush({ x: [from, to] });
      }
      return false;
    }, "the timeline's range did not move");
  }

  /**
   * Lets the window go as a reader does, with a double click on the bars, and waits for it to read
   * none. Dispatched on the chart rather than pressed: the environment has no double click, and the
   * timeline listens for the DOM's own `dblclick`.
   */
  async clear(): Promise<void> {
    await this.host.evaluate((figure) => {
      figure
        .querySelector("[data-slot=chart]")
        ?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    }, null);
    await this.env.until(
      async () => (await this.range()) === null,
      "the timeline's window did not clear"
    );
  }

  /** Where the drawn window's ends are, in px from the band's left edge, and the band's width. */
  async window(): Promise<{
    left: number;
    right: number;
    width: number;
  } | null> {
    return this.host.evaluate((figure) => {
      const svg = figure.querySelector("svg");
      const brush = svg?.querySelector<SVGRectElement>("rect.selection");
      if (
        !svg ||
        !brush ||
        brush.style.display === "none" ||
        !brush.getAttribute("width")
      )
        return null;
      const band = svg.getBoundingClientRect();
      const box = brush.getBoundingClientRect();
      return {
        left: box.left - band.left,
        right: box.right - band.left,
        width: band.width,
      };
    }, null);
  }

  /**
   * Brushes `[from, to]` without waiting for the range to change: a window over every bar is
   * cleared, so its range may read what it read before, or nothing.
   */
  async brushAcross([from, to]: readonly [unknown, unknown]): Promise<void> {
    await this.chart.brush({ x: [from, to] });
  }

  /** The brushed range as the group reads it — *1950 – 1960* — or `null` with no window. */
  async range(): Promise<string | null> {
    const [group] = await this.host.find({ role: "group" });
    return group ? group.getAttribute("aria-valuetext") : null;
  }

  /** Starts playback and waits for the button to say so. */
  play(): Promise<void> {
    return this.transport(true);
  }

  pause(): Promise<void> {
    return this.transport(false);
  }

  private async transport(playing: boolean): Promise<void> {
    const button = await this.locatorFor(
      { role: "button", name: /^(play|pause)/i },
      "the timeline has no play button"
    )();
    const pressed = async () =>
      (await button.getAttribute("aria-pressed")) === "true";
    if ((await pressed()) === playing) return;
    await button.click();
    await this.env.until(
      async () => (await pressed()) === playing,
      playing ? "the timeline did not start" : "the timeline did not stop"
    );
  }
}
