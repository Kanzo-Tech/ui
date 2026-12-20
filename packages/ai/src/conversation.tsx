"use client";

import { ark } from "@ark-ui/react/factory";
import { ArrowDownIcon } from "lucide-react";
import * as React from "react";
import { Button, cn } from "@kanzo-tech/ui";

interface ConversationCtx {
  viewportRef: (el: HTMLDivElement | null) => void;
  contentRef: (el: HTMLDivElement | null) => void;
  pinned: boolean;
  scrollToEnd: () => void;
}

const Ctx = React.createContext<ConversationCtx | null>(null);
const useCtx = (part: string) => {
  const c = React.useContext(Ctx);
  if (!c) throw new Error(`${part} must render inside <Conversation>`);
  return c;
};

/** A scroll position is fractional and rarely lands on the end exactly; this is the allowance. */
const AT_END = 24;

/**
 * The transcript's scroll container, and the pin is the whole component.
 *
 * **The naive version, which both real consumers wrote:** an effect on the message array calling
 * `scrollTo({ top: scrollHeight, behavior: "smooth" })`. It follows the tail unconditionally, so a
 * reader who scrolled up to re-read something is dragged back down by the next token, every token,
 * for as long as the answer is streaming. Following is only correct while the reader is *already*
 * at the tail: scrolling up releases the pin, and `ConversationScrollButton` is how they take it
 * back. A new message takes it back too: a question just sent is where the reader is looking, and
 * the transcript is no longer what they scrolled up to re-read. Streaming grows the last message and
 * adds none, so it never does. Roughly fifty lines of listener and observer, and no dependency.
 */
export const Conversation = (props: React.ComponentProps<typeof ark.div>) => {
  const { className, children, slot, ...rest } = props;
  const [viewport, setViewport] = React.useState<HTMLDivElement | null>(null);
  const [content, setContent] = React.useState<HTMLDivElement | null>(null);
  const [pinned, setPinned] = React.useState(true);
  const pinnedRef = React.useRef(true);

  const scrollToEnd = React.useCallback(() => {
    if (!viewport) return;
    pinnedRef.current = true;
    setPinned(true);
    viewport.scrollTop = viewport.scrollHeight;
  }, [viewport]);

  React.useEffect(() => {
    if (!viewport) return;

    // Only the reader releases the pin, by moving *up*. A scroll event cannot say who scrolled: a
    // smooth scroll — `scrollIntoView`, a reader's trackpad heading down — passes through positions
    // short of the end, and the content can grow under it as it goes (an answer's chart laying out).
    // Released on any of those, the pin was lost on the way down and the answer left clipped under
    // the scroll button (ui#253). So a release needs both: the reader's hand on the log (wheel up,
    // touch, a key, a pointer on the scrollbar) and a move away from the tail. What would reverse
    // it: a way to scroll the log by hand that none of those events sees.
    let last = viewport.scrollTop;
    let reader = false;
    const hand = () => {
      reader = true;
    };
    const wheel = (event: WheelEvent) => {
      if (event.deltaY < 0) reader = true;
    };
    const key = (event: KeyboardEvent) => {
      if (["ArrowUp", "PageUp", "Home"].includes(event.key) || (event.key === " " && event.shiftKey)) reader = true;
    };
    const sync = () => {
      const top = viewport.scrollTop;
      const atEnd = viewport.scrollHeight - top - viewport.clientHeight <= AT_END;
      const pin = atEnd || (pinnedRef.current && !(reader && top < last));
      if (pin) reader = false;
      last = top;
      pinnedRef.current = pin;
      setPinned(pin);
    };
    sync();
    viewport.addEventListener("scroll", sync, { passive: true });
    viewport.addEventListener("wheel", wheel, { passive: true });
    viewport.addEventListener("touchstart", hand, { passive: true });
    viewport.addEventListener("pointerdown", hand);
    viewport.addEventListener("keydown", key);

    // A stream produces *growth*, not scrolling: the content gets taller under a stationary
    // `scrollTop`, and no scroll event is fired for that. Observing the viewport alone never sees
    // it either — its own box did not change — which is why the inner element is observed too.
    //
    // Released, it measures instead: a log that stops overflowing — the panel grew, the device
    // turned, a turn was removed — fires no scroll event either, and without this the reader is left
    // a scroll button with nothing to scroll to.
    const follow = () => {
      if (pinnedRef.current) last = viewport.scrollTop = viewport.scrollHeight;
      else sync();
    };
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(follow);
    observer?.observe(viewport);
    if (content) observer?.observe(content);

    // A message added, not one growing: the pin is taken back, as the button would. A message is a
    // child of the content or of the list inside it; anything deeper is an answer streaming.
    const added = new MutationObserver((records) => {
      const message = (record: MutationRecord) =>
        record.addedNodes.length > 0 && (record.target === content || record.target.parentNode === content);
      if (!records.some(message)) return;
      pinnedRef.current = true;
      setPinned(true);
      viewport.scrollTop = viewport.scrollHeight;
    });
    if (content) added.observe(content, { childList: true, subtree: true });

    return () => {
      viewport.removeEventListener("scroll", sync);
      viewport.removeEventListener("wheel", wheel);
      viewport.removeEventListener("touchstart", hand);
      viewport.removeEventListener("pointerdown", hand);
      viewport.removeEventListener("keydown", key);
      observer?.disconnect();
      added.disconnect();
    };
  }, [viewport, content]);

  return (
    <Ctx.Provider
      value={{ viewportRef: setViewport, contentRef: setContent, pinned, scrollToEnd }}
    >
      <ark.div
        className={cn("relative flex min-h-0 flex-1 flex-col", className)}
        {...rest}
        data-slot={slot ?? "conversation"}
      >
        {children}
      </ark.div>
    </Ctx.Provider>
  );
};

/**
 * The scrolling region.
 *
 * ARIA: `role="log"` carries an implicit `aria-live="polite"`, so a message appended while the
 * reader is somewhere else is announced after what they are on rather than over it. Nothing inside
 * declares a role — a message is content, not a widget — so there is no keyboard contract to owe.
 */
export const ConversationContent = (props: React.ComponentProps<typeof ark.div>) => {
  const { className, children, slot, ...rest } = props;
  const ctx = useCtx("ConversationContent");

  return (
    <ark.div
      className={cn(
        "flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain",
        "px-4 py-6",
        className
      )}
      ref={ctx.viewportRef}
      role="log"
      {...rest}
      data-slot={slot ?? "conversation-content"}
    >
      {/* `flex-1` gives the inner element the viewport's height when the transcript is short, which
          is what lets an `EmptyRoot` centre the zero state in the panel rather than sit at the top. */}
      <ark.div
        className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6"
        ref={ctx.contentRef}
      >
        {children}
      </ark.div>
    </ark.div>
  );
};

/**
 * Present only while the pin is released, and pressing it takes the pin back.
 *
 * It floats *over* a transcript that is still growing underneath it, which is why it enters rather
 * than appears and why it paints its own ground: `variant="outline"` sets `--btn-bg: transparent`,
 * so without a ground of its own the message it covers reads straight through it.
 *
 * It asks for that ground by **moving the variable**, not by writing `bg-background` on top. The
 * two look identical at rest and diverge the moment you hover: the wash is
 * `color-mix(…, var(--btn-bg), …)`, so a `bg-background` that only overrode the resting fill left
 * the hover mixing from `transparent` and the transcript showed through the button exactly when the
 * pointer was on it. `--btn-bg` is the seam the recipe documents; this is what it is for.
 */
export const ConversationScrollButton = (props: React.ComponentProps<typeof Button>) => {
  const { className, children, onClick, slot, ...rest } = props;
  const ctx = useCtx("ConversationScrollButton");

  if (ctx.pinned) return null;

  return (
    <Button
      aria-label={children === undefined ? "Scroll to the latest message" : undefined}
      className={cn(
        "absolute inset-x-0 bottom-4 z-10 mx-auto",
        // `inset-x-0` is what centres it, and it also stretches it, so the width has to be stated.
        // The icon size states its own — `w-(--size)`, square — and a `w-fit` here would win the
        // merge and hand it the icon's width against the control's height.
        children === undefined ? undefined : "w-fit",
        "[--btn-bg:var(--background)] shadow-lg/5",
        "fade-in-0 zoom-in-95 slide-in-from-bottom-2 animate-in",
        "motion-reduce:animate-none!",
        className
      )}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) ctx.scrollToEnd();
      }}
      pill
      // Icon-only by default; give it words and it becomes a pill wide enough to hold them, the way
      // `PromptInputSubmit` does.
      size={children === undefined ? "icon-sm" : "sm"}
      variant="outline"
      {...rest}
      slot={slot ?? "conversation-scroll-button"}
    >
      {children ?? <ArrowDownIcon />}
    </Button>
  );
};
