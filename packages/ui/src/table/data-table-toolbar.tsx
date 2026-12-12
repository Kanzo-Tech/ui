"use client";

import { ark } from "@ark-ui/react/factory";
import type { Column } from "@tanstack/react-table";
import { SearchIcon, Settings2Icon } from "lucide-react";
import type React from "react";
import { cn } from "../lib/cn.js";
import { Button } from "../simples/button.js";
import { FacetFilter, type FacetFilterItem } from "../simples/facet-filter.js";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../simples/input-group.js";
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuGroup,
  MenuTrigger,
} from "../simples/menu.js";
import { useDataTableContext } from "./data-table-root.js";

export const DataTableToolbar = (props: React.ComponentProps<typeof ark.div>) => {
  const { className, slot, ...rest } = props;

  return (
    <ark.div
      className={cn("flex items-center gap-2", className)}
      {...rest}
      data-slot={slot ?? "data-table-toolbar"}
    />
  );
};

export interface DataTableSearchProps
  extends Omit<React.ComponentProps<typeof InputGroupInput>, "onChange" | "value"> {
  /** Column id to filter on. Omit to drive the table's global filter instead. */
  column?: string;
}

/** `className` sizes the input group (the visible box); everything else lands on the input. */
export const DataTableSearch = (props: DataTableSearchProps) => {
  const { column, className, placeholder = "Search…", ...rest } = props;
  const table = useDataTableContext();
  const target = column ? table.getColumn(column) : undefined;

  const value = column
    ? ((target?.getFilterValue() as string | undefined) ?? "")
    : ((table.getState().globalFilter as string | undefined) ?? "");

  return (
    <InputGroup className={cn("h-8 max-w-xs", className)} slot="data-table-search">
      <InputGroupAddon>
        <SearchIcon />
      </InputGroupAddon>
      <InputGroupInput
        onChange={(event) => {
          const next = event.target.value;
          if (column) target?.setFilterValue(next);
          else table.setGlobalFilter(next);
        }}
        placeholder={placeholder}
        value={value}
        {...rest}
      />
    </InputGroup>
  );
};

export interface DataTableFacetFilterProps
  extends Omit<React.ComponentProps<typeof Button>, "children"> {
  /** Column id. Its `filterFn` must be `facetFilterFn`. */
  column: string;
  /** Trigger label. Defaults to the column id. */
  label?: React.ReactNode;
  /**
   * The values on offer, as `FacetFilter` takes them. Defaults to every faceted value of the column;
   * an item without a `count` is given the column's. Ordering is not yours either way —
   * `FacetFilter` draws the rows by label.
   */
  items?: readonly FacetFilterItem[];
  /**
   * Draw a filter field above the values. Honest here: TanStack facets the rows the table already
   * holds, so the field searches every value the column has, not a fetched page of them.
   *
   * @default false
   */
  searchable?: boolean;
}

/** A `FacetFilter` over one column's faceted values: TanStack on one side, the listbox on the other. */
export const DataTableFacetFilter = (props: DataTableFacetFilterProps) => {
  const { column, label, items: given, searchable, slot, ...rest } = props;
  const table = useDataTableContext();
  const target = table.getColumn(column);

  // Facet keys are raw cell values; the filter carries strings, so both sides get stringified.
  const counts = new Map<string, number>();
  for (const [value, count] of target?.getFacetedUniqueValues() ?? []) {
    counts.set(String(value), count);
  }

  const offered: readonly FacetFilterItem[] = given ?? [...counts.keys()].map((value) => ({ value }));
  const items: FacetFilterItem[] = offered.map((item) => ({
    ...item,
    count: item.count ?? counts.get(item.value),
  }));

  return (
    <FacetFilter
      {...rest}
      slot={slot ?? "data-table-facet-filter"}
      items={items}
      label={label ?? column}
      onValueChange={(next) => target?.setFilterValue(next.length ? next : undefined)}
      searchable={searchable}
      value={(target?.getFilterValue() as string[] | undefined) ?? []}
    />
  );
};

export interface DataTableViewOptionsTranslations {
  /** The trigger's text. */
  label: string;
  /** The menu's group heading. */
  heading: string;
}

const ENGLISH: DataTableViewOptionsTranslations = { label: "View", heading: "Toggle columns" };

export interface DataTableViewOptionsProps
  extends Omit<React.ComponentProps<typeof Button>, "children"> {
  translations?: Partial<DataTableViewOptionsTranslations>;
}

// `meta.label` first, because a column with a `sortableHeader` has a component for a `header` and
// would otherwise be listed by its raw id — exactly the column someone wants to hide.
const columnLabel = (column: Column<unknown, unknown>) =>
  column.columnDef.meta?.label ??
  (typeof column.columnDef.header === "string" ? column.columnDef.header : column.id);

export const DataTableViewOptions = (props: DataTableViewOptionsProps) => {
  const { translations, slot, ...rest } = props;
  const t = { ...ENGLISH, ...translations };
  const table = useDataTableContext();
  const columns = table.getAllLeafColumns().filter((column) => column.getCanHide());

  return (
    <Menu>
      <MenuTrigger asChild>
        <Button size="sm" variant="outline" {...rest} slot={slot ?? "data-table-view-options"}>
          <Settings2Icon />
          {t.label}
        </Button>
      </MenuTrigger>

      <MenuContent>
        <MenuGroup heading={t.heading}>
          {columns.map((column) => (
            <MenuCheckboxItem
              checked={column.getIsVisible()}
              closeOnSelect={false}
              key={column.id}
              onCheckedChange={(checked) => column.toggleVisibility(checked)}
              value={column.id}
            >
              {columnLabel(column)}
            </MenuCheckboxItem>
          ))}
        </MenuGroup>
      </MenuContent>
    </Menu>
  );
};
