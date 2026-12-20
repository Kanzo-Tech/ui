import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EmptyDescription, EmptyRoot } from "@kanzo-tech/ui";
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from "./conversation.js";
import * as AI from "./index.js";

// jsdom reports zero for every layout measurement and never fires a ResizeObserver, so both halves
// of the pin have to be driven by hand: the box is defined onto the element, and the observer is
// replaced by one the test can trigger.
const callbacks = new Set<() => void>();
const realObserver = globalThis.ResizeObserver;

class FakeResizeObserver {
  constructor(private readonly callback: () => void) {
    callbacks.add(callback);
  }
  observe() {}
  unobserve() {}
  disconnect() {
    callbacks.delete(this.callback);
  }
}

beforeEach(() => {
  callbacks.clear();
  globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;
});

afterEach(() => {
  globalThis.ResizeObserver = realObserver;
});

const box = (el: HTMLElement, values: { scrollHeight: number; clientHeight: number; scrollTop: number }) => {
  Object.defineProperty(el, "scrollHeight", { configurable: true, value: values.scrollHeight });
  Object.defineProperty(el, "clientHeight", { configurable: true, value: values.clientHeight });
  Object.defineProperty(el, "scrollTop", {
    configurable: true,
    value: values.scrollTop,
    writable: true,
  });
};

/** The reader at the tail, then their wheel up to `scrollTop`: what releasing the pin takes. */
const scrollUp = (el: HTMLElement, values: { scrollHeight: number; clientHeight: number; scrollTop: number }) => {
  box(el, { ...values, scrollTop: values.scrollHeight - values.clientHeight });
  fireEvent.scroll(el);
  fireEvent.wheel(el, { deltaY: -100 });
  box(el, values);
  fireEvent.scroll(el);
};

const grow = (el: HTMLElement, scrollHeight: number) => {
  Object.defineProperty(el, "scrollHeight", { configurable: true, value: scrollHeight });
  act(() => {
    for (const callback of callbacks) callback();
  });
};

const Harness = () => (
  <Conversation>
    <ConversationContent>
      <p>a message</p>
    </ConversationContent>
    <ConversationScrollButton />
  </Conversation>
);

const scrollButton = () => screen.queryByRole("button", { name: "Scroll to the latest message" });

describe("Conversation", () => {
  it("takes the pin back when the log stops overflowing, though nothing scrolled", () => {
    render(<Harness />);
    const viewport = screen.getByRole("log");

    scrollUp(viewport, { scrollHeight: 1000, clientHeight: 300, scrollTop: 200 });
    expect(scrollButton()).not.toBeNull();

    // The panel grows past its content: no scroll event, only a resize.
    Object.defineProperty(viewport, "clientHeight", { configurable: true, value: 1000 });
    Object.defineProperty(viewport, "scrollTop", { configurable: true, value: 0, writable: true });
    act(() => {
      for (const callback of callbacks) callback();
    });
    expect(scrollButton()).toBeNull();
  });

  it("follows the tail while the reader is at it", () => {
    render(<Harness />);
    const viewport = screen.getByRole("log");

    box(viewport, { scrollHeight: 1000, clientHeight: 300, scrollTop: 700 });
    fireEvent.scroll(viewport);
    expect(scrollButton()).toBeNull();

    grow(viewport, 1400);
    expect(viewport.scrollTop).toBe(1400);
  });

  // The defect this component exists for: the naive effect follows the tail unconditionally, so a
  // reader who scrolled up is dragged back down by every token.
  it("releases the pin the moment the reader scrolls up, and stays released while it grows", () => {
    render(<Harness />);
    const viewport = screen.getByRole("log");

    scrollUp(viewport, { scrollHeight: 1000, clientHeight: 300, scrollTop: 100 });
    expect(scrollButton()).not.toBeNull();

    grow(viewport, 1400);
    expect(viewport.scrollTop).toBe(100);
  });

  // A reader who scrolled up and then asked again: the question they sent is below the fold.
  it("takes the pin back when a message is added, though the reader had scrolled up", async () => {
    const Messages = ({ n, streamed = 0 }: { n: number; streamed?: number }) => (
      <Conversation>
        <ConversationContent>
          <ul>
            {Array.from({ length: n }, (_, i) => (
              <li key={i}>
                message {i}
                {i === n - 1 && streamed > 0 && <span>{"token ".repeat(streamed)}</span>}
              </li>
            ))}
          </ul>
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>
    );
    const { rerender } = render(<Messages n={1} />);
    const viewport = screen.getByRole("log");

    scrollUp(viewport, { scrollHeight: 1000, clientHeight: 300, scrollTop: 100 });
    expect(scrollButton()).not.toBeNull();

    Object.defineProperty(viewport, "scrollHeight", { configurable: true, value: 1400 });
    rerender(<Messages n={2} />);
    await act(async () => {});

    expect(viewport.scrollTop).toBe(1400);
    expect(scrollButton()).toBeNull();

    // Released again, and the answer streams inside the last message: that is growth, not a message.
    scrollUp(viewport, { scrollHeight: 1400, clientHeight: 300, scrollTop: 200 });
    expect(scrollButton()).not.toBeNull();
    rerender(<Messages n={2} streamed={3} />);
    await act(async () => {});
    expect(viewport.scrollTop).toBe(200);
  });

  // ui#253: a smooth scroll towards the tail passes through positions short of it, and the answer
  // grows under it as it goes. Neither is the reader leaving the tail.
  it("holds the pin through a scroll towards the tail while the content grows", () => {
    render(<Harness />);
    const viewport = screen.getByRole("log");
    box(viewport, { scrollHeight: 1000, clientHeight: 300, scrollTop: 700 });
    fireEvent.scroll(viewport);

    grow(viewport, 1600);
    expect(viewport.scrollTop).toBe(1600);
    // The animation's next frames land short of the new end, even above where it was: no hand did it.
    for (const top of [1100, 1200, 1250]) {
      box(viewport, { scrollHeight: 1600, clientHeight: 300, scrollTop: top });
      fireEvent.scroll(viewport);
    }
    expect(scrollButton()).toBeNull();

    grow(viewport, 1900);
    expect(viewport.scrollTop).toBe(1900);
  });

  it("re-pins on the button, which then goes away and the tail is followed again", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const viewport = screen.getByRole("log");

    scrollUp(viewport, { scrollHeight: 1000, clientHeight: 300, scrollTop: 100 });

    const button = scrollButton();
    expect(button).not.toBeNull();
    await user.click(button as HTMLElement);

    expect(viewport.scrollTop).toBe(1000);
    expect(scrollButton()).toBeNull();

    grow(viewport, 1800);
    expect(viewport.scrollTop).toBe(1800);
  });

  it("names its parts, and the zero state is ui's EmptyRoot rather than a part of its own", () => {
    render(
      <Conversation>
        <ConversationContent>
          <EmptyRoot>
            <EmptyDescription>Ask about your data</EmptyDescription>
          </EmptyRoot>
        </ConversationContent>
      </Conversation>,
    );

    const root = document.querySelector("[data-slot=conversation]");
    expect(root?.getAttribute("data-slot")).toBe("conversation");
    expect(screen.getByRole("log").getAttribute("data-slot")).toBe("conversation-content");
    expect(screen.getByRole("log").querySelector("[data-slot=empty]")?.textContent).toBe(
      "Ask about your data",
    );
    // `ConversationEmpty` was a centred `flex-1` column with a measure: `EmptyRoot` and
    // `EmptyHeader` exactly, under a second name.
    expect((AI as Record<string, unknown>).ConversationEmpty).toBeUndefined();
  });
});
