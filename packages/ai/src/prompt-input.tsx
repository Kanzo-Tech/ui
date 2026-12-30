"use client";

import { createListCollection } from "@ark-ui/react/collection";
import { Combobox as ArkCombobox, useCombobox } from "@ark-ui/react/combobox";
import { ark } from "@ark-ui/react/factory";
import { ArrowUpIcon, RotateCcwIcon, SquareIcon } from "lucide-react";
import * as React from "react";
import { tv } from "tailwind-variants";
import {
  cn,
  ComboboxContent,
  ComboboxItem,
  ComboboxList,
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

/** Something the reader can name with `@` in the composer: what the host calls it, and what it shows. */
export interface PromptInputMention {
  value: string;
  label: string;
}

export interface PromptInputTextareaProps extends React.ComponentProps<typeof InputGroupTextarea> {
  /**
   * What `@` names. Typing `@` opens them under the composer, narrowed by what follows it; picking
   * one takes the `@…` out of the field and hands the host the item and the field's text without it,
   * so the host shows it where the message's context goes — an `Attachment` in `PromptInputHeader`.
   */
  mentions?: readonly PromptInputMention[];
  /** One was picked: its value, and the text the field holds now that its `@…` is gone. */
  onMention?: (value: string, text: string) => void;
}

export const PromptInputTextarea = (props: PromptInputTextareaProps) => {
  const { mentions, onMention, ...rest } = props;
  return mentions ? <MentionTextarea {...rest} mentions={mentions} onMention={onMention} /> : <Textarea {...rest} />;
};

const Textarea = (props: React.ComponentProps<typeof InputGroupTextarea>) => {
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

/** An `@` at the start of the field or after a space, and the word after it, ending at the caret. */
const AT = /(?:^|\s)@([^\s@]*)$/;

/**
 * **`@` is Ark's `Combobox` over the field, not a second list.** Zed's agent panel names context with
 * `@` in its message editor; the library's combobox is the listbox, its keys and its ARIA, and the
 * field is its input, so ↑↓ move through the names, Enter picks and Escape closes while it is open,
 * and Enter sends once it is not — the combobox prevents the key it used, which the field's own
 * Enter already defers to.
 *
 * The field stays the host's: the machine's input value is the host's `value`, `selectionBehavior:
 * "preserve"` keeps a pick from writing a label into it, and `openOnKeyPress: false` leaves ↑↓ to
 * the caret until an `@` opens the list. The list anchors to the composer, not the caret: a
 * textarea gives no caret rectangle, and measuring one is a mirror element this would own.
 *
 * What would reverse it: a mention that must stay in the text as a token (Zed's crease), which a
 * textarea cannot hold; that is a rich editor, and `CodeEditor` already is one.
 */
const MentionTextarea = (props: React.ComponentProps<typeof InputGroupTextarea> & Required<Pick<PromptInputTextareaProps, "mentions">> & Pick<PromptInputTextareaProps, "onMention">) => {
  const { mentions, onMention, value, onChange, onSelect, ...rest } = props;
  const field = React.useRef<HTMLTextAreaElement>(null);
  const [at, setAt] = React.useState<{ from: number; query: string } | null>(null);
  const text = String(value ?? "");
  const query = at?.query.toLowerCase();
  const found = React.useMemo(
    () => (query === undefined ? [] : mentions.filter((m) => m.label.toLowerCase().includes(query))),
    [mentions, query],
  );
  const collection = React.useMemo(
    () => createListCollection({ items: found, itemToValue: (m) => m.value, itemToString: (m) => m.label }),
    [found],
  );
  const read = (el: HTMLTextAreaElement) => {
    const before = el.value.slice(0, el.selectionStart ?? el.value.length);
    const match = AT.exec(before);
    setAt(match ? { from: before.length - match[1]!.length - 1, query: match[1]! } : null);
  };
  const combobox = useCombobox({
    collection,
    inputValue: text,
    value: [],
    open: found.length > 0,
    inputBehavior: "autohighlight",
    selectionBehavior: "preserve",
    openOnKeyPress: false,
    openOnClick: false,
    positioning: {
      placement: "top-start",
      getAnchorElement: () => field.current?.closest("[data-slot=prompt-input]") ?? field.current,
    },
    onOpenChange: ({ open }) => {
      if (!open) setAt(null);
    },
    onSelect: ({ itemValue }) => {
      if (!at || itemValue === undefined) return;
      onMention?.(itemValue, text.slice(0, at.from) + text.slice(at.from + 1 + at.query.length));
      setAt(null);
    },
  });
  // The first name is ready for Enter as the list opens and each time typing narrows it, as Zed's
  // is: the machine's `autohighlight` runs on its own input events, and the field's are the host's.
  const first = found[0]?.value;
  const highlighted = combobox.highlightedValue;
  React.useEffect(() => {
    if (first !== undefined && !found.some((m) => m.value === highlighted)) combobox.setHighlightValue(first);
  });
  // The machine's props are typed for an `<input>`; its handlers read nothing an input has and a
  // textarea lacks, so the field takes them as its own.
  const input = combobox.getInputProps() as unknown as React.ComponentProps<"textarea">;

  return (
    <>
      <Textarea
        {...rest}
        aria-activedescendant={input["aria-activedescendant"]}
        aria-autocomplete={input["aria-autocomplete"]}
        aria-controls={input["aria-controls"]}
        aria-expanded={input["aria-expanded"]}
        id={input.id}
        onBlur={input.onBlur}
        onChange={(event) => {
          onChange?.(event);
          read(event.currentTarget);
        }}
        onKeyDown={(event) => {
          if (found.length > 0) input.onKeyDown?.(event);
          rest.onKeyDown?.(event);
        }}
        onSelect={(event) => {
          onSelect?.(event);
          read(event.currentTarget);
        }}
        ref={field}
        role={found.length > 0 ? "combobox" : undefined}
        value={value}
      />
      <ArkCombobox.RootProvider value={combobox} className="hidden">
        <ComboboxContent>
          <ComboboxList>
            {found.map((m) => (
              <ComboboxItem item={m} key={m.value} showIndicator={false}>
                {m.label}
              </ComboboxItem>
            ))}
          </ComboboxList>
        </ComboboxContent>
      </ArkCombobox.RootProvider>
    </>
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
 * The row above the field, for what the message will carry — the host's **+**, then each file as an
 * `Attachment`, as Zed's agent panel holds its context. AI Elements' `PromptInputHeader`, where their
 * attachments go.
 *
 * It wraps: a row of sources in a narrow panel takes a second line rather than running past the
 * composer's edge. The **+**'s menu anchors to it, and what it picks is an attachment rather than
 * text in the field — so the toolbar's reason for living under the field does not reach it.
 */
export const PromptInputHeader = (props: React.ComponentProps<typeof InputGroupAddon>) => {
  const { className, slot, ...rest } = props;

  return (
    <InputGroupAddon
      align="block-start"
      className={cn("min-w-0 flex-wrap gap-1 *:max-w-full *:overflow-hidden", className)}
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
      // `items-end`: a submit beside `PromptInputTools` that wrapped sits on its last line, where
      // the caret's sentence ends, not between two lines of controls.
      className={cn("min-w-0 flex-wrap items-end gap-1", className)}
      onClick={focusTheField}
      {...rest}
      slot={slot ?? "prompt-input-toolbar"}
    />
  );
};

/**
 * The controls beside the submit — an attachment, a picker — as one group on **one line**, the
 * submit at its end. AI Elements' `PromptInputTools`, in their footer beside the submit; Zed's
 * message editor keeps the same row in any width. The group gives the submit its room first (basis
 * zero) and its controls shrink rather than wrap: a picker truncates its name, and under a width
 * of its own shows only its icon — the group is a size container, `@container/tools`, so a control
 * reads that width in CSS, measured by nothing here. Wrapping was the first answer, and in a 320 px
 * panel it stacked one control a line with the submit hanging beside the last.
 *
 * What would reverse it: more controls than fit as icons, where VS Code moves the overflow into a
 * menu; no host has that many.
 */
export const PromptInputTools = (props: React.ComponentProps<typeof ark.div>) => {
  const { className, slot, ...rest } = props;

  return (
    <ark.div
      className={cn("@container/tools flex min-w-0 flex-1 items-center gap-1 *:min-w-0", className)}
      {...rest}
      data-slot={slot ?? "prompt-input-tools"}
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

// An arrow up, as Claude's and T3 Chat's Send are: the message goes up into the transcript. The paper
// plane was mail's icon and read as odd beside them (Ángel: "el boton de enviar usa un icono
// canonico?"). What would reverse it: a composer whose message does not join a transcript above it.
const SEND = { icon: <ArrowUpIcon />, label: "send" } as const;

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
  // Do it again is one glyph in the family, RotateCcw, as the graph toolbar's and Streamdown's are;
  // RefreshCcw's two arrows read as a different verb beside them. What would reverse it: a retry that
  // means something other than doing the same thing again.
  error: { icon: <RotateCcwIcon />, label: "retry" },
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
