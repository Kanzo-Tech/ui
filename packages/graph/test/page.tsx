import type { Graph } from "@kanzo-tech/graphar";
import type { Selection } from "@kanzo-tech/mosaic";
import type { Engine } from "@kanzo-tech/mosaic/engine";
import { MosaicProvider, useMosaic } from "@kanzo-tech/mosaic/react";
import type { ReactNode } from "react";

/** The page selection as a test holds it before the page exists: bound to the provider's at its first render. */
export interface PageSelection extends Selection {
  bind(selection: Selection): void;
}

/**
 * **The page's selection, for a test that reads or writes it after rendering.** A root no longer
 * takes a `filterBy`: it filters by its `MosaicProvider`'s. This stands for that selection — every
 * read and call reaches the provider's once `Page` has rendered — so a test still writes
 * `selection.update(clause)` and reads `selection.clauses` as before.
 */
export function pageSelection(): PageSelection {
  let target: Selection | null = null;
  return new Proxy({} as PageSelection, {
    get(_, key) {
      if (key === "bind") return (selection: Selection) => void (target = selection);
      if (!target) throw new Error("the page selection is read before its Page rendered");
      const value = Reflect.get(target, key, target) as unknown;
      return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}

function Bind({ selection }: { selection: PageSelection }) {
  selection.bind(useMosaic().selection);
  return null;
}

/** The page a root sits in: the corpus's engine and graph under one `MosaicProvider`. */
export function Page({
  corpus,
  onFailure = () => {},
  selection,
  children,
}: {
  corpus: { readonly engine: Engine; readonly graph: Graph | null };
  onFailure?: (error: unknown) => void;
  selection?: PageSelection;
  children: ReactNode;
}) {
  return (
    <MosaicProvider engine={corpus.engine} graph={corpus.graph} onFailure={onFailure}>
      {selection && <Bind selection={selection} />}
      {children}
    </MosaicProvider>
  );
}
