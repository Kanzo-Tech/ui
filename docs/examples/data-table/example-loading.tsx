"use client";

import {
  type ColumnDef,
  DataTableContent,
  DataTableRoot,
  useDataTable,
} from "@kanzo-tech/ui/table";
import type { Quest } from "@/example/quests";

const columns: ColumnDef<Quest, unknown>[] = [
  { accessorKey: "title", header: "Contract" },
  { accessorKey: "region", header: "Region" },
  { accessorKey: "reward", header: "Reward" },
];

/** The board before it arrives: the columns stand, the rows are placeholders of their own height. */
export default function Example() {
  const table = useDataTable({ columns, data: [] });

  return (
    <div className="w-full max-w-xl">
      <DataTableRoot table={table}>
        <DataTableContent loading />
      </DataTableRoot>
    </div>
  );
}
