import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useKeyed } from "./use-keyed.js";

describe("useKeyed", () => {
  it("keeps the same value while the key is the same, and makes a new one when it moves", () => {
    const { result, rerender } = renderHook(({ key }) => useKeyed(() => ({ key }), key), {
      initialProps: { key: "a" },
    });
    const first = result.current;
    rerender({ key: "a" });
    expect(result.current).toBe(first);
    rerender({ key: "b" });
    expect(result.current).not.toBe(first);
    expect(result.current).toEqual({ key: "b" });
  });

  it("compares an array key element by element", () => {
    const engine = {};
    const { result, rerender } = renderHook(({ key }) => useKeyed(() => ({}), key), {
      initialProps: { key: [engine, "x"] as unknown[] },
    });
    const first = result.current;
    rerender({ key: [engine, "x"] });
    expect(result.current).toBe(first);
    rerender({ key: [{}, "x"] });
    expect(result.current).not.toBe(first);
  });
});
