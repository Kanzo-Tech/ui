import { MosaicProvider, useMosaic } from "@kanzo-tech/mosaic/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { clauseLabel, clausePoints, onRelation, patternKey, relationOver, type Selection } from "@kanzo-tech/mosaic";
import { autoDashboard, type Dashboards, type DashboardSpec } from "@kanzo-tech/analytics";
import { useState } from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { testDatabase, type TestDatabase } from "../testing/duckdb.js";
import { KNOWS, PERSON, SNB } from "../testing/snb.js";
import type { AnswerOutput } from "./read.js";
import { readFor } from "../testing/answer.js";
import { AnswerCard, type AnswerAdded } from "./answer-card.js";
import type { AnswerRelation } from "./answer.js";
import { answerRelation, type AskSpec } from "./ask.js";

/** What the host keeps a person's dashboard by. */
const KEY = patternKey(PERSON);

/** The host's one client: every read the parts make is a query on it. */
const queries = new QueryClient();

let db: TestDatabase;
let person: AnswerRelation;
let output: AnswerOutput;
let everyone: AnswerOutput;
let first: AnswerOutput;
let knowing: AnswerOutput;

beforeAll(async () => {
  db = await testDatabase();
  [person] = [answerRelation(PERSON, SNB)];
  output = await ask({ match: PERSON, where: [{ field: "person.gender", in: ["female"] }], show: { kind: "stat", measure: { op: "count" } } });
  // keasy's snb-ask: a bar of every category, and nothing to narrow it — every person is in one.
  everyone = await ask({ match: PERSON, show: { kind: "chart", type: "bar", x: "person.gender", y: { op: "count" } } });
  // The same bars, ranked down to the first: one gender of two.
  first = await ask({ match: PERSON, top: 1, show: { kind: "chart", type: "bar", x: "person.gender", y: { op: "count" } } });
  // Across edges — counting whom they know — every category still keeps only the people who know someone.
  knowing = await ask({ match: KNOWS, show: { kind: "chart", type: "bar", x: "person.gender", y: { op: "count", variable: "known" } } });

  async function ask(spec: AskSpec) {
    return readFor(db.engine, SNB, spec);
  }
});


/** The page's selection, which the provider owns: handed out from inside it. */
function Page({ into }: { into: (selection: Selection) => void }) {
  into(useMosaic().selection);
  return null;
}

/** An element's description, as `aria-describedby` names it — what assistive technology reads after its name. */
const description = (element: Element) =>
  (element.getAttribute("aria-describedby") ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");

function page(into: (selection: Selection) => void = () => {}, crossfilter = true) {
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queries}><MosaicProvider crossfilter={crossfilter} engine={db.engine} graph={SNB}>
      <Page into={into} />
      {children}
    </MosaicProvider></QueryClientProvider>
  );
}

describe("AnswerCard", () => {
  it("Add to the dashboard hands the host its dashboards with the tile in the pattern's spec, and where it landed", async () => {
    const onAdd = vi.fn<(next: Dashboards, added: AnswerAdded) => void>();
    const saved: DashboardSpec = { filters: [{ field: "person.birthday" }], tiles: [{ id: "mine", kind: "stat", measure: { op: "count" } }] };
    const other: DashboardSpec = { filters: [], tiles: [{ id: "theirs", kind: "stat", measure: { op: "count" } }] };

    // A pattern nobody has edited: the automatic dashboard, as `Dashboard` draws it, then the tile.
    const { unmount } = render(<AnswerCard dashboards={{ byPattern: { Other: other } }} graph={SNB} onAdd={onAdd} answer={output} />, {
      wrapper: page(),
    });
    await userEvent.click(await screen.findByRole("button", { name: "Add to the dashboard" }));
    const [next, added] = onAdd.mock.calls[0]!;
    expect(added).toEqual({ pattern: PERSON, key: KEY, id: output.answer.tile.id });
    expect(next.byPattern.Other).toBe(other);
    expect(next.byPattern[KEY]!.tiles).toEqual([...autoDashboard(person.fields).tiles, output.answer.tile]);
    unmount();

    // A pattern with a spec: the tile after the reader's own.
    render(<AnswerCard dashboards={{ byPattern: { [KEY]: saved } }} graph={SNB} onAdd={onAdd} answer={output} />, { wrapper: page() });
    await userEvent.click(await screen.findByRole("button", { name: "Add to the dashboard" }));
    expect(onAdd.mock.calls[1]![0].byPattern[KEY]).toEqual({ filters: saved.filters, tiles: [saved.tiles[0], output.answer.tile] });
  });

  it("is on the dashboard while the host's spec holds the tile, after a remount, and offered again once it is removed", async () => {
    const onAdd = vi.fn();
    const holding: Dashboards = { byPattern: { [KEY]: { filters: [], tiles: [output.answer.tile] } } };
    const { rerender } = render(<AnswerCard dashboards={holding} graph={SNB} onAdd={onAdd} answer={output} />, { wrapper: page() });
    expect((await screen.findByRole("button", { name: "On the dashboard" })).hasAttribute("disabled")).toBe(true);
    rerender(<AnswerCard dashboards={{ byPattern: { [KEY]: { filters: [], tiles: [] } } }} graph={SNB} onAdd={onAdd} answer={output} />);
    expect((await screen.findByRole("button", { name: "Add to the dashboard" })).hasAttribute("disabled")).toBe(false);
  });

  it("is pending while the host's write is, never on the dashboard before it settles, and draws a rejection as a Problem", async () => {
    let settle!: { resolve: () => void; reject: (error: unknown) => void };
    const onAdd = vi.fn<(next: Dashboards) => Promise<void>>(() => new Promise<void>((resolve, reject) => (settle = { resolve, reject })));
    const empty: Dashboards = { byPattern: {} };
    const { rerender } = render(<AnswerCard dashboards={empty} graph={SNB} onAdd={onAdd} answer={output} />, { wrapper: page() });
    await userEvent.click(await screen.findByRole("button", { name: "Add to the dashboard" }));

    // The host draws what it is writing at once: the card waits for the write all the same.
    const writing = onAdd.mock.calls[0]![0];
    rerender(<AnswerCard dashboards={writing} graph={SNB} onAdd={onAdd} answer={output} />);
    const pending = screen.getByRole("button", { name: "Adding to the dashboard…" });
    expect(pending.hasAttribute("disabled")).toBe(true);
    expect(pending.getAttribute("aria-busy")).toBe("true");

    const failure = Object.assign(new Error("The dashboard could not be saved."), { code: "api/conflict" });
    await act(async () => settle.reject(failure));
    rerender(<AnswerCard dashboards={empty} graph={SNB} onAdd={onAdd} answer={output} />);
    const problem = document.querySelector("[data-slot=diagnostic]");
    expect(problem?.getAttribute("data-code")).toBe("api/conflict");
    expect(problem?.textContent).toContain("The dashboard could not be saved.");
    expect(screen.getByRole("button", { name: "Add to the dashboard" }).hasAttribute("disabled")).toBe(false);

    // Pressed again, the failure goes; confirmed, the spec the host hands back says it is there.
    await userEvent.click(screen.getByRole("button", { name: "Add to the dashboard" }));
    expect(document.querySelector("[data-slot=diagnostic]")).toBeNull();
    await act(async () => settle.resolve());
    rerender(<AnswerCard dashboards={writing} graph={SNB} onAdd={onAdd} answer={output} />);
    expect(screen.getByRole("button", { name: "On the dashboard" })).toBeTruthy();
  });

  it("follows a host that drew the tile before its write and rolled it back when the write failed", async () => {
    const refused = new Error("The dashboard could not be saved.");
    let fail!: () => void;
    // The host: optimistic, so it draws what it is writing at once, and puts back what it held when the
    // write fails — remounting the card in between, as a host that keys its panel would.
    function Host() {
      const [dashboards, setDashboards] = useState<Dashboards>({ byPattern: {} });
      const [mount, setMount] = useState(0);
      const onAdd = (next: Dashboards) => {
        const held = dashboards;
        setDashboards(next);
        setMount((n) => n + 1);
        return new Promise<void>((_, reject) => {
          fail = () => {
            setDashboards(held);
            reject(refused);
          };
        });
      };
      return <AnswerCard dashboards={dashboards} graph={SNB} key={mount} onAdd={onAdd} answer={output} />;
    }
    render(<Host />, { wrapper: page() });
    await userEvent.click(await screen.findByRole("button", { name: "Add to the dashboard" }));
    // Remounted over a document that holds the tile, the card says what the host says.
    expect(await screen.findByRole("button", { name: "On the dashboard" })).toBeTruthy();
    await act(async () => fail());
    expect((await screen.findByRole("button", { name: "Add to the dashboard" })).hasAttribute("disabled")).toBe(false);
  });

  it("filters the page to the answer as one semi-join on its first vertex, on its pattern, and takes it back", async () => {
    let crossfilter!: Selection;
    render(<AnswerCard graph={SNB} answer={output} />, { wrapper: page((s) => (crossfilter = s)) });
    const button = await screen.findByRole("button", { name: "Filter the page to these rows" });
    expect(button.getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(button);
    expect(crossfilter.clauses).toHaveLength(1);
    expect(String(crossfilter.predicate(null))).toContain(`"person" IN (SELECT "person" FROM`);
    expect(String(crossfilter.predicate(null))).toContain(`"person.gender" IN ('female')`);
    expect(crossfilter.clauses[0]!.meta).toMatchObject({ relation: { key: KEY } });
    // The same button, its name kept, pressed while the clause holds.
    expect(button.getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(button);
    // `clauses` is the value the page last delivered, and this one waits behind the answers to the first.
    await waitFor(() => expect(crossfilter.clauses.filter((c) => c.predicate != null)).toHaveLength(0));
  });

  it("names the chip after what it filters, as the filter bar reads each clause", async () => {
    let crossfilter!: Selection;
    const { unmount } = render(<AnswerCard graph={SNB} answer={output} />, { wrapper: page((s) => (crossfilter = s)) });
    await userEvent.click(await screen.findByRole("button", { name: "Filter the page to these rows" }));
    expect(clauseLabel(crossfilter.clauses[0]!)).toBe("Ask: person.gender female");
    unmount();

    let ranked!: Selection;
    render(<AnswerCard graph={SNB} answer={first} />, { wrapper: page((s) => (ranked = s)) });
    await userEvent.click(await screen.findByRole("button", { name: "Filter the page to these rows" }));
    expect(clauseLabel(ranked.clauses[0]!)).toBe(`Ask: person.gender ${String(first.rows![0]!["person.gender"])}`);
  });

  it("offers no filter on a page where nothing follows one, and its chart no pick or hint on any page", async () => {
    const dashboards: Dashboards = { byPattern: {} };
    render(<AnswerCard dashboards={dashboards} graph={SNB} onAdd={vi.fn()} answer={first} />, { wrapper: page(undefined, false) });
    await screen.findByRole("button", { name: "Add to the dashboard" });
    expect(screen.queryByRole("button", { name: "Filter the page to these rows" })).toBeNull();
    const said = await waitFor(() => document.querySelector("[data-slot=card-description]")!.textContent!);
    expect(said).toMatch(/values$/);
    cleanup();
    render(<AnswerCard graph={SNB} answer={first} />, { wrapper: page() });
    await screen.findByRole("button", { name: "Filter the page to these rows" });
    // A pick on a chart nothing else reads would narrow only itself: the card is read as it was.
    await waitFor(() => expect(document.querySelector("[data-slot=card-description]")!.textContent).toMatch(/values$/));
  });

  it("stays as it was read when the page's filter changes afterwards, and a card drawn after reads under it", async () => {
    let crossfilter!: Selection;
    render(<AnswerCard graph={SNB} answer={output} />, { wrapper: page((s) => (crossfilter = s)) });
    await waitFor(() => expect(document.querySelector("[data-slot=stat-value]")?.textContent).toBe("5"));
    const males = onRelation(clausePoints(["person.gender"], [["male"]], { source: {} }), relationOver(SNB, PERSON));
    await act(async () => crossfilter.update(males));
    await new Promise((settle) => setTimeout(settle, 100));
    expect(document.querySelector("[data-slot=stat-value]")?.textContent).toBe("5");
    cleanup();

    render(<AnswerCard graph={SNB} answer={output} />, { wrapper: page((s) => (crossfilter = s)) });
    await waitFor(() => expect(document.querySelector("[data-slot=stat-value]")?.textContent).toBe("5"));
    cleanup();
    let later!: Selection;
    const { rerender } = render(<span />, { wrapper: page((s) => (later = s)) });
    await act(async () => later.update(males));
    rerender(<AnswerCard graph={SNB} answer={output} />);
    await waitFor(() => expect(document.querySelector("[data-slot=stat-value]")?.textContent).toBe("0"));
  });

  it("draws no tile when no row answers: an empty frame reads as a result", async () => {
    render(<AnswerCard graph={SNB} answer={{ ...everyone, rows: [], under: ["gender other"] }} />, { wrapper: page() });
    await waitFor(() => expect(document.querySelector("[data-slot=answer-card-filter]")).not.toBeNull());
    expect(document.querySelector("[data-slot=chart-card]")).toBeNull();
  });

  it("is disabled, and says why, when its clause would keep everything in view", async () => {
    render(<AnswerCard graph={SNB} answer={everyone} />, { wrapper: page() });
    const idle = await screen.findByRole("button", { name: "Filter the page to these rows" });
    expect(idle.hasAttribute("disabled")).toBe(true);
    expect(description(idle)).toBe("This answer keeps everything in view");
  });

  it("filters when the bars are ranked down to some categories, or cross an edge", async () => {
    for (const kept of [first, knowing]) {
      const { unmount } = render(<AnswerCard graph={SNB} answer={kept} />, { wrapper: page() });
      const button = await screen.findByRole("button", { name: "Filter the page to these rows" });
      expect(button.hasAttribute("disabled")).toBe(false);
      expect(description(button)).toBe("");
      unmount();
    }
  });

  it("draws its verbs in the tile's header, beside its title", async () => {
    const dashboards: Dashboards = { byPattern: {} };
    const { unmount } = render(<AnswerCard dashboards={dashboards} graph={SNB} onAdd={vi.fn()} answer={everyone} />, { wrapper: page() });
    for (const name of ["Filter the page to these rows", "Add to the dashboard"]) {
      expect((await screen.findByRole("button", { name })).closest("[data-slot=card-header]")).not.toBeNull();
    }
    unmount();
    render(<AnswerCard dashboards={dashboards} graph={SNB} onAdd={vi.fn()} answer={output} />, { wrapper: page() });
    const add = await screen.findByRole("button", { name: "Add to the dashboard" });
    expect(add.closest("[data-slot=stat-root]")).not.toBeNull();
  });

  it("opens the tile on the dashboard once it is there, when the host says how", async () => {
    const onOpen = vi.fn<(added: AnswerAdded) => void>();
    const holding: Dashboards = { byPattern: { [KEY]: { filters: [], tiles: [output.answer.tile] } } };
    render(<AnswerCard dashboards={holding} graph={SNB} onAdd={vi.fn()} onOpen={onOpen} answer={output} />, { wrapper: page() });
    await userEvent.click(await screen.findByRole("button", { name: "Open on the dashboard" }));
    expect(onOpen).toHaveBeenCalledWith({ pattern: PERSON, key: KEY, id: output.answer.tile.id });
    expect(screen.queryByRole("button", { name: "On the dashboard" })).toBeNull();
  });

  it("draws an answered tile at once, never busy: its fields are the graph's, and nothing is read for them", () => {
    queries.clear();
    render(<AnswerCard graph={SNB} answer={output} />, { wrapper: page() });
    expect(document.querySelector("[data-slot=answer-card-pending]")).toBeNull();
    expect(document.querySelector("[data-slot=answer-card]")!.hasAttribute("aria-busy")).toBe(false);
  });

  it("is not busy over a kept answer it cannot draw", () => {
    render(<AnswerCard graph={SNB} answer={{ ...output, answer: { ...output.answer, pattern: [{ as: "movie", type: "Movie" }] } }} />, {
      wrapper: page(),
    });
    expect(document.querySelector("[data-slot=answer-card]")?.hasAttribute("aria-busy")).toBe(false);
  });

  it("is busy until read, over a skeleton the chart's height, and not once stopped", () => {
    const asked = { answer: output.answer };
    const { rerender } = render(<AnswerCard answer={asked} graph={SNB} />, { wrapper: page() });
    expect(document.querySelector("[data-slot=answer-card]")?.getAttribute("aria-busy")).toBe("true");
    expect(document.querySelector("[data-slot=answer-card-pending]")?.className).toContain("h-[220px]");
    rerender(<AnswerCard answer={asked} graph={SNB} stopped />);
    expect(document.querySelector("[data-slot=answer-card]")?.hasAttribute("aria-busy")).toBe(false);
    expect(document.querySelector("[data-slot=answer-card-pending]")).toBeNull();
  });

  it("draws a kept answer whose pattern the graph no longer has as a Problem", () => {
    render(<AnswerCard graph={SNB} answer={{ ...output, answer: { ...output.answer, pattern: [{ as: "movie", type: "Movie" }] } }} />, {
      wrapper: page(),
    });
    expect(document.querySelector("[data-slot=diagnostic]")?.textContent).toContain("Movie");
  });

  it("says which of the page's clauses the answer was read under, and which its relation could not answer", async () => {
    const kept = { ...output, under: ["gender female"], unanswered: [{ clause: "City.name Madrid", missing: ["City.name"] }] };
    render(<AnswerCard graph={SNB} answer={kept} />, { wrapper: page() });
    // The page here holds none of them, so the count keeps every person.
    await waitFor(() =>
      expect(document.querySelector("[data-slot=answer-card-filter]")?.textContent).toBe(
        "Read from 12 of 12 persons, filtered by gender female when asked. Keeps none of this relation's rows, which lack the fields they filter: City.name Madrid (City.name).",
      ),
    );
  });

  it("says how many of the pattern's first vertices the page's filter kept, of all of them, as it was read", async () => {
    let crossfilter!: Selection;
    const { rerender } = render(<span />, { wrapper: page((s) => (crossfilter = s)) });
    const males = onRelation(clausePoints(["person.gender"], [["male"]], { source: {} }), relationOver(SNB, PERSON));
    await act(async () => crossfilter.update(males));
    // Across an edge the first vertex repeats, and is counted once, of the 11 people the pattern holds.
    const read = { ...knowing, under: [clauseLabel(males)] };
    rerender(<AnswerCard graph={SNB} answer={read} />);
    await waitFor(() => expect(document.querySelector("[data-slot=answer-card-filter]")?.textContent).toMatch(/^Read from 7 of 11 persons, filtered by .* when asked\.$/));
    const said = document.querySelector("[data-slot=answer-card-filter]")!.textContent!;
    await act(async () => crossfilter.update(onRelation(clausePoints(["person.gender"], null, { source: males.source }), relationOver(SNB, PERSON))));
    await new Promise((settle) => setTimeout(settle, 100));
    expect(document.querySelector("[data-slot=answer-card-filter]")!.textContent).toBe(said);
  });

  it("keeps each answer's filter when the page's changes between questions, and a question after it is cleared reads everything", async () => {
    let crossfilter!: Selection;
    const people = relationOver(SNB, PERSON);
    const gender = (value: string | null, source: object) => onRelation(clausePoints(["person.gender"], value === null ? null : [[value]], { source }), people);
    const source = {};
    const cards = (answers: AnswerOutput[]) => (
      <>
        {answers.map((answer, i) => (
          <div data-testid={`card-${i}`} key={i}>
            <AnswerCard graph={SNB} answer={answer} />
          </div>
        ))}
      </>
    );
    const said = (i: number) => screen.getByTestId(`card-${i}`).querySelector("[data-slot=answer-card-filter]")?.textContent;
    const { rerender } = render(<span />, { wrapper: page((s) => (crossfilter = s)) });
    // Asked under one lasso…
    const males = gender("male", source);
    await act(async () => crossfilter.update(males));
    const first = { ...knowing, under: [clauseLabel(males)] };
    rerender(cards([first]));
    await waitFor(() => expect(said(0)).toBe(`Read from 7 of 11 persons, filtered by ${clauseLabel(males)} when asked.`));
    // …changed, and asked again: the first answer keeps its own, the second reads the new one.
    const females = gender("female", source);
    await act(async () => crossfilter.update(females));
    const second = { ...knowing, under: [clauseLabel(females)] };
    rerender(cards([first, second]));
    await waitFor(() => expect(said(1)).toBe(`Read from 4 of 11 persons, filtered by ${clauseLabel(females)} when asked.`));
    expect(said(0)).toBe(`Read from 7 of 11 persons, filtered by ${clauseLabel(males)} when asked.`);
    // …cleared, and asked again: both keep theirs, and the third says it had none.
    await act(async () => crossfilter.update(gender(null, source)));
    rerender(cards([first, second, { ...knowing, under: [] }]));
    await waitFor(() => expect(said(2)).toBe("Read with no filter when asked."));
    expect(said(0)).toBe(`Read from 7 of 11 persons, filtered by ${clauseLabel(males)} when asked.`);
    expect(said(1)).toBe(`Read from 4 of 11 persons, filtered by ${clauseLabel(females)} when asked.`);
  });

  it("says it was read over everything when the page had no filter", async () => {
    render(<AnswerCard graph={SNB} answer={output} />, { wrapper: page() });
    await waitFor(() => expect(document.querySelector("[data-slot=stat-value]")).not.toBeNull());
    expect(document.querySelector("[data-slot=answer-card-filter]")!.textContent).toBe("Read with no filter when asked.");
  });

  it("draws the figure the answer is, read under its conditions", async () => {
    render(<AnswerCard graph={SNB} answer={output} />, { wrapper: page() });
    await waitFor(() => expect(document.querySelector("[data-slot=stat-value]")?.textContent).toBe("5"));
  });
});
