/**
 * Where a model that has to be fetched before it answers stands: not asked for yet, downloading and
 * loading (`progress` from 0 to 1, with the engine's words), ready, or failed with what stopped it.
 * `ModelBadge` draws it. Its own module, so the root barrel's `ModelBadge` reads the type without
 * reaching `/local`'s optional peers.
 */
export type ModelLoad =
  | { readonly state: "idle" }
  | { readonly state: "loading"; readonly progress: number; readonly text: string }
  | { readonly state: "ready" }
  | { readonly state: "failed"; readonly error: unknown };
