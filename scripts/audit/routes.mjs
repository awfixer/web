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
  "/users",
  "/users/1",
];

const SKIP_PATHS = new Set([
  "/account",
  "/cart",
  "/llms.txt",
  "/robots.txt",
  "/favicon.ico",
  "/index",
]);

function normalizePath(pathname) {
  if (pathname.length > 1) return pathname.replace(/\/+$/, "");
  return pathname;
}

export async function discoverRoutes(baseUrl) {
  const routes = new Set(CORE_ROUTES.map(normalizePath));
  try {
    const response = await fetch(new URL("/llms.txt", baseUrl));
    if (response.ok) {
      const text = await response.text();
      const origin = new URL(baseUrl).origin;
      for (const match of text.matchAll(/\]\((https?:\/\/[^)]+)\)/g)) {
        try {
          const url = new URL(match[1]);
          if (url.origin !== origin) continue;
          const path = normalizePath(url.pathname);
          if (SKIP_PATHS.has(path) || path.startsWith("/assets/")) continue;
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
