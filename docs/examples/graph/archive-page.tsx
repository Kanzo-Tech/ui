"use client";

import { MosaicProvider } from "@kanzo-tech/mosaic/react";
import type { ReactNode } from "react";
import { said, useArchive } from "./archive";

/**
 * The page an example's graph sits in: the archive attached on the page's engine, under one
 * `MosaicProvider`, which every root and chart below reads. Until the archive is attached there is no
 * page, so nothing is drawn; a failed attach says why where the example would have been.
 */
export function ArchivePage({ onFailure, children }: { onFailure: (error: unknown) => void; children: ReactNode }) {
  const { engine, graph, failure } = useArchive(onFailure);
  if (failure !== null) return <p className="grid h-full place-items-center p-6 text-center text-muted-foreground text-sm">{said(failure)}</p>;
  if (!engine) return null;
  return (
    <MosaicProvider engine={engine} graph={graph} onFailure={onFailure}>
      {children}
    </MosaicProvider>
  );
}
