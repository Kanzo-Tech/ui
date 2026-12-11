import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createPortal } from "react-dom";
import { describe, expect, it } from "vitest";
import { InputGroup, InputGroupAddon, InputGroupInput } from "./input-group.js";

describe("InputGroupAddon", () => {
  it("puts the caret in the field on a press of the addon, and leaves it on a press in a portal it opened", async () => {
    const user = userEvent.setup();
    render(
      <InputGroup>
        <InputGroupInput aria-label="Search" />
        <InputGroupAddon>
          <span>in</span>
          {createPortal(<div role="menuitem">orders.parquet</div>, document.body)}
        </InputGroupAddon>
      </InputGroup>,
    );
    const field = screen.getByRole("textbox", { name: "Search" });

    // A menu an addon's control opens is portalled to the body, and React bubbles a press on its
    // items through the addon: focusing the field then closes the menu before its item is picked.
    await user.click(screen.getByRole("menuitem", { name: "orders.parquet" }));
    expect(document.activeElement).not.toBe(field);

    await user.click(screen.getByText("in"));
    expect(document.activeElement).toBe(field);
  });
});
