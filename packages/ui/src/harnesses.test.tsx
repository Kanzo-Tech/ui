import { DockHarness, FindingsBadgeHarness, FindingsItemHarness } from "@kanzo-tech/testing";
import { dom } from "@kanzo-tech/testing/dom";
import { render } from "@testing-library/react";
import { InfoIcon, MessageCircleIcon } from "lucide-react";
import { useState } from "react";
import { describe, expect, expectTypeOf, it } from "vitest";
import {
  FindingsBadge,
  FindingsContent,
  FindingsGroup,
  FindingsItem,
  FindingsList,
  FindingsRoot,
} from "./composites/findings.js";
import { type Finding, type FindingSeverity, groupFindings, tallyFindings } from "./lib/findings.js";
import { ShellDockItem, ShellDockSwitcher } from "./layouts/shell-dock.js";
import { DiagnosticList } from "./simples/diagnostic.js";

const writ = { id: "writ", label: "Writ" };

const breach = (focus: string, message: string, severity: Finding["severity"]): Finding<string> => ({
  severity,
  message,
  rule: writ,
  place: focus,
});

describe("FindingsBadgeHarness", () => {
  it("reads the tally, lists the groups, finds an item by its message and acts on it", async () => {
    const env = dom();
    const shown: string[] = [];
    const findings = [
      breach("Ledger/1", "The seal is faded", "warning"),
      breach("Ledger/2", "No date on the writ", "violation"),
    ];
    const tally = tallyFindings(findings);
    render(
      <FindingsRoot tally={tally}>
        <FindingsBadge>{(t) => `${t?.total ?? 0} findings`}</FindingsBadge>
        <FindingsContent>
          <FindingsList>
            <FindingsGroup tally={tally} title="LedgerShape">
              {findings.map((finding) => (
                <FindingsItem
                  action={{ label: "Show", run: () => shown.push(finding.place) }}
                  describe={(place) => ({ where: place })}
                  finding={finding}
                  key={finding.place}
                />
              ))}
            </FindingsGroup>
          </FindingsList>
        </FindingsContent>
      </FindingsRoot>,
    );
    const badge = await env.getHarness(FindingsBadgeHarness);
    expect(await badge.tally()).toBe("2 findings");
    expect(await badge.groups()).toEqual(["LedgerShape"]);
    const item = await badge.item("No date on the writ");
    expect(await item.severity()).toBe("violation");
    expect(await item.where()).toBe("Ledger/2");
    await item.act("Show");
    expect(shown).toEqual(["Ledger/2"]);
  });
});

describe("FindingsItemHarness", () => {
  it("reads an item outside any popover, one result or a group's count and sample", async () => {
    const env = dom();
    const findings = Array.from({ length: 5 }, (_, i) => breach(`Ledger/${i}`, "No date on the writ", "violation"));
    const [group] = groupFindings(findings, (finding) => finding.rule.id, 2);
    render(
      <DiagnosticList>
        <FindingsItem describe={(place) => ({ where: place })} finding={breach("Ledger/9", "The seal is faded", "info")} />
        <FindingsItem describe={(place) => ({ where: place })} finding={group!}>
          date
        </FindingsItem>
      </DiagnosticList>,
    );
    const [one, many] = await env.getAllHarnesses(FindingsItemHarness);
    expect(await one!.severity()).toBe("info");
    expect(await one!.message()).toBe("The seal is faded");
    expect(await one!.count()).toBe(1);

    expect(await many!.count()).toBe(5);
    expect(await many!.where()).toBe("date");
    expect(await many!.sample()).toEqual(["Ledger/0", "Ledger/1"]);
  });

  it("reads a severity as FindingSeverity, the one name it has", () => {
    // `@kanzo-tech/testing` imports nothing of the components', so it states the union and names it
    // no second time; this is what fails when the two drift apart.
    expectTypeOf<Awaited<ReturnType<FindingsItemHarness["severity"]>>>().toEqualTypeOf<FindingSeverity>();
  });
});

describe("DockHarness", () => {
  it("opens a panel by its label, and collapses the dock when the open one is pressed again", async () => {
    const env = dom();
    function Dock() {
      const [open, setOpen] = useState<"info" | "ask" | null>("info");
      return (
        <ShellDockSwitcher aria-label="Side panels" onValueChange={setOpen} value={open}>
          <ShellDockItem icon={InfoIcon} label="Info" value="info" />
          <ShellDockItem icon={MessageCircleIcon} label="Ask" value="ask" />
        </ShellDockSwitcher>
      );
    }
    render(<Dock />);
    const dock = await env.getHarness(DockHarness.with({ name: "Side panels" }));
    expect(await dock.current()).toBe("Info");
    await dock.open("Ask");
    expect(await dock.current()).toBe("Ask");
    await dock.close();
    expect(await dock.current()).toBeNull();
  });
});

