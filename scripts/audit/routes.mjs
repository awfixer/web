const CORE_ROUTES = [
  "/",
  "/doohickeys",
  "/things",
  "/noise",
  "/places",
  "/places/4chan",
  "/places/la",
  "/places/spokane",
  "/legal",
  "/login",
  "/signup",
  "/index",
  "/who",
  "/credits",
  "/pod",
];

const SKIP_PATHS = new Set([
  "/account",
  "/cart",
  "/support",
  "/dash",
  "/llms.txt",
  "/robots.txt",
  "/favicon.ico",
  "/index",
]);

function normalizePath(pathname) {
  if (pathname.length > 1) return pathname.replace(/\/+$/, "");
  return pathname;
}

function isLoopbackHost(hostname) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

export async function discoverRoutes(baseUrl) {
  const routes = new Set(CORE_ROUTES.map(normalizePath));
  let discovered = false;
  try {
    const response = await fetch(new URL("/llms.txt", baseUrl));
    if (response.ok) {
      const text = await response.text();
      const origin = new URL(baseUrl).origin;
      const base = new URL(baseUrl);
      // Absolute links and relative site links both count: the catalog
      // should be able to switch between them without dropping routes from
      // the audit.
      const linkMatches = [
        ...text.matchAll(/\]\((https?:\/\/[^)]+)\)/g),
        ...text.matchAll(/\]\((\/[^)\s]*)\)/g),
      ];
      for (const match of linkMatches) {
        try {
          const url = new URL(match[1], baseUrl);
          // The local preview renders llms.txt links with its own localhost
          // origin while the audit proxy listens on a different loopback port.
          // Treat loopback origins as the same audited site; external hosts
          // are still ignored.
          const sameLoopback =
            url.origin !== origin &&
            isLoopbackHost(url.hostname) &&
            isLoopbackHost(base.hostname);
          if (url.origin !== origin && !sameLoopback) continue;
          const path = normalizePath(url.pathname);
          if (
            SKIP_PATHS.has(path) ||
            path.startsWith("/assets/") ||
            path.startsWith("/dash/")
          ) {
            continue;
          }
          routes.add(path);
          discovered = true;
        } catch {
          // Ignore malformed links in generated content.
        }
      }
    }
  } catch (error) {
    console.warn(
      `[audit] route discovery failed (${error?.message ?? error}); falling back to core routes`,
    );
  }
  if (!discovered) {
    console.warn(
      "[audit] /llms.txt contributed no routes; auditing core routes only",
    );
  }
  return [...routes];
}
