import { Facet, Prec, StateEffect, StateField, type EditorState, type Extension } from "@codemirror/state";
import { Decoration, EditorView, keymap, logException, ViewPlugin, type ViewUpdate, WidgetType } from "@codemirror/view";

/**
 * **Ghost text at the caret** — the inline completion Copilot, Zed and VS Code draw, on CodeMirror's
 * own pieces: a `StateField` holds the suggestion, a widget `Decoration` draws it after the caret
 * (`side: 1`, so the caret stays before it), and a `Prec.highest` keymap takes it — Tab the whole of
 * it, Mod-→ its next word, Escape lets it go.
 *
 * It knows nothing of models. `suggest` is asked after the reader stops typing for `delay` ms, with
 * the document and the caret, and answers the text to show — whole, or as a stream that grows the
 * ghost as it arrives. A suggestion asked for one document is dropped if the document changed before
 * it came; any edit or caret move clears the ghost, as an editor's inline completion does.
 *
 * Why not a package: `codemirror-copilot` (0.0.7) and `codemirror-extension-inline-suggestion`
 * (0.0.3), the two that do this, have published nothing since early 2024. *What would reverse it:*
 * an inline-completion extension maintained beside `@codemirror/autocomplete`.
 */
export interface InlineSuggestionOptions {
  /** The text to show after the caret, for this document and caret, or `null` for none. */
  suggest: (request: { doc: string; pos: number; signal: AbortSignal; invoked: boolean }) => Promise<string | null> | AsyncIterable<string>;
  /** How long the reader must stop typing before it asks, in ms. 600 by default. */
  delay?: number;
  /**
   * Told when a suggestion is shown, taken whole or a word at a time, turned down with Escape, or left
   * to die because the reader typed or moved on — the lifecycle VS Code's inline completions report.
   */
  onEvent?: (event: { kind: "shown" | "accepted" | "partial" | "rejected" | "ignored"; text: string }) => void;
  /** What `suggest` threw, unless the reader's own edit stopped it. CodeMirror's `logException` by default. */
  onError?: (error: unknown) => void;
}

interface Ghost {
  readonly pos: number;
  readonly text: string;
}

const setGhost = StateEffect.define<Ghost | null>();

const ghostField = StateField.define<Ghost | null>({
  create: () => null,
  update(ghost, tr) {
    for (const effect of tr.effects) if (effect.is(setGhost)) return effect.value;
    return tr.docChanged || tr.selection ? null : ghost;
  },
  provide: (field) =>
    EditorView.decorations.from(field, (ghost) =>
      ghost?.text ? Decoration.set([Decoration.widget({ widget: new GhostWidget(ghost.text), side: 1 }).range(ghost.pos)]) : Decoration.none,
    ),
});

class GhostWidget extends WidgetType {
  constructor(readonly text: string) {
    super();
  }
  override eq(other: GhostWidget) {
    return other.text === this.text;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-inline-suggestion";
    span.setAttribute("aria-hidden", "true");
    span.textContent = this.text;
    return span;
  }
  override ignoreEvent() {
    return true;
  }
}

/** The ghost now showing, if any: for a host that says how to take it. */
export const inlineSuggestionAt = (state: EditorState): string | null => state.field(ghostField, false)?.text ?? null;

const nextWord = (text: string) => /^\s*\S+/.exec(text)?.[0] ?? text;

/** Asks for a suggestion now, whether or not the reader paused: a host's "suggest" command. */
export const requestInlineSuggestion = StateEffect.define<null>();

/** Takes the whole ghost, as Tab does: a host's own "accept" control. False when there is none. */
export const acceptInlineSuggestion = (view: EditorView): boolean => view.state.facet(taker)[0]?.(view, true) ?? false;
/** The extension's own `take`, so a command outside the keymap reports to the same `onEvent`. */
const taker = Facet.define<(view: EditorView, whole: boolean) => boolean>();

export function inlineSuggestion(options: InlineSuggestionOptions): Extension {
  const delay = options.delay ?? 600;

  const take = (view: EditorView, whole: boolean) => {
    const ghost = view.state.field(ghostField);
    if (!ghost?.text) return false;
    const text = whole ? ghost.text : nextWord(ghost.text);
    const rest = ghost.text.slice(text.length);
    view.dispatch({
      changes: { from: ghost.pos, insert: text },
      selection: { anchor: ghost.pos + text.length },
      effects: setGhost.of(rest ? { pos: ghost.pos + text.length, text: rest } : null),
      userEvent: "input.complete",
    });
    options.onEvent?.({ kind: whole || !rest ? "accepted" : "partial", text });
    return true;
  };

  const asker = ViewPlugin.fromClass(
    class {
      timer: ReturnType<typeof setTimeout> | undefined;
      controller: AbortController | undefined;
      constructor(readonly view: EditorView) {}
      update(update: ViewUpdate) {
        const had = update.startState.field(ghostField);
        const ours = update.transactions.some((tr) => tr.effects.some((e) => e.is(setGhost)));
        if (had && !update.state.field(ghostField) && !ours) options.onEvent?.({ kind: "ignored", text: had.text });
        const invoked = update.transactions.some((tr) => tr.effects.some((e) => e.is(requestInlineSuggestion)));
        const typed = update.transactions.some((tr) => tr.isUserEvent("input.type") || tr.isUserEvent("delete"));
        if (update.docChanged || update.selectionSet) this.stop();
        if (invoked) this.ask(true);
        else if (typed && update.state.selection.main.empty) this.timer = setTimeout(() => this.ask(false), delay);
      }
      stop() {
        clearTimeout(this.timer);
        this.controller?.abort();
        this.controller = undefined;
      }
      async ask(invoked: boolean) {
        this.stop();
        const controller = (this.controller = new AbortController());
        const { state } = this.view;
        const pos = state.selection.main.head;
        const doc = state.doc;
        const show = (text: string) => {
          if (controller.signal.aborted || this.view.state.doc !== doc) return false;
          this.view.dispatch({ effects: setGhost.of({ pos, text }) });
          return true;
        };
        try {
          const answer = options.suggest({ doc: doc.toString(), pos, signal: controller.signal, invoked });
          let text = "";
          if (Symbol.asyncIterator in answer) {
            for await (const piece of answer) if (!show((text += piece))) return;
          } else {
            text = (await answer) ?? "";
            if (!show(text)) return;
          }
          if (text) options.onEvent?.({ kind: "shown", text });
        } catch (error) {
          // A stop the reader caused is not a failure; anything else is the host's to hear.
          if (controller.signal.aborted) return;
          if (options.onError) options.onError(error);
          else logException(this.view.state, error);
        }
      }
      destroy() {
        this.stop();
      }
    },
  );

  return [
    ghostField,
    asker,
    taker.of(take),
    Prec.highest(
      keymap.of([
        { key: "Tab", run: (view) => take(view, true) },
        { key: "Mod-ArrowRight", run: (view) => take(view, false) },
        {
          key: "Escape",
          run: (view) => {
            const ghost = view.state.field(ghostField);
            if (!ghost) return false;
            view.dispatch({ effects: setGhost.of(null) });
            options.onEvent?.({ kind: "rejected", text: ghost.text });
            return true;
          },
        },
      ]),
    ),
    EditorView.theme({ ".cm-inline-suggestion": { color: "var(--muted-foreground)", opacity: "0.8" } }),
  ];
}
