import { SERVER_NAME, SERVER_VERSION, type MedusaConfig } from "./config.js";

export class MedusaError extends Error {
  constructor(
    public status: number,
    message: string,
    public body?: unknown,
  ) {
    super(message);
    this.name = "MedusaError";
  }
}

export type QueryValue = string | number | boolean | null | undefined | QueryValue[] | { [key: string]: QueryValue };

/** Serializes nested objects/arrays the way Medusa expects: a[b][$gte]=x, a[]=1&a[]=2 */
export function buildQuery(params: Record<string, QueryValue>): string {
  const out: string[] = [];
  const walk = (key: string, value: QueryValue) => {
    if (value === undefined || value === null || value === "") return;
    if (Array.isArray(value)) {
      value.forEach((item) => walk(`${key}[]`, item));
    } else if (typeof value === "object") {
      for (const [childKey, childValue] of Object.entries(value)) walk(`${key}[${childKey}]`, childValue);
    } else {
      out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
    }
  };
  for (const [key, value] of Object.entries(params)) walk(key, value);
  return out.join("&");
}

const RETRY_STATUS = new Set([429, 502, 503, 504]);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Tool inputs are interpolated into URL paths like /admin/orders/${id}.
 * WHATWG URL parsing resolves ".."/"?" segments, so an id like
 * "../../admin/api-keys" would re-target a different endpoint — including
 * the write-blocked ones. Path traversal, "?" and "%" are rejected here once,
 * for every caller.
 */
export function assertSafeApiPath(path: string): void {
  if (!path.startsWith("/") || path.startsWith("//")) {
    throw new Error(`Invalid Medusa API path: ${path}`);
  }
  if (/[?%#]/.test(path) || path.split("/").some((s) => s === "." || s === "..")) {
    throw new Error(`Unsafe Medusa API path segment: ${path}`);
  }
}

/** Medusa resource ids are short machine tokens: letters, digits, _ and -. */
export const SAFE_ID = /^[A-Za-z0-9_-]+$/;

function tokenExpiryMs(token: string): number | undefined {
  try {
    const payload = token.split(".")[1];
    if (!payload) return undefined;
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return typeof decoded?.exp === "number" ? decoded.exp * 1000 : undefined;
  } catch {
    return undefined;
  }
}

export class MedusaClient {
  private apiKeyHeader: string;
  private bearer?: { value: string; expiresAt: number };
  private loginPromise?: Promise<string>;
  private cache = new Map<string, { at: number; value: Promise<any> }>();

  constructor(private cfg: MedusaConfig) {
    // Medusa v2: a secret API key (sk_...) goes in Basic auth as the username with an empty password.
    this.apiKeyHeader = cfg.apiKey ? "Basic " + Buffer.from(`${cfg.apiKey}:`).toString("base64") : "";
  }

  private ensureConfigured(): void {
    if (this.cfg.configError) throw new Error(this.cfg.configError);
    if (!this.cfg.adminEmail || !this.cfg.adminPassword) {
      if (!this.apiKeyHeader) throw new Error("No Medusa credentials are configured.");
    }
    if (!/^https?:\/\//.test(this.cfg.backendUrl)) throw new Error("MEDUSA_BACKEND_URL is not configured correctly.");
  }

  /** When admin credentials are set, use a short-lived user JWT (works for every admin route, including plugin routes that reject API keys). */
  private useBearerAuth(): boolean {
    return Boolean(this.cfg.adminEmail && this.cfg.adminPassword);
  }

  private accessHeaders(): Record<string, string> {
    const headers: Record<string, string> = {};
    if (this.cfg.accessClientId && this.cfg.accessClientSecret) {
      headers["CF-Access-Client-Id"] = this.cfg.accessClientId;
      headers["CF-Access-Client-Secret"] = this.cfg.accessClientSecret;
    }
    return headers;
  }

  private requestHeaders(hasJsonBody: boolean, authorization?: string): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": `${SERVER_NAME}/${SERVER_VERSION}`,
      ...this.accessHeaders(),
    };
    if (authorization) headers.Authorization = authorization;
    if (hasJsonBody) headers["Content-Type"] = "application/json";
    return headers;
  }

  /** Logs in with MEDUSA_ADMIN_EMAIL / MEDUSA_ADMIN_PASSWORD and caches the JWT until shortly before expiry. */
  private async login(): Promise<string> {
    const url = `${this.cfg.backendUrl}/auth/user/emailpass`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.cfg.timeoutMs);
    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: this.requestHeaders(true),
        body: JSON.stringify({ email: this.cfg.adminEmail, password: this.cfg.adminPassword }),
        signal: controller.signal,
        redirect: "manual",
      });
    } catch (error: any) {
      const reason = error?.name === "AbortError" ? `timed out after ${this.cfg.timeoutMs} ms` : (error?.message ?? String(error));
      throw new MedusaError(0, `Cannot reach Medusa login POST /auth/user/emailpass: ${reason}`);
    } finally {
      clearTimeout(timer);
    }
    if (response.status >= 300 && response.status < 400) {
      throw new MedusaError(
        response.status,
        `Medusa login POST /auth/user/emailpass redirected (${response.status}). ` +
          "If this is the production backend behind Cloudflare Access, set CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET in medusa-mcp/.env.",
      );
    }
    const text = await response.text();
    let data: any = undefined;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    if (!response.ok) {
      const message = (data && typeof data === "object" && (data.message || data.error)) || response.statusText || "login failed";
      throw new MedusaError(response.status, `Medusa admin login failed (${response.status}): ${message}`, data);
    }
    if (!data || typeof data.token !== "string" || !data.token) {
      throw new MedusaError(0, "Medusa admin login response did not include a token.");
    }
    const expiry = tokenExpiryMs(data.token);
    // Keep a small safety margin before expiry; if the JWT has no exp, refresh after 15 minutes.
    const expiresAt = expiry ? Math.max(Date.now() + 30_000, expiry - 60_000) : Date.now() + 15 * 60_000;
    this.bearer = { value: data.token, expiresAt };
    return data.token;
  }

  private async authorization(): Promise<string> {
    if (!this.useBearerAuth()) return this.apiKeyHeader;
    if (!this.bearer || Date.now() >= this.bearer.expiresAt) {
      // Fan-out callers (Promise.all tool batches) all hit expiry together;
      // share one login so N concurrent requests don't fire N admin logins
      // and walk into the backend's rate limit.
      this.loginPromise ??= this.login().finally(() => {
        this.loginPromise = undefined;
      });
      return `Bearer ${await this.loginPromise}`;
    }
    return `Bearer ${this.bearer.value}`;
  }

  async request<T = any>(
    method: "GET" | "POST" | "DELETE",
    path: string,
    opts: { query?: Record<string, QueryValue>; body?: unknown } = {},
  ): Promise<T> {
    this.ensureConfigured();
    assertSafeApiPath(path);

    const query = opts.query ? buildQuery(opts.query) : "";
    const url = `${this.cfg.backendUrl}${path}${query ? `?${query}` : ""}`;
    const hasBody = opts.body !== undefined && method !== "GET";
    const body = hasBody ? JSON.stringify(opts.body) : undefined;
    // Only GETs are retried – repeating a write could apply it twice.
    const attempts = method === "GET" ? 3 : 1;
    let authRetried = false;

    for (let attempt = 1; ; attempt++) {
      const authorization = await this.authorization();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.cfg.timeoutMs);
      let response: Response;
      try {
        response = await fetch(url, {
          method,
          headers: this.requestHeaders(hasBody, authorization),
          // GETs carry no body key at all — a meaningless (if tolerated)
          // body: undefined is exactly the shape lint rules flag.
          ...(hasBody ? { body } : {}),
          signal: controller.signal,
          redirect: "manual",
        });
      } catch (error: any) {
        clearTimeout(timer);
        if (attempt < attempts) {
          await sleep(400 * 3 ** (attempt - 1));
          continue;
        }
        const reason = error?.name === "AbortError" ? `timed out after ${this.cfg.timeoutMs} ms` : (error?.message ?? String(error));
        throw new MedusaError(0, `Cannot reach Medusa (${method} ${path}): ${reason}`);
      }
      clearTimeout(timer);

      if (RETRY_STATUS.has(response.status) && attempt < attempts) {
        await response.body?.cancel().catch(() => undefined);
        const retryAfter = Number(response.headers.get("retry-after"));
        await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 5000) : 400 * 3 ** (attempt - 1));
        continue;
      }

      // A 401 from a stale/expired admin JWT is safe to retry once after logging in again.
      if (response.status === 401 && this.useBearerAuth() && !authRetried) {
        await response.body?.cancel().catch(() => undefined);
        this.bearer = undefined;
        authRetried = true;
        attempt -= 1;
        continue;
      }

      // Never follow redirects: production is behind Cloudflare Access and a login
      // redirect to an HTML page would otherwise look like a confusing success/error.
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        throw new MedusaError(
          response.status,
          `Medusa ${response.status} ${method} ${path}: redirected${location ? ` to ${location}` : ""}. ` +
            "If this is the production backend behind Cloudflare Access, set CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET in medusa-mcp/.env.",
        );
      }

      const text = await response.text();
      let data: any;
      if (text) {
        try {
          data = JSON.parse(text);
        } catch {
          data = text;
        }
      }
      if (!response.ok) {
        const message = (data && typeof data === "object" && (data.message || data.error)) || response.statusText || "request failed";
        throw new MedusaError(response.status, `Medusa ${response.status} ${method} ${path}: ${message}`, data);
      }
      return data as T;
    }
  }

  get<T = any>(path: string, query?: Record<string, QueryValue>) {
    return this.request<T>("GET", path, { query });
  }

  post<T = any>(path: string, body?: unknown, query?: Record<string, QueryValue>) {
    this.clearCache();
    return this.request<T>("POST", path, { body: body ?? {}, query });
  }

  delete<T = any>(path: string, body?: unknown) {
    this.clearCache();
    return this.request<T>("DELETE", path, { body });
  }

  /** GET cached briefly for store metadata that rarely changes (regions, locations, channels). Cleared by writes. */
  cachedGet<T = any>(path: string, query?: Record<string, QueryValue>, ttlMs = 60_000): Promise<T> {
    const key = `${path}?${query ? buildQuery(query) : ""}`;
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.value;
    const value = this.get<T>(path, query);
    this.cache.set(key, { at: Date.now(), value });
    value.catch(() => this.cache.delete(key));
    return value;
  }

  /** Invalidates cached GETs after out-of-band writes (e.g. raw requests). */
  clearCache(): void {
    this.cache.clear();
  }

  /** Walks all pages of a list endpoint (capped at maxItems). Used only for GETs. */
  async listAll<T = any>(
    path: string,
    key: string,
    query: Record<string, QueryValue>,
    maxItems = 5000,
  ): Promise<{ items: T[]; truncated: boolean; count: number }> {
    const pageSize = 200;
    const items: T[] = [];
    let offset = 0;
    let count = 0;
    while (true) {
      const res = await this.get<any>(path, { ...query, limit: pageSize, offset });
      const page: T[] = res[key] ?? [];
      count = res.count ?? page.length;
      items.push(...page);
      offset += page.length;
      if (page.length === 0 || offset >= count) break;
      if (items.length >= maxItems) return { items: items.slice(0, maxItems), truncated: true, count };
    }
    return { items, truncated: false, count };
  }
}
