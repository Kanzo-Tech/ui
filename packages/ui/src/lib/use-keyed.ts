"use client";

import { useState } from "react";

/**
 * **One value per key.** `make()` runs on the first render and again whenever `key` changes; between
 * changes the same value comes back, by identity, so it can be a hook's dependency.
 *
 * It exists for the value that is equal across renders without being identical: a relation written
 * inline, a spec parsed from JSON, a list rebuilt from rows. Each such site used to depend on a
 * string standing in for the object and silence `react-hooks/exhaustive-deps`, so the dependency
 * list said one thing and the body read another; thirteen did. With this, the list names what the
 * body reads and the lint rule checks it again.
 *
 * `key` is compared with `Object.is`, element by element when it is an array, so `[engine, graph]`
 * keys on both identities and a string keys on its text. It is React's own pattern for information
 * from a previous render: the held value is state, replaced during render when the key moves, and
 * no ref is read or written while rendering.
 *
 * *What would reverse it:* React shipping a structural `useMemo`, or the React Compiler memoising
 * these sites itself; either one replaces this hook outright.
 */
export function useKeyed<T>(make: () => T, key: unknown): T {
  const [held, setHeld] = useState(() => ({ key, value: make() }));
  if (same(held.key, key)) return held.value;
  const next = { key, value: make() };
  setHeld(next);
  return next.value;
}

function same(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
  }
  return Object.is(a, b);
}
