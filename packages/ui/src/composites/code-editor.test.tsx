import { EditorView } from "@codemirror/view";
import { act, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KanzoThemeProvider } from "../theme/kanzo-theme-provider.js";
import { type Tag, tags as t } from "@lezer/highlight";
import { CodeEditor, kanzoHighlightStyle } from "./code-editor.js";

/**
 * **The `darkTheme` facet follows the page, and nothing else in this repository can see that.**
 *
 * `codemirror-dark-parity.test.ts` proves both halves of CodeMirror's base theme are overridden;
 * it would stay green with the facet pinned false, which is how it lived for months. This is the
 * other half of that pair: the facet is a boolean in the editor's state, so it can be read
 * directly, and a value read out of `EditorState` is the one claim about appearance jsdom can
 * actually settle — it applies no stylesheet, so nothing here is a colour.
 *
 * ## What these cannot prove
 *
 * - **No pixel changes hands.** That `&dark .cm-gutters` then wins over `&light .cm-gutters` is
 *   CodeMirror's business and is not exercised.
 * - **Only the provider's answer is tested.** An app that writes `.dark` onto `<html>` without a
 *   `KanzoThemeProvider` gets a light facet, and that is the documented behaviour rather than an
 *   oversight — but it is untested here because there is nothing to read it from.
 */

// jsdom ships no `matchMedia`; stub it per-file (do not edit `@kanzo-tech/testing/jsdom`).
const stubMatchMedia = (matches = false) =>
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });

describe("the editor's dark facet", () => {
  beforeEach(() => {
    stubMatchMedia(false);
    localStorage.clear();
    document.documentElement.classList.remove("dark");
  });
  afterEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove("dark");
  });

  it("is false with no provider above it, which is where it always sat", async () => {
    let view: EditorView | null = null;
    render(<CodeEditor value="a basilisk" onView={(v) => (view = v)} />);
    await waitFor(() => expect(view).not.toBeNull());

    expect((view as unknown as EditorView).state.facet(EditorView.darkTheme)).toBe(false);
  });

  it("is true where the provider resolved the dark side", async () => {
    let view: EditorView | null = null;
    render(
      <KanzoThemeProvider defaults={{ appearance: "dark" }}>
        <CodeEditor value="a basilisk" onView={(v) => (view = v)} />
      </KanzoThemeProvider>,
    );
    await waitFor(() => expect(view).not.toBeNull());

    expect((view as unknown as EditorView).state.facet(EditorView.darkTheme)).toBe(true);
  });

  it("follows a side change without rebuilding the editor", async () => {
    let view: EditorView | null = null;
    const seen: EditorView[] = [];
    const { rerender } = render(
      <KanzoThemeProvider defaults={{ appearance: "light" }}>
        <CodeEditor
          value="a basilisk"
          onView={(v) => {
            view = v;
            if (v) seen.push(v);
          }}
        />
      </KanzoThemeProvider>,
    );
    await waitFor(() => expect(view).not.toBeNull());
    expect((view as unknown as EditorView).state.facet(EditorView.darkTheme)).toBe(false);

    rerender(
      <KanzoThemeProvider defaults={{ appearance: "dark" }}>
        <CodeEditor
          value="a basilisk"
          onView={(v) => {
            view = v;
            if (v) seen.push(v);
          }}
        />
      </KanzoThemeProvider>,
    );

    await waitFor(() =>
      expect((view as unknown as EditorView).state.facet(EditorView.darkTheme)).toBe(true),
    );
    // The compartment is the point: a rebuilt view would lose undo history, scroll and selection on
    // every appearance flip, and the assertion above cannot tell the two apart.
    expect(seen).toHaveLength(1);
  });
});

describe("kanzoHighlightStyle", () => {
  // The tags `@fossil-lang/codemirror-fossil` emits, lexical and semantic, and where each lands.
  // Hue for what a program is made of and what must be seen in it; ink by weight for the rest.
  const rule = (tag: Tag) => {
    const cls = kanzoHighlightStyle.style([tag]) ?? "";
    return kanzoHighlightStyle.module?.getRules().split("\n").find((r) => cls && r.includes(`.${cls.split(" ")[0]}`)) ?? "";
  };

  it.each([
    ["typeName", t.typeName, "--syntax-type"],
    ["definition(typeName)", t.definition(t.typeName), "--syntax-type"],
    ["keyword", t.keyword, "--syntax-keyword"],
    ["logicOperator", t.logicOperator, "--syntax-keyword"],
    ["string", t.string, "--syntax-string"],
    ["special(brace)", t.special(t.brace), "--syntax-number"],
    ["bool", t.bool, "--syntax-number"],
    ["null", t.null, "--syntax-number"],
    ["integer", t.integer, "--syntax-number"],
    ["float", t.float, "--syntax-number"],
    ["namespace", t.namespace, "--syntax-link"],
    ["special(variableName)", t.special(t.variableName), "--syntax-link"],
    ["variableName", t.variableName, "--foreground"],
    ["definition(variableName)", t.definition(t.variableName), "--foreground"],
    ["attributeName", t.attributeName, "--foreground"],
    ["definition(attributeName)", t.definition(t.attributeName), "--foreground"],
    ["definition(propertyName)", t.definition(t.propertyName), "--foreground"],
    ["propertyName", t.propertyName, "--muted-foreground"],
    ["function(variableName)", t.function(t.variableName), "--muted-foreground"],
    ["standard(namespace)", t.standard(t.namespace), "--muted-foreground"],
    ["standard(typeName)", t.standard(t.typeName), "--muted-foreground"],
    ["definitionOperator", t.definitionOperator, "--faint"],
    ["derefOperator", t.derefOperator, "--faint"],
    ["paren", t.paren, "--faint"],
  ] as const)("paints %s with %s", (_name, tag, token) => {
    expect(rule(tag)).toContain(`var(${token})`);
  });

  it("weights a declaration above its uses", () => {
    expect(rule(t.definition(t.variableName))).toContain("font-weight: 600");
    expect(rule(t.definition(t.typeName))).toContain("font-weight: 600");
    expect(rule(t.variableName)).not.toContain("font-weight");
    expect(rule(t.typeName)).not.toContain("font-weight");
  });

  it("grounds a connection, and not the library beside it", () => {
    expect(rule(t.namespace)).toContain("background-color");
    expect(rule(t.standard(t.namespace))).not.toContain("background-color");
  });
});

describe("a value the parent hands the editor", () => {
  beforeEach(() => stubMatchMedia(false));

  // CodeMirror reports focus 10 ms after the event, and that report is what the editor reconciles on.
  const focused = () =>
    document.querySelector("[data-slot=code-editor-surface]")?.hasAttribute("data-focused") ?? false;

  async function mount(value: string) {
    let view: EditorView | null = null;
    const onChange = vi.fn();
    const tree = (next: string) => (
      <CodeEditor value={next} onChange={onChange} onView={(v) => (view = v)} />
    );
    const result = render(tree(value));
    await waitFor(() => expect(view).not.toBeNull());
    const editor = view as unknown as EditorView;
    return {
      editor,
      onChange,
      rerender: (next: string) => result.rerender(tree(next)),
      doc: () => editor.state.doc.toString(),
    };
  }

  it("is applied at once while the editor is unfocused, and is not reported back as a change", async () => {
    const { doc, onChange, rerender } = await mount("a wyrm");
    rerender("a mimic");
    await waitFor(() => expect(doc()).toBe("a mimic"));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("waits while the editor has focus, and is applied on blur", async () => {
    const { doc, editor, onChange, rerender } = await mount("a wyrm");
    act(() => editor.focus());
    await waitFor(() => expect(focused()).toBe(true));

    rerender("a mimic");
    expect(doc()).toBe("a wyrm");

    act(() => editor.contentDOM.blur());
    await waitFor(() => expect(doc()).toBe("a mimic"));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("does not put back, on blur, a value the parent never changed over what was typed", async () => {
    const { doc, editor, onChange } = await mount("a wyrm");
    act(() => editor.focus());
    await waitFor(() => expect(focused()).toBe(true));
    act(() => editor.dispatch({ changes: { from: 0, insert: "not " } }));
    expect(onChange).toHaveBeenCalledWith("not a wyrm");

    act(() => editor.contentDOM.blur());
    await waitFor(() => expect(focused()).toBe(false));
    expect(doc()).toBe("not a wyrm");
  });
});
