"use client";

import { ark } from "@ark-ui/react/factory";
import * as React from "react";
import { Kbd } from "@kanzo-tech/ui";
import {
  acceptInlineSuggestion,
  CodeEditor,
  type CodeEditorProps,
  inlineSuggestion,
  requestInlineSuggestion,
} from "@kanzo-tech/ui/editor";
import { AiMark } from "./ai-mark.js";
import { useAssistSettings } from "./assist.js";
import { askable, cleanGhost, continuationAt } from "./offers.js";
import { continuation, type FieldBrief } from "./proposals.js";

/** CodeMirror's view, named through `CodeEditor` so this entry declares no CodeMirror peer of its own. */
type EditorView = NonNullable<Parameters<NonNullable<CodeEditorProps["onView"]>>[0]>;

export interface AssistEditorProps {
  value: string;
  onValueChange: (value: string) => void;
  /** The field's name, as a person filling it in reads it; the model reads it too. */
  label: string;
  /** The helper text under it, if any. */
  description?: string;
  /** One sentence for the model about this field, beyond its label and description. */
  instructions?: string;
  /** What the host knows about this field that its label does not say; a function is read when it asks. */
  context?: string | (() => string | undefined);
  placeholder?: string;
  minHeight?: string;
  maxHeight?: string;
  className?: string;
}

/**
 * Prose continued at the caret: ghost text an editor draws, which a `<textarea>` cannot. It is
 * `@kanzo-tech/ui`'s `CodeEditor` with `inlineSuggestion` — CodeMirror's own state field, widget
 * decoration and keymap — asking the model under the nearest `AssistProvider` for a continuation
 * after the reader pauses, or when the ✨ is pressed. Tab or the ✨ takes it, Ctrl/⌘+→ a word, Esc lets it go;
 * every step is an `AssistEvent` on the provider's `onEvent`, and a failure goes to its `onFailure`
 * and is said under the field.
 *
 * It replaces a hand-made overlay that mirrored a textarea's metrics to paint a ghost over it. What
 * went with it: the alternatives at one point (Alt+] / Alt+[), which no inline-completion surface of
 * CodeMirror's offers. *What would reverse it:* readers asking for alternatives — they are a second
 * `suggest` with the earlier ones to avoid, which `continuation` still takes.
 *
 * Its own entry, because CodeMirror is an optional peer of `@kanzo-tech/ui` and must never reach the
 * root barrel.
 */
export function AssistEditor(props: AssistEditorProps) {
  const { value, onValueChange, label, description, instructions, context, placeholder, minHeight, maxHeight, className } =
    props;
  const settings = useAssistSettings();
  const { t } = settings;
  const view = React.useRef<EditorView | null>(null);
  const [offering, setOffering] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<unknown>(null);

  // Read at the moment the field asks, so the brief is never stale; the extension is built once.
  const latest = React.useRef({ settings, label, description, instructions, context });
  latest.current = { settings, label, description, instructions, context };

  const extensions = React.useMemo(() => {
    const report = (kind: "shown" | "accepted" | "partial" | "rejected" | "ignored", text: string) => {
      const { settings: s, label: field } = latest.current;
      const at = view.current?.state.selection.main.head ?? 0;
      s.onEvent?.({ kind, field, ...(s.includeText && { proposal: continuationAt(text, at) }) });
      setOffering(kind === "shown" || kind === "partial");
    };
    return inlineSuggestion({
      async *suggest({ doc, pos, signal, invoked }) {
        if (!invoked && !askable(doc)) return;
        const { settings: s, label: name, description: help, instructions: say, context: own } = latest.current;
        const brief: FieldBrief = {
          name,
          description: help,
          instructions: say,
          fieldContext: typeof own === "function" ? own() : own,
          context: s.context?.(),
        };
        setError(null);
        setBusy(true);
        try {
          let raw = "";
          let shown = "";
          const base = doc.slice(0, pos);
          for await (const piece of continuation(s.model, brief, {
            value: doc,
            position: pos,
            trigger: invoked ? "invoked" : "automatic",
            avoid: [],
            signal,
          })) {
            // A model that restates the text before continuing has the echo dropped (`cleanGhost`).
            const clean = cleanGhost(base, (raw += piece));
            if (clean.startsWith(shown) && clean.length > shown.length) {
              yield clean.slice(shown.length);
              shown = clean;
            }
          }
        } finally {
          setBusy(false);
        }
      },
      onEvent: ({ kind, text }) => report(kind, text),
      onError: (thrown) => {
        setError(thrown);
        latest.current.settings.onFailure?.(thrown);
      },
    });
  }, []);

  /** The ✨: takes what is on offer, or asks. */
  const press = () => {
    const v = view.current;
    if (!v) return;
    v.focus();
    if (!acceptInlineSuggestion(v)) v.dispatch({ effects: requestInlineSuggestion.of(null) });
  };

  return (
    <ark.div className={className} data-slot="assist-editor">
      <ark.div className="relative">
        <CodeEditor
          extensions={extensions}
          maxHeight={maxHeight}
          minHeight={minHeight}
          onChange={onValueChange}
          onView={(v) => {
            view.current = v;
            v?.contentDOM.setAttribute("aria-label", label);
          }}
          placeholder={placeholder}
          value={value}
        />
        <ark.span className="absolute end-1 bottom-1 flex items-center" data-slot="assist-mark">
          <AiMark busy={busy && !offering} label={offering ? t.accept : t.assist} offering={offering} onClick={press} />
        </ark.span>
      </ark.div>
      {offering && (
        <ark.span
          className="mt-2 inline-flex flex-wrap items-center gap-3 text-muted-foreground text-xs"
          data-slot="assist-keys"
        >
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <Kbd>Tab</Kbd> {t.acceptKey}
          </span>
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <Kbd>Esc</Kbd> {t.dismissKey}
          </span>
        </ark.span>
      )}
      <span aria-live="polite" className="sr-only" data-slot="assist-status">
        {offering ? t.announcement : ""}
      </span>
      {error !== null && (
        <ark.p className="mt-2 text-destructive-foreground text-sm" data-slot="assist-error" role="alert">
          {error instanceof Error && error.message ? error.message : t.failed}
        </ark.p>
      )}
    </ark.div>
  );
}
