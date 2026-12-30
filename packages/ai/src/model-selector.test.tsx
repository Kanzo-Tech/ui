import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { type ModelConnection, ModelSelector } from "./model-selector.js";

const CONNECTIONS: ModelConnection[] = [
  { id: "ollama", name: "Ollama", local: true, to: "192.168.1.20", models: [{ id: "qwen", name: "qwen3-32b" }] },
  { id: "anthropic", name: "Anthropic", local: false, to: "Anthropic", models: [{ id: "sonnet", name: "claude-sonnet-5-6" }, { id: "haiku", name: "claude-haiku-5-5" }] },
];

describe("ModelSelector", () => {
  it("names the model on the trigger, and lists every model with its connection and where a question to it goes", async () => {
    const pick = vi.fn();
    render(<ModelSelector connections={CONNECTIONS} onValueChange={pick} value="sonnet" />);
    const trigger = screen.getByRole("button", { name: "Choose a model" });
    expect(trigger.textContent).toContain("claude-sonnet-5-6");
    expect(trigger.getAttribute("title")).toBe("Sent to Anthropic");
    expect(trigger.querySelector("[data-slot=badge]")).toBeNull();
    await userEvent.click(trigger);
    const items = await screen.findAllByRole("menuitemradio");
    expect(items.map((i) => i.textContent)).toEqual(["qwen3-32bOllama · Local", "claude-sonnet-5-6Anthropic · Sent to Anthropic", "claude-haiku-5-5Anthropic · Sent to Anthropic"]);
    expect(screen.queryByRole("menuitem", { name: "Manage models…" })).toBeNull();
    expect(items.map((i) => i.getAttribute("aria-checked"))).toEqual(["false", "true", "false"]);
    await userEvent.click(items[0]!);
    expect(pick).toHaveBeenCalledWith("qwen");
  });

  it("offers a model that is not set up without letting it be picked", async () => {
    const pick = vi.fn();
    const off: ModelConnection[] = [{ ...CONNECTIONS[0]!, models: [{ id: "qwen", name: "qwen3-32b", disabled: true, description: "Not pulled yet" }] }, CONNECTIONS[1]!];
    render(<ModelSelector connections={off} onValueChange={pick} value="sonnet" />);
    await userEvent.click(screen.getByRole("button", { name: "Choose a model" }));
    const items = await screen.findAllByRole("menuitemradio");
    expect(items[0]?.getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(items[0]!);
    expect(pick).not.toHaveBeenCalled();
  });

  it("takes the host's words for where a question goes", async () => {
    render(<ModelSelector connections={CONNECTIONS} onValueChange={() => {}} translations={{ local: "Local", sent: (to) => `Enviado a ${to}` }} value="qwen" />);
    const trigger = screen.getByRole("button", { name: "Choose a model" });
    expect(trigger.getAttribute("title")).toBe("Local");
    await userEvent.click(trigger);
    expect(await screen.findAllByText("Anthropic · Enviado a Anthropic")).toHaveLength(2);
  });

  it("ends with the host's way to manage the models, when it has one", async () => {
    const manage = vi.fn();
    render(<ModelSelector connections={CONNECTIONS} onManage={manage} onValueChange={() => {}} value="sonnet" />);
    await userEvent.click(screen.getByRole("button", { name: "Choose a model" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Manage models…" }));
    expect(manage).toHaveBeenCalledOnce();
  });
});
