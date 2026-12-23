import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { Pick } from "./tile-controls.js";

const OPTIONS = [
  { value: "count", label: "Count" },
  { value: "sum", label: "Sum" },
];

// jsdom has no scrolling; the select scrolls its list to the top when it opens.
beforeAll(() => {
  Element.prototype.scrollTo ??= () => {};
});

const positioner = () => document.querySelector<HTMLElement>("[data-scope=select][data-part=positioner]");

describe("a pick of the tile editor", () => {
  // Its button is the select's trigger and the tooltip's at once. The select finds its trigger by id
  // to place its list beside it, so the two must agree on that id: were the tooltip's to win, the
  // select would find no trigger, never place the list, and it would open at the page's corner.
  it("places its list beside its own button", async () => {
    render(<Pick label="Measure" onChange={() => {}} options={OPTIONS} value="count" />);
    await userEvent.click(screen.getByRole("combobox"));
    await screen.findByRole("listbox");
    await waitFor(() => expect(positioner()?.style.getPropertyValue("--x")).not.toBe(""));
  });

  it("gives the value chosen in the list", async () => {
    const onChange = vi.fn();
    render(<Pick label="Measure" onChange={onChange} options={OPTIONS} value="count" />);
    await userEvent.click(screen.getByRole("combobox"));
    await userEvent.click(await screen.findByRole("option", { name: "Sum" }));
    expect(onChange).toHaveBeenCalledWith("sum");
  });
});
