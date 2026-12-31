/**
 * Keycloak's admin API, as the members service's own client reaches it: `kanzo-members`, a
 * confidential client with a service account and nothing else (`realm/members.tf`). Its token comes
 * from the client-credentials grant and is kept until shortly before it expires.
 *
 * Every call is bounded by one deadline (`design/failure`, *one deadline per wait*), and a status
 * Keycloak answers is read into the registry's codes here, once: 404 is `members/unknown`, 409 is
 * `members/already`, anything else that is not 2xx is `members/refused` with the status. Keycloak's
 * own message stays in the process: it can name users and ids the caller was not asking about.
 */
import { Problem, within } from "@kanzo-tech/shared";

/** One call to the realm, in milliseconds: the same figure as one fetch of its keys (`@kanzo-tech/auth`). */
export const ADMIN_WITHIN = 10_000;

/** A token this close to its expiry is not used: a request in flight could arrive after it. */
const EARLY_S = 30;

export interface AdminConfig {
  /** Where this process reaches Keycloak: `http://keycloak:8080` inside the Compose network. */
  readonly url: string;
  readonly realm: string;
  readonly clientId: string;
  readonly clientSecret: string;
}

export type Body = Readonly<Record<string, unknown>> | readonly unknown[] | string | URLSearchParams;

export interface Admin {
  /** `path` under `/admin/realms/{realm}`; the parsed JSON, `undefined` for an empty answer, and the `Location` header. */
  call<T = unknown>(method: string, path: string, body?: Body): Promise<{ readonly json: T; readonly location?: string }>;
}

function silent(after: number) {
  return new Problem("idp/silent", `the realm did not answer within ${after} ms`, { after });
}

function refused(status: number, what: string): Problem {
  if (status === 404) return new Problem("members/unknown", `${what}: not found`);
  if (status === 409) return new Problem("members/already", `${what}: already there`);
  return new Problem("members/refused", `${what}: the realm answered ${status}`, { status });
}

export function admin(config: AdminConfig, send: typeof globalThis.fetch = (...a) => globalThis.fetch(...a)): Admin {
  const base = config.url.replace(/\/+$/, "");
  let held: { readonly token: string; readonly until: number } | undefined;

  async function exchange(signal: AbortSignal): Promise<Response> {
    try {
      return await send(`${base}/realms/${config.realm}/protocol/openid-connect/token`, {
        method: "POST",
        body: new URLSearchParams({ grant_type: "client_credentials", client_id: config.clientId, client_secret: config.clientSecret }),
        signal,
      });
    } catch (error) {
      if (signal.aborted) throw signal.reason;
      throw new Problem("idp/unreachable", "the realm could not be reached", {}, { cause: error });
    }
  }

  async function token(): Promise<string> {
    if (held && Date.now() < held.until) return held.token;
    const answer = await within(ADMIN_WITHIN, exchange, { silent });
    if (!answer.ok) throw new Problem("idp/unreachable", `the realm refused the service's credential (${answer.status})`, { status: answer.status });
    const { access_token, expires_in } = (await answer.json()) as { access_token: string; expires_in: number };
    held = { token: access_token, until: Date.now() + (expires_in - EARLY_S) * 1000 };
    return access_token;
  }

  return {
    async call<T>(method: string, path: string, body?: Body) {
      const bearer = await token();
      const headers: Record<string, string> = { authorization: `Bearer ${bearer}` };
      let payload: string | URLSearchParams | undefined;
      if (body instanceof URLSearchParams) payload = body;
      else if (body !== undefined) {
        headers["content-type"] = "application/json";
        payload = JSON.stringify(body);
      }
      const answer = await within(
        ADMIN_WITHIN,
        async (signal) => {
          try {
            return await send(`${base}/admin/realms/${config.realm}${path}`, { method, headers, body: payload, signal });
          } catch (error) {
            if (signal.aborted) throw signal.reason;
            throw new Problem("idp/unreachable", "the realm could not be reached", {}, { cause: error });
          }
        },
        { silent },
      );
      if (!answer.ok) throw refused(answer.status, `${method} ${path.split("?")[0]}`);
      const text = await answer.text();
      return { json: (text === "" ? undefined : JSON.parse(text)) as T, location: answer.headers.get("location") ?? undefined };
    },
  };
}
