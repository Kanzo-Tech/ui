import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AskSteps } from "./ask-steps.js";

describe("AskSteps", () => {
  it("is open on the step in hand while Ask works, and says how long it took once it is done", async () => {
    const working = { steps: [{ id: "read", status: "complete" }, { id: "write", status: "active" }] } as const;
    const { rerender } = render(<AskSteps steps={working} />);
    expect(screen.getByRole("button", { name: /Wrote the query…/ })).toBeDefined();
    expect(await screen.findByText("Read the question")).toBeDefined();

    const done = {
      steps: [...working.steps.slice(0, 1), { id: "write", status: "complete" }, { id: "run", status: "complete", detail: "4 rows", sql: "SELECT 1" }],
      ms: 3240,
    } as const;
    rerender(<AskSteps steps={done} />);
    expect(screen.getByRole("button", { name: /Ran 1 query · 3.2 s/ })).toBeDefined();
  });

  it("says no query ran when the turn ended before one did", () => {
    render(<AskSteps steps={{ steps: [{ id: "read", status: "complete" }, { id: "write", status: "complete" }], ms: 9000 }} />);
    expect(screen.getByRole("button", { name: /Ran no query · 9 s/ })).toBeDefined();
  });
});
