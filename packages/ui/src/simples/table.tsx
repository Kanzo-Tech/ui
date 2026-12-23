import { ark } from "@ark-ui/react/factory";
import type React from "react";
import { cn } from "../lib/cn";
import { ScrollArea } from "./scroll-area";

interface TableProps extends React.ComponentProps<typeof ark.table> {
  /**
   * Whether the table rows are hoverable.
   *
   * @default true
   */
  isHoverable?: boolean;
  /**
   * The variant of the table.
   *
   * @default "plain"
   */
  variant?: "plain" | "striped";
  /**
   * Pin the header row while the rows scroll under it.
   *
   * This has to change the wrapper, not just the cells: `position: sticky` resolves against the
   * nearest scroll container, and the wrapper's `overflow-auto` is one — so a sticky `th` pins to
   * a box exactly as tall as its own content, which never moves. WHICH scroll container it should
   * pin to is what `maxHeight` decides, and the two answers behave differently enough to choose
   * between deliberately.
   *
   * The pinned cells need to be opaque or the rows read through them; `bg-background` assumes the
   * table sits on the page surface, so on a `Card` pass `className="bg-card"` to `TableHead`.
   *
   * @default false
   */
  stickyHeader?: boolean;
  /**
   * Give the table its own scroll region, and pin the header to that.
   *
   * With it, the wrapper stays a scroll container and simply gains a height: the header pins to
   * the table's own scrollport and a table wider than its box still scrolls sideways. Without it,
   * `stickyHeader` stands the wrapper's overflow down so the header pins to whatever encloses the
   * table — a `ShellMain`, a dialog body, the page — which reads better, one scrollbar instead of
   * two, but gives up that sideways scroll: CSS cannot keep one axis scrollable while the other
   * stays sticky. Set it whenever the columns may not fit, which on a narrow viewport is most
   * tables.
   */
  maxHeight?: string | number;
}

export const Table = (props: TableProps) => {
  const {
    variant = "plain",
    isHoverable = true,
    stickyHeader = false,
    maxHeight,
    className,
    slot,
    ...rest
  } = props;

  /** Only a header pinned to the ENCLOSING region needs the wrapper to stop scrolling. */
  const regionScrolled = stickyHeader && maxHeight === undefined;

  const table = (
    <ark.table
      className={cn(
        "group/table",
        "w-full",
        "caption-bottom",
        "text-foreground text-sm",
        "data-[sticky-header=true]:[&_thead_th]:sticky",
        "data-[sticky-header=true]:[&_thead_th]:top-0",
        "data-[sticky-header=true]:[&_thead_th]:z-10",
        "data-[sticky-header=true]:[&_thead_th]:bg-background",
        // The header row's line is the row's border, and a collapsed border stays where the row
        // was: once the rows scroll under the pinned header it has no line beneath it. The cell
        // draws its own instead, an inset line on its bottom edge that travels with it.
        "data-[sticky-header=true]:[&_thead_th]:shadow-[inset_0_-1px_0_var(--border)]",
        // `top: 0` pins to the scrollport's CONTENT edge, so a scroll region with padding leaves
        // a band above the header where the rows scroll past in plain sight. The header cannot
        // know that padding, so it covers it: an opaque strip standing on the cell's top edge,
        // clipped by the bordered box and therefore invisible at rest, since the header is the
        // first thing that box contains.
        "data-[sticky-header=true]:[&_thead_th]:before:absolute",
        "data-[sticky-header=true]:[&_thead_th]:before:inset-x-0",
        "data-[sticky-header=true]:[&_thead_th]:before:bottom-full",
        "data-[sticky-header=true]:[&_thead_th]:before:h-24",
        "data-[sticky-header=true]:[&_thead_th]:before:bg-background",
        className
      )}
      data-hoverable={isHoverable}
      data-sticky-header={stickyHeader}
      data-variant={variant}
      {...rest}
      data-slot={slot ?? "table"}
    />
  );

  if (regionScrolled) {
    return (
      <div className="relative w-full overflow-visible" data-slot="table-wrapper">
        {table}
      </div>
    );
  }

  return (
    <div
      className="relative flex w-full flex-col"
      data-slot="table-wrapper"
      style={maxHeight === undefined ? undefined : { maxHeight }}
    >
      <ScrollArea
        className={cn(
          // A table wider than its box says so: its sideways bar is drawn for as long as the
          // columns do not fit (ScrollArea hides it when they do). A system that overlays its
          // scrollbars, as macOS does, shows nothing at rest, and a reader with a wheel and no
          // trackpad had no sign that columns ran past the edge: reported on keasy's Graphs and
          // Connections lists, 2026-12-23. Only the sideways bar; the rows already say there is
          // more below. What would reverse it: a table that is meant to be read only in part.
          "[&>[data-slot=scroll-area-scrollbar][data-orientation=horizontal]]:opacity-100",
          // A bar is drawn over the area's edge, and over a table it covered what it scrolls: the
          // last row in view under the sideways bar, the last column's text under the upright one
          // (keasy's Query, 2026-12-23). So the area keeps a strip for each bar while it is drawn,
          // the bar's width and its margin (`ScrollAreaScrollbar`'s `w-1.5 m-1`), and the rows end
          // where the strip begins. The upright bar's strip only while the table is also too wide:
          // over a table that fits, the bar lies on the last cell's own padding, and a strip there
          // made a table that fitted by those few pixels scroll sideways by them (keasy's
          // Connections, 4 px). What would reverse it: scrollbars that sit beside the content.
          "data-overflow-x:pb-3.5 data-overflow-x:data-overflow-y:pe-3.5",
        )}
      >
        {table}
      </ScrollArea>
    </div>
  );
};

export const TableHeader = (props: React.ComponentProps<typeof ark.thead>) => {
  const { className, slot, ...rest } = props;

  return (
    <ark.thead
      className={cn("[&_tr]:border-b", className)}
      {...rest}
      data-slot={slot ?? "table-header"}
    />
  );
};

export interface TableBodyProps
  extends React.ComponentProps<typeof ark.tbody> {}

export const TableBody = (props: TableBodyProps) => {
  const { className, slot, ...rest } = props;

  return (
    <ark.tbody
      className={cn("[&_tr:last-child]:border-0", className)}
      {...rest}
      data-slot={slot ?? "table-body"}
    />
  );
};

export const TableFooter = (props: React.ComponentProps<typeof ark.tfoot>) => {
  const { className, slot, ...rest } = props;

  return (
    <ark.tfoot
      className={cn(
        "border-t",
        "bg-muted/48",
        "font-medium",
        "last:[&>tr]:border-b-0",
        className
      )}
      {...rest}
      data-slot={slot ?? "table-footer"}
    />
  );
};

export const TableRow = (props: React.ComponentProps<typeof ark.tr>) => {
  const { className, slot, ...rest } = props;

  return (
    <ark.tr
      className={cn(
        "border-b",
        // Three levels, and they had to move together. The hover was a 48% `bg-muted`, which measures
        // ΔE 1.50 over a light page, 1.20 over a striped row and 1.40 over a dark card — under the
        // ramp's own ΔE-2 hover bar, i.e. a hover that is not one. Raising it collided with
        // `data-[state=selected]:bg-muted`, which is a *solid* and so cannot be trusted either: a
        // table inside a popover measures ΔE 0.00 in dark, because `--muted` and `--popover` are
        // the same step there. So rest stays the backdrop, hover takes step 4 and selected step 5,
        // both as washes because a table does not know what it was dropped onto: hover measures
        // ΔE 4.82–5.11 (light) and 7.51–7.73 (dark) from rest, striped or not, and selected clears
        // hover by 3.95–4.27 and 4.15–4.65.
        "data-[state=selected]:bg-foreground/17",
        // A row just added (`DataTableContent`'s `isRowFresh`): a brand wash, so it reads as "new"
        // and not as selected, that fades over a second when the host takes the mark off. It is
        // painted on the cells, not the row: a fade on the row's own background would slow the
        // hover above to a second on every table.
        "[&>td]:transition-colors [&>td]:duration-1000 data-fresh:[&>td]:bg-primary/15",
        "group-data-[variant=striped]/table:even:bg-muted/30",
        "group-data-[hoverable=true]/table:[&:has(td):hover]:bg-foreground/14",
        className
      )}
      {...rest}
      data-slot={slot ?? "table-row"}
    />
  );
};

export const TableHead = (props: React.ComponentProps<typeof ark.th>) => {
  const { className, slot, ...rest } = props;

  return (
    <ark.th
      className={cn(
        "h-10 px-2",
        "text-left align-middle",
        "font-medium text-muted-foreground",
        "rtl:text-right",
        "has-[[role=checkbox]]:ps-2 has-[[role=checkbox]]:pe-0",
        className
      )}
      {...rest}
      data-slot={slot ?? "table-head"}
    />
  );
};

export const TableCell = (props: React.ComponentProps<typeof ark.td>) => {
  const { className, slot, ...rest } = props;

  return (
    <ark.td
      className={cn(
        "whitespace-nowrap p-2 align-middle",
        "has-[[role=checkbox]]:ps-2 has-[[role=checkbox]]:pe-0",
        className
      )}
      {...rest}
      data-slot={slot ?? "table-cell"}
    />
  );
};

export const TableCaption = (
  props: React.ComponentProps<typeof ark.caption>
) => {
  const { className, slot, ...rest } = props;

  return (
    <ark.caption
      className={cn("mt-4", "text-muted-foreground text-sm", className)}
      {...rest}
      data-slot={slot ?? "table-caption"}
    />
  );
};
