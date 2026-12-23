import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DataList, DataListItem, DataListItemLabel, DataListItemValue } from "./data-list";

const record = (variant?: "plain" | "muted") => (
  <DataList aria-label="Record" variant={variant}>
    <DataListItem>
      <DataListItemLabel>Location</DataListItemLabel>
      <DataListItemValue>s3://acme/raw/</DataListItemValue>
    </DataListItem>
  </DataList>
);

describe("DataList", () => {
  it("is a definition list whatever its surface", () => {
    const { container } = render(record("muted"));

    expect(container.querySelector("dl > div > dt")?.textContent).toBe("Location");
    expect(screen.getByText("s3://acme/raw/").tagName).toBe("DD");
  });

  it("states its surface, plain unless asked", () => {
    const { container, rerender } = render(record());
    expect(container.querySelector("dl")?.getAttribute("data-variant")).toBe("plain");

    rerender(record("muted"));
    expect(container.querySelector("dl")?.getAttribute("data-variant")).toBe("muted");
  });
});
