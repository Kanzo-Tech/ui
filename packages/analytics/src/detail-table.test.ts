import { describe, expect, it } from "vitest";
import { formatTemporal } from "./detail-table.js";

describe("formatTemporal", () => {
  const midnight = Date.UTC(2024, 2, 5);

  it("shows a date as the day it is, in any zone", () => {
    expect(formatTemporal("date", midnight)).toBe(new Date(midnight).toLocaleDateString(undefined, { timeZone: "UTC" }));
    expect(formatTemporal("date", midnight)).not.toMatch(/:/);
  });

  it("shows a timestamp, an instant, in the viewer's zone", () => {
    const at = Date.UTC(2024, 2, 5, 14, 30);
    expect(formatTemporal("timestamp", at)).toBe(new Date(at).toLocaleString());
    expect(formatTemporal("timestamp", BigInt(at))).toBe(new Date(at).toLocaleString());
  });

  it("shows a year as its number, and leaves a time of day and an unreadable value as they came", () => {
    expect(formatTemporal("year", 1901)).toBe("1901");
    expect(formatTemporal("time", "14:30:00")).toBe("14:30:00");
    expect(formatTemporal("date", "not a date")).toBe("not a date");
  });
});
