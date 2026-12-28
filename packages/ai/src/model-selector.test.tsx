import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ModelSelector, type ModelOption } from "./model-selector.js";

const MODELS: ModelOption[] = [
  { id: "browser", name: "Qwen3-4B", description: "Fast answers and charts.", private: true },
  { id: "workspace", name: "gpt-oss-120b", description: "Thinks deeper.", private: false },
];

describe("ModelSelector", () => {
  it("names the picked model, and says on each choice whether the question leaves the browser", async () => {
    const pick = vi.fn();
    render(<ModelSelector models={MODELS} onValueChange={pick} value="browser" />);
    const trigger = screen.getByRole("button", { name: "Choose a model" });
    expect(trigger.textContent).toContain("Qwen3-4B");
    await userEvent.click(trigger);
    const items = await screen.findAllByRole("menuitemradio");
    expect(items.map((item) => item.textContent)).toEqual(["Qwen3-4BPrivateFast answers and charts.", "gpt-oss-120bLeaves browserThinks deeper."]);
    expect(items[0]?.getAttribute("aria-checked")).toBe("true");
    await userEvent.click(items[1]!);
    expect(pick).toHaveBeenCalledWith("workspace");
  });

  it("offers a model that is not set up without letting it be picked", async () => {
    const pick = vi.fn();
    render(<ModelSelector models={[MODELS[0]!, { ...MODELS[1]!, disabled: true }]} onValueChange={pick} value="browser" />);
    await userEvent.click(screen.getByRole("button", { name: "Choose a model" }));
    const items = await screen.findAllByRole("menuitemradio");
    expect(items[1]?.getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(items[1]!);
    expect(pick).not.toHaveBeenCalled();
  });
});
