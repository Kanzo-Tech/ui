import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  Clipboard,
  ClipboardControl,
  ClipboardValue,
} from "./clipboard.js";

describe("ClipboardValue", () => {
  it("renders the root's value as text, without an editable control", () => {
    render(
      <Clipboard value="https://kanzo.tech/share/abc">
        <ClipboardControl>
          <ClipboardValue />
        </ClipboardControl>
      </Clipboard>
    );

    expect(screen.getByText("https://kanzo.tech/share/abc")).not.toBeNull();
    expect(document.querySelector("input")).toBeNull();
  });

  it("owns its data-slot after the spread, so a caller cannot erase it", () => {
    render(
      <Clipboard value="x">
        <ClipboardValue
          {...({ "data-slot": "whatever" } as Record<string, string>)}
        />
      </Clipboard>
    );

    expect(
      document.querySelector("[data-slot=clipboard-value]")
    ).not.toBeNull();
    expect(document.querySelector("[data-slot=whatever]")).toBeNull();
  });

  it("draws the field box its recipe shares with ClipboardInput", () => {
    render(
      <Clipboard value="x">
        <ClipboardValue />
      </Clipboard>
    );

    const value = document.querySelector(
      "[data-slot=clipboard-value]"
    ) as HTMLElement;

    expect(value.className).toContain("border-input");
    expect(value.className).toContain("text-muted-foreground");
  });
});
