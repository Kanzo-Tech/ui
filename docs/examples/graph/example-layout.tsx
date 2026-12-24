"use client";

import { useState } from "react";
import { GraphCanvas, GraphRoot, GraphStatus, GraphToolbar, useGraphState } from "@kanzo-tech/graph";
import { Badge, Progress, Show } from "@kanzo-tech/ui";
import { ARCHIVE_KINDS, said } from "./archive";
import { ArchivePage } from "./archive-page";

/** The two axes, side by side: the data's `status` and the layout's `motion`, with `progress`. */
function Readout() {
  const status = useGraphState((s) => s.status);
  const motion = useGraphState((s) => s.motion);
  const progress = useGraphState((s) => s.progress);
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <Badge variant="outline">status · {status}</Badge>
      <Badge variant={motion === "running" ? "default" : "outline"}>motion · {motion}</Badge>
      <div className="w-32">
        <Progress aria-label="Layout progress" value={Math.round(progress * 100)} />
      </div>
    </div>
  );
}

/**
 * The layout starts once the graph is drawn: `motion` is `running` and `progress` climbs while
 * `status` stays `idle`, because nothing is being read. The camera follows the moving points until you zoom or pan.
 * Under the canvas, `GraphStatus` folds the two axes into the one word a footer shows.
 */
export default function Example() {
  const [failure, setFailure] = useState<unknown>(null);
  return (
    <div className="flex h-96 w-full flex-col gap-2">
      <ArchivePage onFailure={setFailure}>
        <GraphRoot categories={ARCHIVE_KINDS} fill="kind" r="degree" title="label">
          <Readout />
          <GraphCanvas className="flex-1 rounded-lg border">
            <GraphToolbar className="absolute end-2 top-2" />
            <Show when={failure !== null}>
              <p className="absolute inset-0 grid place-items-center p-6 text-center text-muted-foreground text-sm">{said(failure)}</p>
            </Show>
          </GraphCanvas>
          <GraphStatus className="self-start" />
        </GraphRoot>
      </ArchivePage>
    </div>
  );
}
