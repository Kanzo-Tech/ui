// The rules of a continuation, with nothing to run them: no React, no timers, no DOM. The ghost,
// the keys and the pause are CodeMirror's (`inlineSuggestion`, in `@kanzo-tech/ui/editor`).

import type { Proposal } from "./task/index.js";

/** Below this there is not enough text to continue, so nothing is asked. */
const MIN_CONTINUE_LENGTH = 4;

export const askable = (value: string) => value.trim().length >= MIN_CONTINUE_LENGTH;

/** A continuation offered at `at`, as the Task's proposal of the text it inserts there. */
export const continuationAt = (value: string, at: number): Proposal<string> => ({
  id: `continuation-${at}`,
  task: "continuation",
  value,
  target: { insert: at },
  verdict: { ok: true },
  attempts: 1,
});

/**
 * The continuation is appended verbatim, with one safety net: a model that restated the value
 * before continuing gets that prefix dropped, and an echo still arriving renders as nothing until it
 * diverges — painting the value twice is worse than a few frames of nothing.
 */
export function cleanGhost(base: string, cont: string): string {
  const b = base.trimEnd();
  if (!b || !cont) return cont;
  const lower = { base: b.toLowerCase(), cont: cont.toLowerCase() };
  if (lower.cont.startsWith(lower.base)) return cont.slice(b.length);
  if (lower.base.startsWith(lower.cont)) return "";
  return cont;
}
