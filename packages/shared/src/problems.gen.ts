// GENERATED from problems.bnf by scripts/gen-problems.mjs — do not edit; `pnpm check:generated` fails on a diff.

/** A problem's `type` is this followed by its code (RFC 9457 §3.1.1); derived, never written. */
export const TYPE_BASE = "tag:kanzo.tech,2026:problem/";

export interface ProblemDataMap {
  "engine/unavailable": { readonly after?: number };
  "engine/lost": { readonly reason?: string };
  "engine/failed": { readonly statement?: string };
  "engine/cannot-cancel": Record<string, never>;
  "graph/no-webgl": { readonly after?: number };
  "graph/context-lost": Record<string, never>;
  "graph/no-positions": Record<string, never>;
  "graph/nothing-to-draw": Record<string, never>;
  "graph/too-large": { readonly count: number; readonly limit: number };
  "session/absent": Record<string, never>;
  "idp/unreachable": { readonly status?: number };
  "idp/silent": { readonly after: number };
  "token/refused": { readonly status?: number };
  "organization/denied": Record<string, never>;
  "claims/no-subject": Record<string, never>;
  "api/unreachable": { readonly status?: number };
  "api/silent": { readonly after: number };
  "storage/path": { readonly path: string };
  "storage/credential": Record<string, never>;
  "storage/refused": Record<string, never>;
  "members/forbidden": Record<string, never>;
  "members/last-manager": Record<string, never>;
  "members/unknown": Record<string, never>;
  "members/already": Record<string, never>;
  "members/role": { readonly role: string };
  "members/body": Record<string, never>;
  "members/refused": { readonly status?: number };
}

/** Per code: the HTTP status where it crosses a wire, the title of the TYPE, the `data` fields and their types. */
export const PROBLEMS: Readonly<Record<keyof ProblemDataMap, { readonly status?: number; readonly title: string; readonly data: Readonly<Record<string, "number" | "string">> }>> = {
  "engine/unavailable": { title: "The engine would not start", data: { after: "number" } },
  "engine/lost": { title: "The engine was lost", data: { reason: "string" } },
  "engine/failed": { title: "The engine refused a statement", data: { statement: "string" } },
  "engine/cannot-cancel": { title: "The engine cannot stop a statement", data: {  } },
  "graph/no-webgl": { title: "The graph cannot be drawn here", data: { after: "number" } },
  "graph/context-lost": { title: "The drawing surface was taken back", data: {  } },
  "graph/no-positions": { title: "The graph has no positions", data: {  } },
  "graph/nothing-to-draw": { title: "The graph is empty", data: {  } },
  "graph/too-large": { title: "The graph is too large to draw", data: { count: "number", limit: "number" } },
  "session/absent": { status: 401, title: "Nobody is signed in", data: {  } },
  "idp/unreachable": { status: 502, title: "The identity provider is unreachable", data: { status: "number" } },
  "idp/silent": { status: 504, title: "The identity provider did not answer", data: { after: "number" } },
  "token/refused": { status: 401, title: "The token was refused", data: { status: "number" } },
  "organization/denied": { status: 403, title: "The organization is not permitted", data: {  } },
  "claims/no-subject": { status: 502, title: "The claims name nobody", data: {  } },
  "api/unreachable": { status: 502, title: "The API is unreachable", data: { status: "number" } },
  "api/silent": { status: 504, title: "The API did not answer", data: { after: "number" } },
  "storage/path": { status: 400, title: "The credential cannot open the path", data: { path: "string" } },
  "storage/credential": { status: 400, title: "The credential names no one cloud", data: {  } },
  "storage/refused": { status: 502, title: "The store refused to vend a credential", data: {  } },
  "members/forbidden": { status: 403, title: "Only a manager may change the members", data: {  } },
  "members/last-manager": { status: 409, title: "The organization needs another manager", data: {  } },
  "members/unknown": { status: 404, title: "Nobody by that address or id", data: {  } },
  "members/already": { status: 409, title: "The person is already a member", data: {  } },
  "members/role": { status: 409, title: "No single group grants the role", data: { role: "string" } },
  "members/body": { status: 400, title: "The request is not what the route reads", data: {  } },
  "members/refused": { status: 502, title: "The realm refused the change", data: { status: "number" } },
};
