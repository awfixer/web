// Maps a request pathname to the route stylesheet key inlined by Document.
// Keep in step with the `RouteStyles` id rendered by each route component so
// SSR and SPA navigation inject the same stylesheet.
export function routeCssKey(pathname: string): string | undefined {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/") return "home";
  if (path === "/doohickeys") return "things";
  if (path === "/places") return "places";
  if (path === "/legal") return "legal";
  if (path === "/noise" || path.startsWith("/noise/")) return "noise";
  if (path === "/pod" || path.startsWith("/pod/")) return "pod";
  if (path === "/index") return "index";
  if (
    path === "/login" ||
    path === "/signup" ||
    path === "/mfa" ||
    path === "/device" ||
    path === "/one-time-token"
  ) {
    return "auth";
  }
  if (path === "/account") return "account";
  if (path === "/dash" || path.startsWith("/dash/")) return "account";
  if (path === "/verify" || path.startsWith("/verify/")) return "verify";
  if (path === "/support") return "support";
  if (path === "/things" || path.startsWith("/things/") || path === "/cart") {
    return "shop";
  }
  if (path === "/users" || path.startsWith("/users/")) return "users";
  return undefined;
}
