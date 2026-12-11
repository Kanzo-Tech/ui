"use client";

import { ark } from "@ark-ui/react/factory";
import { RefreshCcwIcon, SendIcon, SquareIcon } from "lucide-react";
import type React from "react";
import { tv } from "tailwind-variants";
import {
  cn,
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
  Spinner,
} from "@kanzo-tech/ui";
import type { ChatStatus } from "ai";

/**
 * The composer: the library's `InputGroup` as a form, so Enter and the button are one path.
 *
 * `asChild` rather than a wrapping `<form>`: `InputGroup`'s recipe selects its own direct children
 * (`has-[>textarea]`, `has-[>[data-align=block-end]]`), and an element between the group and the
 * field silently unsets half of it.
 */
export const PromptInput = (props: React.ComponentProps<typeof ark.form>) => {
  const { className, slot, ...rest } = props;

  return (
    // A composer is a panel rather than a one-line control, so it takes the next radius up and a
    // shadow that puts it on top of the page instead of flush with it.
    <InputGroup asChild className={cn("rounded-xl shadow-xs/5", className)}>
      <ark.form {...rest} data-slot={slot ?? "prompt-input"} />
    </InputGroup>
  );
};

export const PromptInputTextarea = (props: React.ComponentProps<typeof InputGroupTextarea>) => {
  const { className, onKeyDown, rows = 1, slot, ...rest } = props;

  return (
    <InputGroupTextarea
      // The composer has no visible label, and a placeholder is not one: it is gone once something is
      // typed, and jsdom's name computation, like some screen readers, never reads it. So the
      // placeholder's words are its name too, unless the caller names it — `aria-label` or
      // `aria-labelledby` in `rest` win.
      aria-label={typeof rest.placeholder === "string" ? rest.placeholder : undefined}
      // `Textarea`'s base already sets `field-sizing-content`, so the field grows with what is
      // typed; the ceiling is what this adds. Without it a pasted document swallows the panel and
      // takes the transcript with it. Past 12rem the field scrolls and the composer stops moving.
      className={cn("max-h-48 min-h-16", className)}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (event.defaultPrevented) return;
        // `isComposing` is the trap: an IME commits its candidate with Enter, and without this the
        // half-typed word is sent instead of finished.
        if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.currentTarget.form?.requestSubmit();
      }}
      rows={rows}
      {...rest}
      slot={slot ?? "prompt-input-textarea"}
    />
  );
};

/**
 * A press on the band around the controls, not on one of them, puts the caret in the field.
 *
 * `InputGroupAddon`'s own handler focuses an `input`, and a composer has a `textarea` — so the two
 * bands carried `cursor-text` and gave no caret. Same guard: a press on a control is that control's.
 *
 * **A press outside the band is not on it**, though React bubbles it here: a menu a control opens is
 * portalled to `document.body`, and a press on one of its items reaches this handler through the
 * React tree. Focusing the field then is a press outside the menu, which closes it — and a submenu's
 * item could never be picked.
 */
const focusTheField = (event: React.MouseEvent<HTMLDivElement>) => {
  if (!event.currentTarget.contains(event.target as Node)) return;
  if ((event.target as HTMLElement).closest("button, a, input, textarea")) return;
  event.currentTarget.parentElement?.querySelector("textarea")?.focus();
};

/**
 * The row above the field, for what the message will carry — the sources a question is asked over,
 * as pills the host draws, each opening what it holds. AI Elements' `PromptInputHeader`, where their
 * attachments go; the pills are the host's, and there are no attachment cards.
 *
 * It wraps, as the toolbar does: a row of sources in a narrow panel takes a second line rather than
 * running past the composer's edge. A menu a pill opens anchors to that pill, and what it picks is
 * the pill's rather than text in the field — so the toolbar's reason for living under the field does
 * not reach it.
 */
export const PromptInputHeader = (props: React.ComponentProps<typeof InputGroupAddon>) => {
  const { className, slot, ...rest } = props;

  return (
    <InputGroupAddon
      align="block-start"
      className={cn("min-w-0 flex-wrap gap-1", className)}
      onClick={focusTheField}
      {...rest}
      slot={slot ?? "prompt-input-header"}
    />
  );
};

/**
 * The strip of controls under the field — a model picker, an attachment, the ✨, the submit.
 *
 * `align="block-end"` is not decoration: a popover trigger living here anchors to the composer, so
 * its surface opens over the text it writes. Hung off a label row above the field instead, it
 * opened against the panel's edge, far from the value. Nothing here may become `overflow-hidden`
 * for the same reason.
 *
 * It wraps rather than overflows, because everything in it is `shrink-0`: four controls in a narrow
 * panel pushed the submit past the composer's edge instead of taking a second line.
 */
export const PromptInputToolbar = (props: React.ComponentProps<typeof InputGroupAddon>) => {
  const { className, slot, ...rest } = props;

  return (
    <InputGroupAddon
      align="block-end"
      className={cn("min-w-0 flex-wrap gap-1", className)}
      onClick={focusTheField}
      {...rest}
      slot={slot ?? "prompt-input-toolbar"}
    />
  );
};

/** Every word `PromptInputSubmit` draws: its accessible name in each `ChatStatus`. English by default. */
export interface PromptInputSubmitTranslations {
  send: string;
  stop: string;
  retry: string;
}

const ENGLISH: PromptInputSubmitTranslations = { send: "Send", stop: "Stop", retry: "Retry" };

const SEND = { icon: <SendIcon />, label: "send" } as const;

const STOP = {
  // The stop block inside the spinner it is stopping. A bare square changes only the glyph, and
  // at a glance across a panel that reads as the same idle button; the motion is what says the
  // answer is still arriving. `aria-hidden` on both — the accessible name already changed to
  // "Stop", and a `role="status"` inside a named button announces the state twice.
  icon: (
    <span className="relative flex size-4 items-center justify-center">
      <Spinner aria-hidden className="absolute size-4" />
      <SquareIcon aria-hidden className="size-2.5" />
    </span>
  ),
  label: "stop",
} as const;

/**
 * The AI SDK's `ChatStatus`, drawn. `submitted` (asked, nothing back yet) and `streaming` are one
 * button: both are an answer that can be stopped.
 */
const SUBMIT: Record<ChatStatus, { icon: React.ReactNode; label: keyof PromptInputSubmitTranslations }> = {
  ready: SEND,
  submitted: STOP,
  streaming: STOP,
  error: { icon: <RefreshCcwIcon />, label: "retry" },
};

/**
 * One control in three looks, so the fill is what carries the state and the box never moves: same
 * slot, same size, same corner in all of them. `ready`, `submitted` and `streaming` share `Button`'s
 * `default` variant outright — the glyph is the whole difference — and `error` takes the wash
 * `Alert` uses for the same family, which is a button you can still press, not a disabled one.
 */
const promptInputSubmitVariants = tv({
  // No transition of its own: `Button`'s base already carries `transition-all` and the
  // `motion-reduce` escape, and a narrower `transition-colors` here would replace both.
  base: ["ms-auto"],
  variants: {
    status: {
      ready: "",
      submitted: "",
      streaming: "",
      error: [
        "bg-destructive/7 hover:bg-destructive/14",
        "border-destructive/30",
        "text-destructive-foreground",
        "shadow-none",
      ],
    },
  },
  defaultVariants: {
    status: "ready",
  },
});

export interface PromptInputSubmitProps
  extends React.ComponentProps<typeof InputGroupButton> {
  status?: ChatStatus;
  translations?: Partial<PromptInputSubmitTranslations>;
}

export const PromptInputSubmit = (props: PromptInputSubmitProps) => {
  const {
    status = "ready",
    className,
    children,
    type = "submit",
    variant = "default",
    size = children === undefined ? "icon-sm" : "sm",
    slot,
    translations,
    ...rest
  } = props;
  const { icon, label } = SUBMIT[status];
  const t = { ...ENGLISH, ...translations };

  return (
    <InputGroupButton
      // Only where the button has no visible text of its own: a label over a legible one renames
      // it, which is worse than not having one.
      aria-label={children === undefined ? t[label] : undefined}
      className={cn(promptInputSubmitVariants({ status }), className)}
      data-status={status}
      size={size}
      type={type}
      variant={variant}
      {...rest}
      slot={slot ?? "prompt-input-submit"}
    >
      {children ?? icon}
    </InputGroupButton>
  );
};
