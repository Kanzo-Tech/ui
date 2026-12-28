import { EditorView } from "@codemirror/view";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { promptOf } from "@kanzo-tech/testing";
import { APICallError } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { AssistProvider } from "./assist.js";
import { AssistEditor } from "./editor.js";
import type { AssistEvent } from "./engine.js";
import { scriptedModel } from "./testing.js";

/**
 * `AssistEditor` is `inlineSuggestion` asking the provider's model; the extension's own rules (the
 * ghost dropped on an edit, a stale answer dropped) are `@kanzo-tech/ui`'s tests. These hold what is
 * this package's: what the model is told, what the host hears, and what a failure does.
 *
 * ## What these cannot prove
 *
 * - **The pause.** Each ask here is the ✨, which takes the same path without the debounce.
 * - **Where the ghost is drawn.** jsdom lays nothing out.
 */

const ghost = () => document.querySelector(".cm-inline-suggestion")?.textContent ?? "";
const mark = () => screen.getByRole("button", { name: "AI assist" });
const view = () => EditorView.findFromDOM(document.querySelector(".cm-editor") as HTMLElement)!;
const value = () => screen.getByTestId("value").textContent;

function Notice(props: {
  model: ReturnType<typeof scriptedModel> | MockLanguageModelV4;
  onEvent?: (e: AssistEvent) => void;
  onFailure?: (e: unknown) => void;
  context?: () => string;
}) {
  const [text, setText] = useState("Three hounds seen");
  return (
    <AssistProvider context="A notice board for a village hall." model={props.model} onEvent={props.onEvent} onFailure={props.onFailure}>
      <AssistEditor
        context={props.context}
        description="What the party is walking into."
        label="Notice"
        onValueChange={setText}
        value={text}
      />
      <output data-testid="value">{text}</output>
    </AssistProvider>
  );
}

/** The caret at the end, then the ✨. */
async function ask() {
  await waitFor(() => expect(document.querySelector(".cm-editor")).not.toBeNull());
  act(() => view().dispatch({ selection: { anchor: view().state.doc.length } }));
  await userEvent.click(mark());
}
const key = (k: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(view().contentDOM, { key: k, ...init });

describe("AssistEditor — a continuation at the caret", () => {
  it("draws the continuation as ghost text, and Tab takes it", async () => {
    const onEvent = vi.fn();
    render(<Notice model={scriptedModel({ turns: [{ reply: { text: " at the ford." } }] })} onEvent={onEvent} />);
    await ask();
    await waitFor(() => expect(ghost()).toBe(" at the ford."));
    key("Tab");
    expect(value()).toBe("Three hounds seen at the ford.");
    expect(onEvent.mock.calls.map(([e]) => e.kind)).toEqual(["shown", "accepted"]);
    expect(onEvent.mock.calls[0]?.[0].field).toBe("Notice");
  });

  it("marks the field busy while asking and lit while offering, and the lit ✨ takes it", async () => {
    // A pause before the first word, so the busy state is there to be seen.
    render(<Notice model={scriptedModel({ turns: [{ reply: { text: " at the ford." } }], pace: { wait: 300 } })} />);
    await ask();
    await waitFor(() => expect(mark().getAttribute("aria-busy")).toBe("true"));
    const lit = await screen.findByRole("button", { name: "Accept suggestion" });
    expect(lit.getAttribute("data-offering")).toBe("true");
    await userEvent.click(lit);
    expect(value()).toBe("Three hounds seen at the ford.");
  });

  it("tells the model the field, its description, its own context and the form's", async () => {
    const model = scriptedModel({ turns: [{ reply: { text: " more" } }] });
    render(<Notice context={() => "Accepts: hounds, wolves, boars."} model={model} />);
    await ask();
    await waitFor(() => expect(model.doStreamCalls).toHaveLength(1));
    const prompt = promptOf(model.doStreamCalls[0]!);
    expect(prompt).toContain("Field: Notice");
    expect(prompt).toContain("What the party is walking into.");
    expect(prompt).toContain("Field context:\nAccepts: hounds, wolves, boars.");
    expect(prompt).toContain("A notice board for a village hall.");
    expect(prompt).toContain("Three hounds seen<caret/>");
  });

  it("takes one word with Ctrl+→, and lets the rest go with Esc", async () => {
    const onEvent = vi.fn();
    render(<Notice model={scriptedModel({ turns: [{ reply: { text: " at the ford." } }] })} onEvent={onEvent} />);
    await ask();
    await waitFor(() => expect(ghost()).toBe(" at the ford."));
    key("ArrowRight", { ctrlKey: true });
    expect(value()).toBe("Three hounds seen at");
    expect(ghost()).toBe(" the ford.");
    key("Escape");
    expect(ghost()).toBe("");
    expect(onEvent.mock.calls.map(([e]) => e.kind)).toEqual(["shown", "partial", "rejected"]);
  });

  it("drops a restated value before showing it", async () => {
    render(<Notice model={scriptedModel({ turns: [{ reply: { text: "Three hounds seen at dusk" } }] })} />);
    await ask();
    await waitFor(() => expect(ghost()).toBe(" at dusk"));
  });
});

describe("AssistEditor when the model fails", () => {
  const failing = (thrown: unknown) => new MockLanguageModelV4({ doStream: async () => Promise.reject(thrown) });

  it("says so under the field and hands the provider's onFailure the thrown value", async () => {
    const thrown = Object.assign(new Error("the model refused"), { code: "llm/refused" });
    const onFailure = vi.fn();
    render(<Notice model={failing(thrown)} onFailure={onFailure} />);
    await ask();
    await waitFor(() => expect(onFailure).toHaveBeenCalled());
    expect(onFailure.mock.calls[0]?.[0]).toBe(thrown);
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "the model refused");
    expect(ghost()).toBe("");
  });

  it("asks once: an error the SDK would retry is the failure, not a retry after it", async () => {
    const thrown = new APICallError({
      message: "Timeout",
      url: "http://model/v1/chat/completions",
      requestBodyValues: {},
      statusCode: 504,
      isRetryable: true,
    });
    const model = failing(thrown);
    const onFailure = vi.fn();
    render(<Notice model={model} onFailure={onFailure} />);
    await ask();
    await waitFor(() => expect(onFailure).toHaveBeenCalled());
    expect(model.doStreamCalls).toHaveLength(1);
  });
});
