import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ScrollArea } from "./scroll-area";

const parts = (container: HTMLElement) => ({
  content: container.querySelector<HTMLElement>('[data-slot="scroll-area-content"]')!,
  viewport: container.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]')!,
  horizontal: container.querySelector('[data-slot="scroll-area-scrollbar"][data-orientation="horizontal"]'),
  vertical: container.querySelector('[data-slot="scroll-area-scrollbar"][data-orientation="vertical"]'),
});

describe("a scroll area's orientation", () => {
  it("vertical drops Ark's fit-content floor and the horizontal scrollbar", () => {
    const { container } = render(
      <ScrollArea orientation="vertical">
        <p className="whitespace-nowrap">A finding whose message is longer than its panel</p>
      </ScrollArea>,
    );
    const { content, viewport, horizontal, vertical } = parts(container);
    expect(content.style.minWidth).toBe("0px");
    expect(viewport.style.overflowX).toBe("hidden");
    expect(viewport.style.overflowY).toBe("auto");
    expect(horizontal).toBeNull();
    expect(vertical).not.toBeNull();
    expect(container.querySelector('[data-slot="scroll-area"]')!.getAttribute("data-orientation")).toBe(
      "vertical",
    );
  });

  it("both keeps them, as Ark ships it", () => {
    const { container } = render(<ScrollArea>wide</ScrollArea>);
    const { content, horizontal, vertical } = parts(container);
    expect(content.style.minWidth).toBe("fit-content");
    expect(horizontal).not.toBeNull();
    expect(vertical).not.toBeNull();
  });

  it("horizontal is a row, and a mouse wheel scrolls it sideways", () => {
    const { container } = render(
      <ScrollArea orientation="horizontal">
        <p className="whitespace-nowrap">A row of chips wider than its bar</p>
      </ScrollArea>,
    );
    const { viewport, horizontal, vertical } = parts(container);
    expect(viewport.style.overflowX).toBe("auto");
    expect(viewport.style.overflowY).toBe("hidden");
    expect(horizontal).not.toBeNull();
    expect(vertical).toBeNull();
    // jsdom lays nothing out: the row is made wider than its bar by hand.
    Object.defineProperty(viewport, "scrollWidth", { value: 600 });
    Object.defineProperty(viewport, "clientWidth", { value: 200 });
    const wheel = new WheelEvent("wheel", { deltaY: 80, cancelable: true });
    fireEvent(viewport, wheel);
    expect(viewport.scrollLeft).toBe(80);
    expect(wheel.defaultPrevented).toBe(true);
    // A sideways gesture is the browser's own.
    const side = new WheelEvent("wheel", { deltaX: 40, deltaY: 5, cancelable: true });
    fireEvent(viewport, side);
    expect(side.defaultPrevented).toBe(false);
  });
});
