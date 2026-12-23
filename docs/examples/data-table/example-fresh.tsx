"use client";

import { Button } from "@kanzo-tech/ui";
import {
  type ColumnDef,
  DataTableContent,
  DataTableRoot,
  useDataTable,
} from "@kanzo-tech/ui/table";
import { useEffect, useState } from "react";
import { board, type Quest } from "@/example/quests";

const columns: ColumnDef<Quest, unknown>[] = [
  { accessorKey: "title", header: "Contract" },
  { accessorKey: "region", header: "Region" },
];

const all = board();
const FRESH_MS = 4000;

/** A row just posted is washed until the host takes the mark off, and the wash fades as it goes. */
export default function Example() {
  const [rows, setRows] = useState(() => all.slice(0, 3));
  const [fresh, setFresh] = useState<string | null>(null);
  const table = useDataTable({ columns, data: rows });

  useEffect(() => {
    if (!fresh) return;
    const timer = setTimeout(() => setFresh(null), FRESH_MS);
    return () => clearTimeout(timer);
  }, [fresh]);

  const post = () => {
    const next = all[rows.length % all.length]!;
    setRows((current) => [next, ...current]);
    setFresh(next.id);
  };

  return (
    <div className="flex w-full max-w-xl flex-col gap-3">
      <Button className="self-start" onClick={post} size="sm" variant="outline">
        Post a contract
      </Button>
      <DataTableRoot table={table}>
        <DataTableContent<Quest> isRowFresh={(row) => row.id === fresh} />
      </DataTableRoot>
    </div>
  );
}
