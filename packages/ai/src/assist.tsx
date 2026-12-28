"use client";

import { ark } from "@ark-ui/react/factory";
import { Undo2Icon, XIcon } from "lucide-react";
import * as React from "react";
import type { LanguageModel } from "ai";
import { Button, ButtonGroup, cn, Suggestion, Suggestions } from "@kanzo-tech/ui";
import { AiMark } from "./ai-mark.js";
import { type AssistEvent, useCandidates } from "./engine.js";
import { type FieldBrief, candidates } from "./proposals.js";
import { PILLS } from "./pills.js";
import type { Proposal } from "./task/index.js";

// ── The words ────────────────────────────────────────────────────────────────

/** Every word `Assist` draws or announces. English by default; a host sets them once, on the provider. */
export interface AssistTranslations {
  /** The ✨ at rest. */
  assist: string;
  /** The ✨ while a continuation is on offer in `AssistEditor` — pressing it takes it. */
  accept: string;
  /** The ✨ while candidates are on offer — pressing it asks for others. */
  others: string;
  /** The ✨ right after a value was taken — pressing it puts the old one back. */
  revert: string;
  /** Beside the `Tab` key, under a continuation. */
  acceptKey: string;
  /** Beside the `Esc` key. */
  dismissKey: string;
  /** Read once, by a screen reader, when a continuation lands. */
  announcement: string;
  /** When the model had nothing to offer. */
  empty: string;
  /** When asking failed and what was thrown carries no message of its own. */
  failed: string;
  /** A candidate's ✕, given the candidate's text. */
  dismiss: (text: string) => string;
}

const ENGLISH: AssistTranslations = {
  assist: "AI assist",
  accept: "Accept suggestion",
  others: "Suggest different values",
  revert: "Undo AI suggestion",
  acceptKey: "accept",
  dismissKey: "dismiss",
  announcement: "Suggestion ready. Press Tab to accept, Escape to dismiss.",
  empty: "Nothing to suggest.",
  failed: "Couldn’t suggest anything.",
  dismiss: (text) => `Dismiss ${text}`,
};

// ── The provider ─────────────────────────────────────────────────────────────

export interface AssistSettings {
  model: LanguageModel;
  context?: () => string | undefined;
  onEvent?: (event: AssistEvent) => void;
  includeText: boolean;
  onFailure?: (error: unknown) => void;
  t: AssistTranslations;
}

const Settings = React.createContext<AssistSettings | null>(null);

/** The provider's settings, for `AssistEditor`; not on the barrel. */
export function useAssistSettings(): AssistSettings {
  const settings = React.useContext(Settings);
  if (!settings) throw new Error("an assisted field must render inside <AssistProvider>");
  return settings;
}

export interface AssistProviderProps {
  /** The model every assisted field below asks — `localModel()`, from `@kanzo-tech/ai/local`. */
  model: LanguageModel;
  /**
   * What the rest of the form says, for every field below: read at the moment a field asks, so it
   * is never stale. A string, or a function returning one.
   */
  context?: string | (() => string | undefined);
  /** Each proposal's life — shown, accepted, partly accepted, rejected, ignored. */
  onEvent?: (event: AssistEvent) => void;
  /**
   * Whether an event carries the `proposal` — text the model wrote from what the reader typed. Off by
   * default: `onEvent` then hears which field and what happened, and nothing a person wrote. A host
   * that sends events anywhere turns it on knowing that its telemetry now holds that text.
   */
  includeText?: boolean;
  /**
   * Called with what the model's stream threw, whole, when a field's ask fails — on the first
   * attempt, never retried. A page that cannot run `localModel` arrives as a `Problem` coded
   * `llm/unavailable`. The field also says so under itself.
   */
  onFailure?: (error: unknown) => void;
  translations?: Partial<AssistTranslations>;
  children: React.ReactNode;
}

/**
 * The one place a product decides how its fields are assisted: which model, what the form as a
 * whole is about, where the telemetry goes, and in what words. Renders no element.
 */
export function AssistProvider(props: AssistProviderProps) {
  const { model, context, onEvent, includeText = false, onFailure, translations, children } = props;
  const value = React.useMemo<AssistSettings>(
    () => ({
      model,
      context: typeof context === "function" ? context : () => context,
      onEvent,
      includeText,
      onFailure,
      t: { ...ENGLISH, ...translations },
    }),
    [context, model, onEvent, includeText, onFailure, translations],
  );
  return <Settings.Provider value={value}>{children}</Settings.Provider>;
}

// ── Reading the field ────────────────────────────────────────────────────────

type Control = HTMLTextAreaElement | HTMLInputElement;

const textOf = (ids: string | null) =>
  (ids ?? "")
    .split(/\s+/)
    .map((id) => (id ? document.getElementById(id)?.textContent?.trim() : ""))
    .filter(Boolean)
    .join(" ");

/**
 * What the field is, as a person filling it in is told: its accessible name and description. Ark's
 * `Field` wires the label and helper text to the control with `aria-labelledby`/`aria-describedby`,
 * so an accessible field needs nothing more — and a field without a name is a field a screen reader
 * cannot fill either.
 */
function describe(el: Control | null, given: Omit<FieldBrief, "name" | "description">): FieldBrief {
  if (!el) return { name: "", ...given };
  const name =
    textOf(el.getAttribute("aria-labelledby")) ||
    [...(el.labels ?? [])].map((l) => l.textContent?.trim()).filter(Boolean).join(" ") ||
    el.getAttribute("aria-label") ||
    el.getAttribute("placeholder") ||
    "";
  return { name, description: textOf(el.getAttribute("aria-describedby")) || undefined, ...given };
}

// ── Geometry ─────────────────────────────────────────────────────────────────


/** The box `el` occupies inside `root`, as logical insets. */
function insets(el: HTMLElement, root: HTMLElement, rtl: boolean) {
  const box = el.getBoundingClientRect();
  const outer = root.getBoundingClientRect();
  return {
    insetBlockStart: box.top - outer.top,
    insetBlockEnd: outer.bottom - box.bottom,
    insetInlineStart: rtl ? outer.right - box.right : box.left - outer.left,
    insetInlineEnd: rtl ? box.left - outer.left : outer.right - box.right,
  };
}

/** Room for the ✨ inside the control's box, so typed text never runs under it. */
const MARK_ROOM = "2.25rem";

const merge =
  <E,>(...handlers: (((e: E) => void) | undefined)[]) =>
  (e: E) => {
    for (const h of handlers) h?.(e);
  };

const mergeRefs =
  <T,>(...refs: (React.Ref<T> | undefined)[]) =>
  (node: T | null) => {
    for (const ref of refs) {
      if (typeof ref === "function") ref(node);
      else if (ref) (ref as React.RefObject<T | null>).current = node;
    }
  };

// ── Assist ───────────────────────────────────────────────────────────────────

export interface AssistProps<V extends string | string[]> {
  /**
   * The field's value. A string is a text field — an `Input` or a `Textarea` gets whole values to
   * replace it with; a list is a tags field, and gets values to add. Prose continued at the caret is
   * `AssistEditor`, from `@kanzo-tech/ai/editor`.
   */
  value: V;
  onValueChange: (value: V) => void;
  /** One sentence for the model about this field, beyond its label and description. */
  instructions?: string;
  /**
   * What the host knows about this field that its label and description do not say — the values it
   * accepts, its limits, what its neighbours hold. Facts rather than an instruction, so as many lines
   * as it takes; a function is read when the field asks, so it sees the form as it is then.
   */
  context?: string | (() => string | undefined);
  /** The control, from `@kanzo-tech/ui`: `Textarea`, `Input` or `TagsInput`. `Assist` wires it. */
  children: React.ReactElement;
  className?: string;
}

/**
 * A model-assisted field. Wrap the control; that is all.
 *
 * What it offers is one thing — **candidates** for the field's value, a strip of whole values under
 * it: an `Input` or a `Textarea` takes one in place of what it holds, a `TagsInput` adds it. The ✨
 * inside the control marks it as assisted, asks, and — right after something was taken — puts the old
 * value back. Ghost text at the caret needs an editor that can draw it, so it is `AssistEditor`, on
 * CodeMirror, from `@kanzo-tech/ai/editor`.
 */
export function Assist<V extends string | string[]>(props: AssistProps<V>) {
  const settings = React.useContext(Settings);
  if (!settings) throw new Error("<Assist> must render inside <AssistProvider>");
  if (Array.isArray(props.value)) {
    return <ListAssist {...(props as unknown as AssistProps<string[]>)} settings={settings} />;
  }
  return <TextAssist {...(props as unknown as AssistProps<string>)} settings={settings} />;
}

type Inner<V extends string | string[]> = AssistProps<V> & { settings: AssistSettings };

/** What the host tells the model about a field, read at the moment the field asks. */
const briefOf = (
  instructions: string | undefined,
  context: AssistProps<string>["context"],
  settings: AssistSettings,
) => ({
  instructions,
  fieldContext: typeof context === "function" ? context() : context,
  context: settings.context?.(),
});

/**
 * Whether the control holds a secret: a password, a card, a one-time code. Its value is never read
 * for a model, and it is never asked for an offer — whatever `Assist` is wrapped around.
 */
const SECRET = /^(cc-|one-time-code$|current-password$|new-password$)/;
const sensitive = (el: Control | null) =>
  el?.type === "password" ||
  (el?.getAttribute("autocomplete") ?? "").split(/\s+/).some((token) => SECRET.test(token.toLowerCase()));

/** An ask that offers nothing, and so reads nothing. */
async function* nothing(): AsyncGenerator<never> {}

/** The control the field reads and writes — the child itself, or the input inside a compound. */
const controlIn = (root: HTMLElement | null) =>
  root?.querySelector<Control>("textarea, input:not([type=hidden])") ?? null;

function useEvents(settings: AssistSettings, control: () => Control | null) {
  return React.useCallback(
    (kind: AssistEvent["kind"], proposal: Proposal<string>) =>
      settings.onEvent?.({ kind, field: describe(control(), {}).name, ...(settings.includeText && { proposal }) }),
    [control, settings],
  );
}

// ── A text field: candidates (Input, Textarea) ──────────────────────────────

function TextAssist(props: Inner<string>) {
  const { value, onValueChange, instructions, context, children, className, settings } = props;
  const { t } = settings;
  const rootRef = React.useRef<HTMLDivElement>(null);
  const fieldRef = React.useRef<Control | null>(null);
  const [mark, setMark] = React.useState<React.CSSProperties>({});
  const [active, setActive] = React.useState(false);
  /** The value before the last candidate was taken; the ✨ puts it back until the reader edits. */
  const [before, setBefore] = React.useState<string | null>(null);

  const control = React.useCallback(() => fieldRef.current, []);
  const report = useEvents(settings, control);
  const brief = () => describe(fieldRef.current, briefOf(instructions, context, settings));

  const list = useCandidates({
    source: ({ signal }) =>
      sensitive(fieldRef.current) ? nothing() : candidates(settings.model, brief(), { value, existing: [value], signal, count: 6, list: false }),
    existing: [value],
    onEvent: report,
  });
  useReported(settings, list);

  React.useLayoutEffect(() => {
    const el = fieldRef.current;
    const root = rootRef.current;
    if (!el || !root) return;
    el.style.paddingInlineEnd = MARK_ROOM;
    const sync = () => {
      const box = insets(el, root, getComputedStyle(el).direction === "rtl");
      // Bottom-end in a textarea, where the eye lands after a paragraph; vertically centred in a
      // one-line field, as an input's own addons are.
      setMark(
        el instanceof HTMLTextAreaElement
          ? { insetInlineEnd: box.insetInlineEnd + 4, insetBlockEnd: box.insetBlockEnd + 4 }
          : { insetInlineEnd: box.insetInlineEnd + 2, insetBlockStart: box.insetBlockStart, height: el.offsetHeight },
      );
    };
    sync();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    ro.observe(root);
    return () => ro.disconnect();
  }, []);

  const pick = (text: string) => {
    setBefore(value);
    onValueChange(text);
    list.take(text);
  };

  const revert = () => {
    if (before === null) return;
    onValueChange(before);
    setBefore(null);
    fieldRef.current?.focus();
  };

  const onChange = (e: React.ChangeEvent<Control>) => {
    setBefore(null);
    onValueChange(e.target.value);
  };

  const onKeyDown = (e: React.KeyboardEvent<Control>) => {
    if (!e.defaultPrevented && e.key === "Escape" && list.items.length > 0) list.cancel();
  };

  const child = children as React.ReactElement<Record<string, unknown>>;
  const own = child.props;
  const field = React.cloneElement(child, {
    value,
    onChange: merge(own.onChange as never, onChange),
    onKeyDown: merge(own.onKeyDown as never, onKeyDown),
    ref: mergeRefs(own.ref as React.Ref<Control>, fieldRef),
  });

  const offering = list.items.length > 0;
  const reverting = before !== null && !offering;

  return (
    <ark.div
      className={cn("relative flex w-full min-w-0 flex-col gap-2", className)}
      data-slot="assist"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setActive(false);
      }}
      onFocus={() => setActive(true)}
      ref={rootRef}
    >
      {field}
      {!sensitive(fieldRef.current) && (
        <ark.span
          className={cn("absolute flex items-center", mark.insetInlineEnd === undefined && "invisible")}
          data-slot="assist-mark"
          style={mark}
        >
          {reverting ? (
            <AiMark label={t.revert} onClick={revert}>
              <Undo2Icon />
            </AiMark>
          ) : (
            <AiMark
              busy={list.status === "loading" && !offering}
              label={offering ? t.others : t.assist}
              offering={offering}
              onClick={list.press}
            />
          )}
        </ark.span>
      )}
      {active && <Candidates list={list} onPick={pick} t={t} />}
    </ark.div>
  );
}

/** Hands the provider's `onFailure` each failure once, whether or not the field is showing it. */
function useReported(settings: AssistSettings, stream: { status: string; error: unknown }) {
  const { onFailure } = settings;
  const { status, error } = stream;
  React.useEffect(() => {
    if (status === "error") onFailure?.(error);
  }, [status, error, onFailure]);
}

function Failure(props: { error: unknown; status: string; t: AssistTranslations }) {
  const { error, status, t } = props;
  if (status !== "error") return null;
  return (
    <ark.p className="text-destructive-foreground text-sm" data-slot="assist-error" role="alert">
      {error instanceof Error && error.message ? error.message : t.failed}
    </ark.p>
  );
}

/**
 * The strip, in the flow under the field, while it has focus. While candidates arrive it is the
 * strip in skeleton; when asking failed or found nothing it says so in words, because here the
 * reader pressed the ✨ and is owed an answer.
 */
function Candidates(props: {
  list: ReturnType<typeof useCandidates>;
  onPick: (text: string) => void;
  t: AssistTranslations;
}) {
  const { list, onPick, t } = props;
  if (list.status === "idle" && list.items.length === 0) return null;
  return (
    <Suggestions
      className="min-h-7 w-full"
      pending={list.status === "loading" ? PILLS - list.items.length : 0}
      slot="assist-candidates"
    >
      {/* A failure is the answer, even after some arrived: the reader is told, not left with a part. */}
      {list.status !== "error" &&
        list.items.map((p) => (
          // Two buttons in a group: a `<button>` cannot hold a button. The ✕ is always drawn — a
          // hover-only control is unreachable by keyboard and absent on touch.
          <ButtonGroup aria-label={p.value} key={p.value} slot="proposal">
            <Suggestion description={p.rationale} onSelect={onPick} value={p.value}>
              {p.value}
            </Suggestion>
            <Button
              aria-label={t.dismiss(p.value)}
              className="h-auto min-h-7 self-stretch px-2 py-1"
              onClick={() => list.dismiss(p.value)}
              pill
              size="sm"
              slot="proposal-dismiss"
              variant="outline"
            >
              <XIcon />
            </Button>
          </ButtonGroup>
        ))}
      {list.status === "error" ? (
        <Failure error={list.error} status={list.status} t={t} />
      ) : list.status === "ready" && list.items.length === 0 ? (
        <span className="text-muted-foreground text-sm" data-slot="assist-empty">
          {t.empty}
        </span>
      ) : null}
    </Suggestions>
  );
}

// ── A list field: candidates to add ──────────────────────────────────────────

function ListAssist(props: Inner<string[]>) {
  const { value, onValueChange, instructions, context, children, className, settings } = props;
  const { t } = settings;
  const rootRef = React.useRef<HTMLDivElement>(null);
  const [active, setActive] = React.useState(false);
  const [mark, setMark] = React.useState<React.CSSProperties>({});

  const control = React.useCallback(() => controlIn(rootRef.current), []);
  const report = useEvents(settings, control);
  const list = useCandidates({
    source: ({ signal }) =>
      sensitive(control())
        ? nothing()
        : candidates(settings.model, describe(control(), briefOf(instructions, context, settings)), {
            value: "",
            existing: value,
            signal,
            count: 6,
            list: true,
          }),
    existing: value,
    onEvent: report,
  });
  useReported(settings, list);

  // The ✨ sits at the end of the control's own box — Ark marks it `data-part="control"`.
  React.useLayoutEffect(() => {
    const root = rootRef.current;
    const box = root?.querySelector<HTMLElement>("[data-part=control]") ?? (root?.firstElementChild as HTMLElement | null);
    if (!root || !box) return;
    box.style.paddingInlineEnd = MARK_ROOM;
    const sync = () => {
      const rtl = getComputedStyle(box).direction === "rtl";
      const b = insets(box, root, rtl);
      setMark({ insetInlineEnd: b.insetInlineEnd + 2, insetBlockStart: b.insetBlockStart, height: box.offsetHeight });
    };
    sync();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(sync);
    ro.observe(box);
    return () => ro.disconnect();
  }, []);

  const child = children as React.ReactElement<Record<string, unknown>>;
  const own = child.props;
  const field = React.cloneElement(child, {
    value,
    onValueChange: merge(own.onValueChange as never, (details: { value: string[] }) => onValueChange(details.value)),
  });

  const offering = list.items.length > 0;
  return (
    <ark.div
      className={cn("relative flex w-full min-w-0 flex-col gap-2", className)}
      data-slot="assist"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setActive(false);
      }}
      onFocus={() => setActive(true)}
      ref={rootRef}
    >
      {field}
      {!sensitive(control()) && (
        <ark.span
          className={cn("absolute flex items-center", mark.insetInlineEnd === undefined && "invisible")}
          data-slot="assist-mark"
          style={mark}
        >
          <AiMark
            busy={list.status === "loading" && !offering}
            label={offering ? t.others : t.assist}
            offering={offering}
            onClick={list.press}
          />
        </ark.span>
      )}
      {active && (
        <Candidates
          list={list}
          onPick={(text) => {
            onValueChange([...value, text]);
            list.take(text);
          }}
          t={t}
        />
      )}
    </ark.div>
  );
}
