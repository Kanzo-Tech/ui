import { Problem } from "@kanzo-tech/shared";

/**
 * Only a member of the workspace an ask is for may make it: a token of the same realm naming another
 * organization opens nothing of this one's. Membership is the token's `organizations`, as
 * `@kanzo-tech/auth/server` read it; whether the person may open *this* path is the caller's.
 *
 * What would reverse it: a person outside the workspace reading what it shared with them (an
 * external collaborator on one graph). Then the application's server, which holds the grant, asks
 * with a token exchanged for that workspace (RFC 8693), and membership stops being the door here.
 */
export function member(session: { readonly organizations: readonly { readonly alias: string }[] }, organization: string): void {
  if (!session.organizations.some((o) => o.alias === organization)) {
    throw new Problem("organization/denied", `the token names no membership of ${organization}`);
  }
}
