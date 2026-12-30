import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { type ModelConnection, ModelSelector } from "./model-selector.js";

const CONNECTIONS: ModelConnection[] = [
  { id: "ollama", name: "Ollama", local: true, to: "192.168.1.20", models: [{ id: "qwen", name: "qwen3-32b" }] },
  { id: "anthropic", name: "Anthropic", local: false, to: "Anthropic", models: [{ id: "sonnet", name: "claude-sonnet-5-6" }, { id: "haiku", name: "claude-haiku-5-5" }] },
];

describe("ModelSelector", () => {
  it("names the model on the trigger, and lists every model with a Local or Cloud badge, who receives it in the title", async () => {
    const pick = vi.fn();
    render(<ModelSelector connections={CONNECTIONS} onValueChange={pick} value="sonnet" />);
    const trigger = screen.getByRole("button", { name: "Choose a model" });
    expect(trigger.textContent).toContain("claude-sonnet-5-6");
    expect(trigger.getAttribute("title")).toBe("Sent to Anthropic");
    expect(trigger.querySelector("[data-slot=badge]")).toBeNull();
    await userEvent.click(trigger);
    const items = await screen.findAllByRole("menuitemradio");
    expect(items.map((i) => i.textContent)).toEqual(["qwen3-32bLocal", "claude-sonnet-5-6Cloud", "claude-haiku-5-5Cloud"]);
    expect(items.map((i) => i.getAttribute("title"))).toEqual(["Local", "Sent to Anthropic", "Sent to Anthropic"]);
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
    render(<ModelSelector connections={CONNECTIONS} onValueChange={() => {}} translations={{ local: "Local", cloud: "Nube", sent: (to) => `Enviado a ${to}` }} value="qwen" />);
    const trigger = screen.getByRole("button", { name: "Choose a model" });
    expect(trigger.getAttribute("title")).toBe("Local");
    await userEvent.click(trigger);
    expect(await screen.findAllByText("Nube")).toHaveLength(2);
    expect((await screen.findAllByRole("menuitemradio"))[1]?.getAttribute("title")).toBe("Enviado a Anthropic");
  });

  it("names the connection only where two connections serve the same model", async () => {
    const twice: ModelConnection[] = [...CONNECTIONS, { id: "bedrock", name: "Bedrock", local: false, to: "AWS", models: [{ id: "sonnet-aws", name: "claude-sonnet-5-6" }] }];
    render(<ModelSelector connections={twice} onValueChange={() => {}} value="sonnet" />);
    await userEvent.click(screen.getByRole("button", { name: "Choose a model" }));
    const items = await screen.findAllByRole("menuitemradio");
    expect(items.map((i) => i.textContent)).toEqual(["qwen3-32bLocal", "claude-sonnet-5-6AnthropicCloud", "claude-haiku-5-5Cloud", "claude-sonnet-5-6BedrockCloud"]);
  });

  it("ends with the host's way to manage the models, when it has one", async () => {
    const manage = vi.fn();
    render(<ModelSelector connections={CONNECTIONS} onManage={manage} onValueChange={() => {}} value="sonnet" />);
    await userEvent.click(screen.getByRole("button", { name: "Choose a model" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Manage models…" }));
    expect(manage).toHaveBeenCalledOnce();
  });
});
