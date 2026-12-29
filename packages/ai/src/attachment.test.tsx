import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Attachment, Attachments } from "./attachment.js";

describe("Attachment", () => {
  it("draws the short name, and the cross only when it can be removed", async () => {
    const onRemove = vi.fn();
    render(
      <Attachments>
        <Attachment name="shop.shex" onRemove={onRemove} />
        <Attachment name="orders.csv" />
      </Attachments>,
    );
    expect(screen.getByText("shop.shex")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Remove orders.csv" })).toBeNull();
    await userEvent.setup().click(screen.getByRole("button", { name: "Remove shop.shex" }));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it("hides the cross until hover or keyboard focus, and never under a coarse pointer", () => {
    render(<Attachment name="shop.shex" onRemove={() => {}} />);
    const cross = screen.getByRole("button", { name: "Remove shop.shex" });
    for (const name of ["opacity-0", "group-hover/attachment:opacity-100", "focus-visible:opacity-100", "pointer-coarse:opacity-100"])
      expect(cross.classList.contains(name)).toBe(true);
  });

  it("says what the name stands for in a tooltip, and takes the host's words for the cross", async () => {
    render(<Attachment detail="nobel/awards.csv" name="awards.csv" onRemove={() => {}} translations={{ remove: (name) => `Quitar ${name}` }} />);
    expect(screen.getByRole("button", { name: "Quitar awards.csv" })).not.toBeNull();
    await userEvent.setup().hover(screen.getByText("awards.csv"));
    expect(await screen.findByText("nobel/awards.csv")).not.toBeNull();
  });
});
