"use client";

import { clauseInterval, clauseMatch, column as columnOf, eq, isNotNull, literal, not, sql, type ClauseSource, type ExprNode, type MosaicClient, type SelectionClause } from "@kanzo-tech/mosaic";
import { ChevronDownIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, Input, Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger, Switch } from "@kanzo-tech/ui";
import type { FieldStat } from "./field-stats.js";

/** What a search asks of its column: text contains, and the comparisons a number takes. */
export type SearchOp = "contains" | "eq" | "neq" | "gt" | "lt" | "between" | "empty";

/** One condition on one column of a table, as typed: what `TableSearch` edits and `searchPredicate` reads. */
export interface TableSearchValue {
  column: string;
  op: SearchOp;
  value: string;
  /** The upper end of `between`. */
  to: string;
}

const TEXT_OPS: readonly SearchOp[] = ["contains"];
const NUMBER_OPS: readonly SearchOp[] = ["eq", "neq", "gt", "lt", "between", "empty"];
const OP_WORDS: Record<SearchOp, string> = {
  contains: "contains",
  eq: "is",
  neq: "is not",
  gt: "is more than",
  lt: "is less than",
  between: "is between",
  empty: "is empty",
};

/** How long typing pauses before the table asks again. */
const PAUSE_MS = 300;

/** The columns a search reads: text, URIs among it, and numbers. A time is filtered by the bar's range. */
export function searchable(fields: readonly FieldStat[], columns: readonly string[]): FieldStat[] {
  return columns.flatMap((name) => {
    const field = fields.find((f) => f.name === name);
    return field && field.kind !== "temporal" ? [field] : [];
  });
}

/** A number as typed, a decimal comma read as a point; `undefined` for nothing, or for what is not one. */
function numberOf(text: string): number | undefined {
  const trimmed = text.trim().replace(",", ".");
  if (trimmed === "") return undefined;
  const number = Number(trimmed);
  return Number.isFinite(number) ? number : undefined;
}

/**
 * The search as a `WHERE` condition, built from nodes so what is typed is always a literal; `null`
 * while it asks for nothing yet. Text is matched as the dashboard's own "contains" is.
 */
export function searchPredicate(search: TableSearchValue | null): ExprNode | null {
  if (search === null) return null;
  const { column, op } = search;
  if (op === "empty") return not(isNotNull(column));
  if (op === "contains") {
    const text = search.value.trim();
    return text === "" ? null : (clauseMatch(column, text, { source: {}, method: "contains" }).predicate as ExprNode);
  }
  const from = numberOf(search.value);
  if (from === undefined) return null;
  if (op === "eq") return eq(column, literal(from));
  if (op === "neq") return not(eq(column, literal(from)));
  if (op === "gt") return sql`${columnOf(column)} > ${literal(from)}`;
  if (op === "lt") return sql`${columnOf(column)} < ${literal(from)}`;
  const to = numberOf(search.to);
  if (to === undefined) return null;
  return clauseInterval(column, [Math.min(from, to), Math.max(from, to)], { source: {} }).predicate as ExprNode;
}

/** How a chip reads the search after its column: `contains curie`, `> 1900`, `1900 – 2000`, `is empty`. */
export function searchWords(search: TableSearchValue): string {
  const from = search.value.trim();
  const to = search.to.trim();
  if (search.op === "contains") return `contains ${from}`;
  if (search.op === "eq") return `= ${from}`;
  if (search.op === "neq") return `≠ ${from}`;
  if (search.op === "gt") return `> ${from}`;
  if (search.op === "lt") return `< ${from}`;
  if (search.op === "between") {
    const [lo, hi] = [numberOf(from) ?? 0, numberOf(to) ?? 0].sort((a, b) => a - b);
    return `${lo} – ${hi}`;
  }
  return "is empty";
}

/**
 * The search as a clause of the page's selection, for when the reader lets it filter the whole
 * dashboard: its own predicate, the column as its field, and its words as its value, so the bar's
 * chip reads `name contains curie` or `year > 1900` — words `clauseLabel` could not find in a
 * predicate it did not build. `null` while the search asks for nothing.
 */
export function searchClause(search: TableSearchValue | null, options: { source: ClauseSource; clients?: Set<MosaicClient> }): SelectionClause | null {
  const predicate = searchPredicate(search);
  if (search === null || predicate === null) return null;
  return {
    meta: { type: "match" } as SelectionClause["meta"],
    source: options.source,
    clients: options.clients,
    fields: [columnOf(search.column)],
    value: searchWords(search),
    predicate,
  };
}

const firstOp = (field: FieldStat | undefined): SearchOp => (field?.kind === "numeric" ? "eq" : "contains");

/**
 * A search over one column of a table, above it: the column, then the condition, then what to look
 * for. It tells its owner once typing pauses, with `null` while it asks for nothing; the owner says
 * how many rows `matching` of its `total`.
 */
export function TableSearch({
  fields,
  onChange,
  matching,
  total,
  spread,
  onSpreadChange,
}: {
  fields: readonly FieldStat[];
  onChange: (search: TableSearchValue | null) => void;
  matching: number | undefined;
  total: number | undefined;
  /** Whether the search filters the whole dashboard too, not this table alone. */
  spread: boolean;
  /** Draws the switch for `spread`; without it the search is the table's alone and there is no switch. */
  onSpreadChange?: (spread: boolean) => void;
}) {
  const [draft, setDraft] = useState<TableSearchValue>(() => ({ column: fields[0]?.name ?? "", op: firstOp(fields[0]), value: "", to: "" }));
  const field = fields.find((f) => f.name === draft.column);
  const asking = searchPredicate(draft) !== null;

  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  });
  useEffect(() => {
    const timer = setTimeout(() => latest.current(searchPredicate(draft) === null ? null : draft), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [draft]);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Menu>
        <MenuTrigger asChild>
          <Button aria-label="Column to search" className="max-w-48 gap-1" size="sm" variant="outline">
            <span className="truncate">{draft.column}</span>
            <ChevronDownIcon className="size-3.5 text-muted-foreground" />
          </Button>
        </MenuTrigger>
        <MenuContent>
          <MenuRadioGroup
            onValueChange={({ value }) => {
              const next = fields.find((f) => f.name === value);
              setDraft({ column: value, op: firstOp(next), value: "", to: "" });
            }}
            value={draft.column}
          >
            {fields.map((f) => (
              <MenuRadioItem key={f.name} value={f.name}>
                {f.name}
                <span className="ms-2 text-muted-foreground text-xs">{f.kind === "numeric" ? "number" : "text"}</span>
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuContent>
      </Menu>
      <Menu>
        <MenuTrigger asChild>
          <Button aria-label="Condition" className="gap-1" size="sm" variant="ghost">
            {OP_WORDS[draft.op]}
            <ChevronDownIcon className="size-3.5 text-muted-foreground" />
          </Button>
        </MenuTrigger>
        <MenuContent>
          <MenuRadioGroup onValueChange={({ value }) => setDraft({ ...draft, op: value as SearchOp })} value={draft.op}>
            {(field?.kind === "numeric" ? NUMBER_OPS : TEXT_OPS).map((op) => (
              <MenuRadioItem key={op} value={op}>
                {OP_WORDS[op]}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuContent>
      </Menu>
      {draft.op === "empty" ? null : (
        <Input
          aria-label={`Search ${draft.column}`}
          className="w-40"
          inputMode={field?.kind === "numeric" ? "decimal" : undefined}
          onChange={(event) => setDraft({ ...draft, value: event.target.value })}
          placeholder={field?.kind === "numeric" ? "Number" : "Search…"}
          size="sm"
          value={draft.value}
        />
      )}
      {draft.op === "between" ? (
        <>
          <span className="text-muted-foreground text-sm">and</span>
          <Input
            aria-label={`Search ${draft.column} up to`}
            className="w-28"
            inputMode="decimal"
            onChange={(event) => setDraft({ ...draft, to: event.target.value })}
            placeholder="Number"
            size="sm"
            value={draft.to}
          />
        </>
      ) : null}
      {asking ? (
        <>
          <Button
            aria-label="Clear the search"
            className="text-muted-foreground hover:text-foreground"
            onClick={() => setDraft({ ...draft, op: firstOp(field), value: "", to: "" })}
            size="icon-sm"
            variant="ghost"
          >
            <XIcon />
          </Button>
          {matching !== undefined && total !== undefined ? (
            <span className="text-muted-foreground text-xs tabular-nums">{`${matching.toLocaleString()} of ${total.toLocaleString()} match`}</span>
          ) : null}
        </>
      ) : null}
      {/* `relative` holds the switch's visually hidden input: absolute, it is otherwise placed against the
        page, below a dashboard that scrolls in its own box, and gives the page a scrollbar of its own. */}
      {onSpreadChange ? (
        <Switch checked={spread} className="relative ms-auto text-sm" onCheckedChange={({ checked }) => onSpreadChange(checked)}>
          Filter the whole dashboard
        </Switch>
      ) : null}
    </div>
  );
}
