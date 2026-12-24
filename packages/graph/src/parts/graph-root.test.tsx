import { Page } from "../../test/page";
import { act, render, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { attach, settle } from "../../test/corpus";
import { isProblem } from "@kanzo-tech/shared";
import { GraphCanvas } from "./graph-canvas";
import { GraphRoot } from "./graph-root";
import { useGraphContext } from "../react/use-graph-context";
import { internalsOf, useGraph } from "../react/use-graph";
import { useGraphState } from "../react/use-graph-state";

/**
 * The adapter: the store's lifetime in React, and the renderer's in the element. jsdom has no WebGL,
 * which is what makes the renderer's construction countable — it declines once per build, through
 * `onFailure`.
 */

describe("GraphRoot and GraphCanvas", () => {
  it("declines in an environment with no WebGL, says so once as graph/no-webgl, and says it failed", async () => {
    const onFailure = vi.fn();
    const statuses: string[] = [];
    function Status() {
      statuses.push(useGraphState((s) => s.status));
      return null;
    }
    const corpus = await attach();
    render(
      <Page corpus={corpus} onFailure={onFailure}>
        <GraphRoot>
          <GraphCanvas />
          <Status />
        </GraphRoot>
      </Page>,
    );
    expect(statuses.at(-1)).toBe("failed");
    expect(onFailure).toHaveBeenCalledTimes(1);
    expect(isProblem(onFailure.mock.calls[0]?.[0], "graph/no-webgl")).toBe(true);
  });

  it("does not rebuild the renderer because a callback changed identity", async () => {
    const corpus = await attach();
    const calls: string[] = [];
    const tree = (tag: string) => (
      <Page corpus={corpus} onFailure={(error) => calls.push(`${tag}:${String(error)}`)}>
        <GraphRoot>
          <GraphCanvas />
        </GraphRoot>
      </Page>
    );
    const { rerender } = render(tree("a"));
    rerender(tree("b"));
    rerender(tree("c"));
    expect(calls).toHaveLength(1);
  });

  it("gives its parts the api through the context, and refuses outside a root", async () => {
    const seen: unknown[] = [];
    function Part() {
      seen.push(useGraphState((s) => s.total));
      return null;
    }
    const corpus = await attach();
    render(
      <Page corpus={corpus}>
        <GraphRoot>
          <Part />
        </GraphRoot>
      </Page>,
    );
    await act(() => settle(corpus));
    expect(seen.at(-1)).toBe(20);
    expect(() => renderHook(() => useGraphContext())).toThrow(/inside a <GraphRoot>/);
  });
});

describe("useGraphState", () => {
  it("keeps the api's identity across hovers, and re-renders a part only on the slice it selects", async () => {
    const corpus = await attach();
    const apis = new Set<unknown>();
    let toolRenders = 0;
    let hoverRenders = 0;
    function Host() {
      apis.add(useGraphContext());
      return null;
    }
    function ToolPart() {
      useGraphState((s) => s.tool);
      toolRenders += 1;
      return null;
    }
    function HoverPart() {
      useGraphState((s) => s.hovered);
      hoverRenders += 1;
      return null;
    }
    const held: { store: ReturnType<typeof internalsOf>["store"] | null } = { store: null };
    function Hold() {
      held.store = internalsOf(useGraphContext()).store;
      return null;
    }
    render(
      <Page corpus={corpus}>
        <GraphRoot>
          <Host />
          <ToolPart />
          <HoverPart />
          <Hold />
        </GraphRoot>
      </Page>,
    );
    const [tools, hovers] = [toolRenders, hoverRenders];
    act(() => held.store?.hover(3));
    act(() => held.store?.hover(4));
    expect(hoverRenders - hovers).toBe(2);
    expect(toolRenders).toBe(tools);
    expect(apis.size).toBe(1);
  });
});

describe("useGraph", () => {
  it("does not reach setOptions on a render that changed no prop", async () => {
    const corpus = await attach();
    const look = { vignette: true };
    // The page's `onFailure` is a new function on every render of the wrapper, as a host's inline one is.
    const { rerender, result } = renderHook(({ tag }: { tag: string }) => useGraph({ fill: "team", look, title: tag === "" ? "never" : undefined }), {
      initialProps: { tag: "a" },
      wrapper: ({ children }) => (
        <Page corpus={corpus}>
          {children}
        </Page>
      ),
    });
    const options = result.current.getState().options;
    rerender({ tag: "b" });
    rerender({ tag: "c" });
    expect(result.current.getState().options).toBe(options);
  });

  it("hands the store a new binding when a prop moves", async () => {
    const corpus = await attach();
    const { rerender } = renderHook(
      ({ fill }: { fill: string }) => useGraph({ fill }),
      { initialProps: { fill: "team" }, wrapper: ({ children }) => <Page corpus={corpus}>{children}</Page> },
    );
    await act(() => settle(corpus));
    rerender({ fill: "score" });
    await act(() => settle(corpus));
    expect(corpus.sent.at(-1)).toContain('"score"');
  });
});
