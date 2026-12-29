---
"@kanzo-tech/ui": minor
---

`SidebarIntent` is gone; a route's intent is `SidebarProvider`'s new `intent` prop, `"collapsed"` or `"expanded"`, which you derive from the route where you render the provider (`usePathname()` in a client shell). Replace `<SidebarIntent collapsed />` in a page with `intent="collapsed"` on the provider for that route. The server's HTML is then already collapsed, so a reload no longer shows the sidebar open and folds it on hydration. Everything else holds: the intent never writes the cookie, and a toggle under it lasts until the intent changes.
