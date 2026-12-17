import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TruncatedText } from "./truncated-text.js";

const LONG = "Number of contracts by awarding authority and procedure type in the last fiscal year";

/** jsdom lays nothing out; a line is "cut" when its content is wider than its box. */
function widths(scroll: number, client: number) {
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(scroll);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(client);
}

async function point(line: HTMLElement) {
  await act(async () => {
    fireEvent.pointerMove(line);
    fireEvent.focus(line);
  });
}

describe("a line of a tile", () => {
  afterEach(() => vi.restoreAllMocks());

  it("shows the whole text in a tooltip when it is cut, and can be focused", async () => {
    widths(400, 100);
    render(<TruncatedText>{LONG}</TruncatedText>);
    const line = screen.getByText(LONG);
    expect(line.tabIndex).toBe(0);
    await point(line);
    expect((await screen.findByRole("tooltip")).textContent).toContain(LONG);
  });

  it("adds no tab stop and no tooltip when it fits", async () => {
    widths(100, 100);
    render(<TruncatedText>{LONG}</TruncatedText>);
    const line = screen.getByText(LONG);
    expect(line.hasAttribute("tabindex")).toBe(false);
    await point(line);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });
});
