import { getOriginalDoc, unifiedMergeView } from "@codemirror/merge";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";
import { mergeControls } from "./merge-controls.js";

/**
 * The buttons are `@codemirror/merge`'s controls, so each claim is what pressing one does to the
 * merge view's two documents.
 *
 * ## What these cannot prove
 *
 * - **How they look.** jsdom paints nothing; that the diff takes the theme's tokens and the buttons
 *   sit at the chunk's end was seen in the browser (the docs' *Reviewing a change*).
 */

let view: EditorView | undefined;
afterEach(() => view?.destroy());

const review = (original: string, doc: string) => {
  view = new EditorView({
    state: EditorState.create({ doc, extensions: unifiedMergeView({ original, mergeControls: mergeControls({ accept: "Keep", reject: "Undo" }) }) }),
    parent: document.body,
  });
  return view;
};
const press = (v: EditorView, type: "accept" | "reject") => {
  const button = v.dom.querySelector<HTMLButtonElement>(`[data-slot=merge-${type}]`)!;
  button.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  return button;
};

describe("mergeControls", () => {
  it("accepts and rejects a chunk with kanzo-ui's buttons", () => {
    const accepted = review("a\nb\nc", "a\nB\nc");
    const keep = press(accepted, "accept");
    expect(keep.textContent).toBe("Keep");
    expect(keep.type).toBe("button");
    expect(getOriginalDoc(accepted.state).toString()).toBe("a\nB\nc");
    accepted.destroy();

    const rejected = review("a\nb\nc", "a\nB\nc");
    expect(press(rejected, "reject").textContent).toBe("Undo");
    expect(rejected.state.doc.toString()).toBe("a\nb\nc");
  });
});
