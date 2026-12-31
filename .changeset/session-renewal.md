---
"@kanzo-tech/auth": patch
---

**A session no longer ends when a navigation cancels its renewal** (`services/auth/realm`). The
realm stopped rotating refresh tokens: the edge renewed on the browser's request, and a navigation
that cancelled it left Keycloak with a spent token the edge never kept, so its next renewal counted
as a reuse and Keycloak revoked the session — every call answered 401 and the page signed in again.
Nothing to edit; a deployment picks it up when the realm is applied.
