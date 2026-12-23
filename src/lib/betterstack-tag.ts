export interface BetterStackTagOptions {
  token?: string;
  environment: string;
  release: string;
}

function scriptJson(value: string): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

/**
 * Inline Better Stack JavaScript tag loader for the document <head>. The tag
 * is the browser's Errors + RUM client (error capture, traces, web vitals,
 * session replays, and web analytics) and initializes before hydration.
 */
export function betterStackTagSnippet(options: BetterStackTagOptions): string {
  const token = options.token?.trim();
  if (!token) return "";

  const init = JSON.stringify({
    environment: options.environment,
    release: options.release,
  }).replace(/</g, "\\u003c");

  return (
    "!function(b,e,t,r){" +
    "b[t]=b[t]||function(...args){(b[t].q=b[t].q||[]).push(args)};" +
    "b[t].l=+new Date;" +
    "var s=e.createElement('script');s.async=1;s.crossOrigin='anonymous';" +
    "s.src='https://betterstack.net/b.js?t='+r;" +
    "(e.head||e.getElementsByTagName('head')[0]).appendChild(s)" +
    `}(window,document,'betterstack',${scriptJson(token)});` +
    `betterstack('init',${init});`
  );
}
