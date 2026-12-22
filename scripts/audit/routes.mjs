const CORE_ROUTES = [
  "/",
  "/things",
  "/noise",
  "/places",
  "/places/4chan",
  "/places/la",
  "/places/spokane",
  "/shop",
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
  try {
    const response = await fetch(new URL("/llms.txt", baseUrl));
    if (response.ok) {
      const text = await response.text();
      const origin = new URL(baseUrl).origin;
      const base = new URL(baseUrl);
      for (const match of text.matchAll(/\]\((https?:\/\/[^)]+)\)/g)) {
        try {
          const url = new URL(match[1]);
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
        } catch {
          // Ignore malformed links in generated content.
        }
      }
    }
  } catch {
    // Discovery is additive: the core routes always run.
  }
  return [...routes];
}
