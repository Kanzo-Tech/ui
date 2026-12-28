"use client";

// The machinery behind `Assist`, and none of it is public. A field offers a **proposal** — text the
// reader may take — and this file gets proposals out of a stream and keeps them honest while the
// reader types: one engine, the inline continuation (whose rules are `./offers.ts`), and the
// candidate list.
//
// A field's proposal is the Task's `Proposal` of a string: a continuation's `target` inserts at the
// caret, a candidate's replaces the value, and a list's adds an item. There is no second type.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Proposal } from "./task/index.js";

/**
 * What happened to a proposal, for a host that learns from it (HAX G13). The lifecycle VS Code's
 * inline completions report, in one callback: it was **shown**, taken whole (**accepted**) or a word
 * at a time (**partial**), turned down by the reader (**rejected**: Esc, or a candidate's ✕), or
 * left to die because they typed something else (**ignored**).
 */
export interface AssistEvent {
  kind: "shown" | "accepted" | "partial" | "rejected" | "ignored";
  /** The field's accessible name — which field it was. */
  field: string;
  /**
   * What was offered: text the model wrote from the reader's text. Present only where the provider
   * opts in with `includeText`; an event is otherwise a count of what happened, and carries no text.
   */
  proposal?: Proposal<string>;
}

/** Where a request has got to. Internal: no surface exposes it, they draw from it. */
export type Status = "idle" | "loading" | "ready" | "error";

// ── The engine ───────────────────────────────────────────────────────────────

/**
 * Open a source and pull it to the end, handing each value to `each`; `false` from `each` stops it.
 * A new run supersedes the one in flight, and resolves to what happened to **this** run, so a loop
 * that outlives its render never reads a stale status.
 */
export function useStream<T>() {
  const [status, setStatus] = useState<Status>("idle");
  /** What the source threw, as thrown, while `status` is `"error"`. */
  const [error, setError] = useState<unknown>(undefined);
  const statusRef = useRef<Status>("idle");
  const ctrl = useRef<AbortController>(undefined);

  const set = useCallback((s: Status, e?: unknown) => {
    statusRef.current = s;
    setStatus(s);
    setError(e);
  }, []);

  useEffect(() => () => ctrl.current?.abort(), []);

  const run = useCallback(
    (src: (signal: AbortSignal) => AsyncIterable<T>, each: (value: T) => boolean | void) => {
      ctrl.current?.abort();
      const c = new AbortController();
      ctrl.current = c;
      set("loading");

      return (async (): Promise<Status> => {
        try {
          const it = src(c.signal)[Symbol.asyncIterator]();
          for (;;) {
            const res = await it.next();
            if (c.signal.aborted) return "idle";
            if (res.done) break;
            if (each(res.value) === false) {
              c.abort();
              break;
            }
          }
        } catch (e) {
          // A cancellation is not a failure to report — the caller asked for it.
          if (c.signal.aborted) return "idle";
          if (!c.signal.aborted) c.abort();
          set("error", e);
          return "error";
        }
        if (ctrl.current === c) set("ready");
        return "ready";
      })();
    },
    [set],
  );

  const cancel = useCallback(() => {
    ctrl.current?.abort();
    set("idle");
  }, [set]);

  const reset = useCallback(() => {
    if (statusRef.current !== "loading") set("idle");
  }, [set]);

  return useMemo(() => ({ run, cancel, reset, status, error }), [cancel, error, reset, run, status]);
}


const norm = (v: string) => v.trim().toLowerCase();

/**
 * A streamed list of whole values, deduped against what the field already holds. A budget rather
 * than a window: nothing refills when one is taken or dismissed.
 */
export function useCandidates(options: {
  source: (request: { existing: string[]; signal: AbortSignal }) => AsyncIterable<Proposal<string>>;
  existing: string[];
  onEvent: (kind: AssistEvent["kind"], proposal: Proposal<string>) => void;
  limit?: number;
}) {
  const { run, cancel: abort, reset, status, error } = useStream<Proposal<string>>();
  const [items, setItems] = useState<Proposal<string>[]>([]);
  const shown = useRef<Proposal<string>[]>([]);
  const opts = useRef(options);
  opts.current = options;

  const put = useCallback((next: Proposal<string>[]) => {
    shown.current = next;
    setItems(next);
  }, []);

  const refresh = useCallback(() => {
    const { existing, limit = 6, source } = opts.current;
    const seen = new Set(existing.map(norm).filter(Boolean));
    const taken: Proposal<string>[] = [];
    put([]);
    void run(
      (signal) => source({ existing, signal }),
      (item) => {
        const key = norm(item.value);
        if (!key || seen.has(key)) return true;
        seen.add(key);
        taken.push(item);
        put([...taken]);
        opts.current.onEvent("shown", item);
        return taken.length < limit;
      },
    );
  }, [put, run]);

  /** The ✨: a first set, a different set, or a retry — never inert, except while loading. */
  const press = useCallback(() => {
    if (status === "loading") return;
    refresh();
  }, [refresh, status]);

  const remove = useCallback(
    (text: string, kind: "accepted" | "rejected") => {
      const key = norm(text);
      const item = shown.current.find((p) => norm(p.value) === key);
      if (item) opts.current.onEvent(kind, item);
      const next = shown.current.filter((p) => norm(p.value) !== key);
      put(next);
      // Nothing left of an answer is not an answer with nothing in it.
      if (next.length === 0) reset();
    },
    [put, reset],
  );

  const cancel = useCallback(() => {
    abort();
    put([]);
  }, [abort, put]);

  return { items, status, error, press, take: (t: string) => remove(t, "accepted"), dismiss: (t: string) => remove(t, "rejected"), cancel };
}
