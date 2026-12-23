import {
  configureStoreSearch,
  defineMiddlewares,
  errorHandler,
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http";
import * as Sentry from "@sentry/node";

import {
  recordCount,
  recordDistribution,
  recordLog,
} from "../lib/betterstack";
import { storeAccountMiddlewares } from "./store/account/middlewares";

const originalErrorHandler = errorHandler();

function routeLabel(req: MedusaRequest): string {
  const route = (req as unknown as { route?: { path?: string } }).route;
  if (typeof route?.path === "string" && route.path) {
    return req.baseUrl ? `${req.baseUrl}${route.path}` : route.path;
  }
  return req.path
    .replace(/\/[0-9a-f]{16,}/gi, "/:id")
    .replace(/\/\d+/g, "/:id");
}

function httpTelemetry(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction,
) {
  const startedAt = process.hrtime.bigint();
  res.on("finish", () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    const statusCode = res.statusCode;
    const outcome =
      statusCode >= 500 ? "server_error" : statusCode >= 400 ? "client_error" : "success";
    const attributes = {
      "http.request.method": req.method,
      "http.route": routeLabel(req),
      "http.response.status_code": statusCode,
      outcome,
    };

    recordCount("medusa.http.request.count", 1, attributes);
    recordDistribution(
      "medusa.http.request.duration",
      durationMs,
      attributes,
      "millisecond",
    );
    recordLog(
      statusCode >= 500 ? "error" : "info",
      "HTTP request completed",
      {
        ...attributes,
        "duration_ms": Math.round(durationMs * 100) / 100,
      },
    );
  });
  next();
}

// The product index declares filterable `status` and `sales_channel_ids`, so
// the route narrows it to published products in the key's sales channels.
export default defineMiddlewares({
  routes: [
    {
      matcher: "/store*",
      middlewares: [httpTelemetry],
    },
    {
      matcher: "/admin*",
      middlewares: [httpTelemetry],
    },
    ...storeAccountMiddlewares,
    {
      method: ["POST"],
      matcher: "/store/search",
      middlewares: [
        configureStoreSearch({
          allowed_indexes: {
            product: true,
          },
        }),
      ],
    },
  ],
  // Report only real server faults to Better Stack: MedusaError 4xx from user
  // input (INVALID_DATA, UNAUTHORIZED, NOT_FOUND...) is steady-state noise.
  errorHandler: (
    error: unknown,
    req: MedusaRequest,
    res: MedusaResponse,
    next: MedusaNextFunction,
  ) => {
    const type = (error as { type?: unknown } | null)?.type;
    const isClientFault =
      typeof type === "string" &&
      ["INVALID_DATA", "UNAUTHORIZED", "FORBIDDEN", "NOT_FOUND", "CONFLICT"].includes(type);
    if (!isClientFault) {
      Sentry.captureException(error, {
        tags: { area: "medusa-http" },
        extra: {
          method: req.method,
          path: req.path,
        },
      });
      recordLog("error", "Medusa HTTP error", {
        "http.request.method": req.method,
        "http.route": routeLabel(req),
        "error.type": typeof type === "string" ? type : "unknown",
      });
      recordCount("medusa.http.errors", 1, {
        "http.request.method": req.method,
        "error.type": typeof type === "string" ? type : "unknown",
      });
    }
    originalErrorHandler(error, req, res, next);
  },
});
