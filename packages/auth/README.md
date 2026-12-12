`@kanzo-tech/auth` is the person behind the platform's edge: the access token oauth2-proxy forwards,
verified on the server and read into one `Session` from Keycloak's claims, handed to the browser,
and a role predicate that knows about organizations.

## In the chain

Beside it: nothing here draws, reads data or depends on another Kanzo package but
`@kanzo-tech/shared`'s `Problem`. Signing in, keeping the session alive and ending it are the edge's,
[the identity service](https://kanzo-tech.github.io/ui/docs/auth/service) in front of the
application; a product draws its sign-in screen and its user menu with `@kanzo-tech/ui`'s parts and
gates them with this package's `Gate`.

**What a client knows about its roles is for drawing, never for deciding**: `Gate` hides a control,
and the resource server is what refuses the request behind it.

## Reference

[Keycloak](https://www.keycloak.org/docs/latest/server_admin/)'s claims, none of them invented —
`realm_access`, `resource_access` and `organization` — verified with
[`jose`](https://github.com/panva/jose) against the realm's keys, behind
[oauth2-proxy](https://oauth2-proxy.github.io/oauth2-proxy/), which signs the person in with PKCE
and keeps the session. [The archived design page](https://github.com/Kanzo-Tech/ui/blob/fffe078/docs/content/docs/design/auth.mdx)
has why the application holds no client secret, no session and no refresh token.

## Installation

```sh
pnpm add @kanzo-tech/auth jose
```

The root barrel carries no engine, only React. `jose` is the peer of `@kanzo-tech/auth/server`, and
`next` 16 or later is the other peer of `@kanzo-tech/auth/next`: a consumer installs only what the
door it opens needs.

## Example

```tsx
// lib/auth.ts
import { kanzoAuth } from "@kanzo-tech/auth/next";
export const auth = kanzoAuth(async () => ({ issuer, clientId, jwks }));

// proxy.ts
export const proxy = (request: NextRequest) => auth.proxy(request);

// app/layout.tsx
<AuthProvider session={await auth.session()}>{children}</AuthProvider>;

// anywhere in the browser
const { session, signOutUrl } = useSession();
<Gate role="warden">
  <Button>Post a contract</Button>
</Gate>;
```
