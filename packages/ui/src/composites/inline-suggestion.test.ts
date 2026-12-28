import { EditorState } from "@codemirror/state";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { acceptInlineSuggestion, inlineSuggestion, inlineSuggestionAt, requestInlineSuggestion } from "./inline-suggestion.js";

/**
 * The ghost is CodeMirror state, so each claim is read off the state, not off a pixel.
 *
 * ## What these cannot prove
 *
 * - **Where the ghost is drawn.** jsdom lays nothing out; that the widget sits after the caret on the
 *   same line was seen in the browser and is held only by `side: 1`.
 * - **Mod is Ctrl here.** jsdom is not a Mac, so ⌘ is not exercised.
 * - **The pause.** The debounce is not timed here; `requestInlineSuggestion` takes the same path
 *   without it.
 */

let view: EditorView | undefined;
afterEach(() => view?.destroy());

const editor = (doc: string, options: Parameters<typeof inlineSuggestion>[0]) => {
  view = new EditorView({
    state: EditorState.create({ doc, selection: { anchor: doc.length }, extensions: inlineSuggestion(options) }),
    parent: document.body,
  });
  return view;
};
const key = (v: EditorView, key: string, mod = false) =>
  runScopeHandlers(v, new KeyboardEvent("keydown", { key, ctrlKey: mod }), "editor");
const ask = (v: EditorView) => v.dispatch({ effects: requestInlineSuggestion.of(null) });

describe("inlineSuggestion", () => {
  it("shows what suggest answers after the caret, and Tab takes it whole", async () => {
    const v = editor("Don Quijote de", { suggest: async () => " la Mancha" });
    ask(v);
    await vi.waitFor(() => expect(inlineSuggestionAt(v.state)).toBe(" la Mancha"));
    expect(v.dom.querySelector(".cm-inline-suggestion")?.textContent).toBe(" la Mancha");
    expect(key(v, "Tab")).toBe(true);
    expect(v.state.doc.toString()).toBe("Don Quijote de la Mancha");
    expect(inlineSuggestionAt(v.state)).toBeNull();
  });

  it("takes a word at a time with Mod-ArrowRight, and the rest stays", async () => {
    const v = editor("Don Quijote", { suggest: async () => " de la Mancha" });
    ask(v);
    await vi.waitFor(() => expect(inlineSuggestionAt(v.state)).not.toBeNull());
    key(v, "ArrowRight", true);
    expect(v.state.doc.toString()).toBe("Don Quijote de");
    expect(inlineSuggestionAt(v.state)).toBe(" la Mancha");
  });

  it("grows as a stream arrives", async () => {
    const v = editor("a", {
      async *suggest() {
        yield "b";
        yield "c";
      },
    });
    ask(v);
    await vi.waitFor(() => expect(inlineSuggestionAt(v.state)).toBe("bc"));
  });

  it("lets go on Escape and on any edit, and drops an answer to a document that has changed", async () => {
    const events: string[] = [];
    let release: (text: string) => void = () => {};
    const v = editor("x", {
      suggest: () => new Promise<string>((r) => (release = r)),
      onEvent: (e) => events.push(e.kind),
    });
    ask(v);
    v.dispatch({ changes: { from: 1, insert: "y" }, selection: { anchor: 2 } });
    release("late");
    await Promise.resolve();
    expect(inlineSuggestionAt(v.state)).toBeNull();

    ask(v);
    release(" z");
    await vi.waitFor(() => expect(inlineSuggestionAt(v.state)).toBe(" z"));
    expect(key(v, "Escape")).toBe(true);
    expect(inlineSuggestionAt(v.state)).toBeNull();
    expect(events).toEqual(["shown", "rejected"]);
  });

  it("leaves Tab to the editor when there is nothing to take", () => {
    const v = editor("x", { suggest: async () => null });
    expect(key(v, "Tab")).toBe(false);
    expect(acceptInlineSuggestion(v)).toBe(false);
  });

  it("takes it from a host's own control, and says so as Tab would", async () => {
    const events: string[] = [];
    const v = editor("a", { suggest: async () => "b", onEvent: (e) => events.push(e.kind) });
    ask(v);
    await vi.waitFor(() => expect(inlineSuggestionAt(v.state)).toBe("b"));
    expect(acceptInlineSuggestion(v)).toBe(true);
    expect(v.state.doc.toString()).toBe("ab");
    expect(events).toEqual(["shown", "accepted"]);
  });
});
