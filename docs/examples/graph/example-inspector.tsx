"use client";

import { useState } from "react";
import { GraphCanvas, GraphInspector, GraphRoot, type VertexDetail } from "@kanzo-tech/graph";
import { DataListItem, DataListItemLabel, DataListItemValue, Show } from "@kanzo-tech/ui";
import { HALLS } from "@/example/world";
import { ARCHIVE_KINDS, said } from "./archive";
import { ArchivePage } from "./archive-page";

/** A field the corpus does not carry: the hall's name, where the relation stores its id. */
function HallName({ detail }: { detail: VertexDetail }) {
  const id = detail.fields.find((field) => field.name === "hall")?.value;
  return (
    <DataListItem>
      <DataListItemLabel>hall name</DataListItemLabel>
      <DataListItemValue>{HALLS.find((hall) => hall.id === id)?.name ?? "shared across the halls"}</DataListItemValue>
    </DataListItem>
  );
}

/**
 * Click a vertex. The inspector reads its row — one statement on its table, by its key — and lays it
 * out as every summary is: its name with its short facts as badges and its IRI to copy, its numbers
 * as tiles placed among its type's, its relations to many as tiles that select them, then its other
 * values, and its relations to one as badges that go there. Its `children` is a render prop for a
 * field the product adds. It sits outside the canvas because it is a part of the root, not of the
 * canvas.
 */
export default function Example() {
  const [failure, setFailure] = useState<unknown>(null);
  return (
    <div className="flex h-96 w-full gap-3">
      <ArchivePage onFailure={setFailure}>
        <GraphRoot categories={ARCHIVE_KINDS} fill="kind" r="degree" title="label">
          <GraphCanvas className="flex-1 rounded-lg border">
            <Show when={failure !== null}>
              <p className="absolute inset-0 grid place-items-center p-6 text-center text-muted-foreground text-sm">{said(failure)}</p>
            </Show>
          </GraphCanvas>
          <GraphInspector className="w-72 shrink-0 overflow-y-auto">
            {(detail) => <HallName detail={detail} />}
          </GraphInspector>
        </GraphRoot>
      </ArchivePage>
    </div>
  );
}
