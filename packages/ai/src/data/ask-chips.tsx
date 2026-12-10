"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronDownIcon } from "lucide-react";
import * as React from "react";
import { Button, cn, Menu, MenuContent, MenuItem, MenuTrigger } from "@kanzo-tech/ui";
import { askAlternatives, askValues, type AskInput, type AskSpec } from "./ask.js";
import { keyOf } from "./read.js";

export interface AskChipsProps {
  /** The spec the answer was read from — an `answer` part's `output.spec`. */
  spec: AskSpec;
  /** What Ask was asked over: the graph, and the page's chips' types. */
  over: Pick<AskInput, "graph" | "engine" | "under">;
  /** The spec with one chip changed. A chat asks it as it is: `chat.sendMessage(askEdit(spec))`. */
  onChange: (spec: AskSpec) => void;
  className?: string;
}

/**
 * **What an answer was read as, each part of it editable** — what is counted, what a chart is by,
 * each condition. A chip opens the values it can hold instead, computed from the data and checked by
 * Ask's own oracles before they are offered, so taking one re-reads the answer with no model and no
 * question in between. A condition's values are asked of the graph (`askValues`), as a query on the
 * host's client; until they land, its chip offers *any* alone. A chip with nothing else to hold is
 * drawn, disabled: it still says what the answer read.
 */
export function AskChips(props: AskChipsProps) {
  const { spec, over, onChange, className } = props;
  const values = useQuery({
    queryKey: ["@kanzo-tech/ai", "values", keyOf(over.graph), spec.match, (spec.where ?? []).map((c) => c.field)],
    queryFn: ({ signal }) => askValues(spec, over, signal),
    retry: false,
    staleTime: Infinity,
  }).data;
  const chips = React.useMemo(() => askAlternatives(spec, { ...over, question: "" }, values), [spec, over, values]);
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)} data-slot="ask-chips">
      {chips.map((chip) => (
        <Menu key={chip.slot} onSelect={({ value }) => onChange(chip.options[Number(value)]!.spec)}>
          <MenuTrigger asChild>
            <Button
              aria-label={`${chip.label}: ${chip.value}`}
              disabled={chip.options.length === 0}
              size="sm"
              variant="outline"
            >
              <span className="text-muted-foreground">{chip.label}</span>
              {chip.value}
              <ChevronDownIcon />
            </Button>
          </MenuTrigger>
          <MenuContent>
            {chip.options.map((option, n) => (
              <MenuItem key={option.label} value={String(n)}>
                {option.label}
              </MenuItem>
            ))}
          </MenuContent>
        </Menu>
      ))}
    </div>
  );
}
