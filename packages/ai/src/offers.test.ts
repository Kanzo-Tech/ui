import { describe, expect, it } from "vitest";
import { askable, cleanGhost } from "./offers.js";

describe("a continuation's rules", () => {
  it.each([
    ["three characters", "abc", false],
    ["four in spaces", "  ab ", false],
    ["four characters", "abcd", true],
  ])("asks after %s only when there is enough to continue", (_, value, ask) => {
    expect(askable(value)).toBe(ask);
  });

  it.each([
    ["a continuation", "Three hounds", " seen at dusk", " seen at dusk"],
    ["a restated value", "Three hounds", "Three hounds seen", " seen"],
    ["an echo still arriving", "Three hounds", "Three ho", ""],
    ["no value", "", "Three", "Three"],
  ])("clean %s", (_, base, cont, ghost) => {
    expect(cleanGhost(base, cont)).toBe(ghost);
  });
});
