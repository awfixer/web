import {
  configureStoreSearch,
  defineMiddlewares,
  errorHandler,
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http";
import * as Sentry from "@sentry/node";

import { storeAccountMiddlewares } from "./store/account/middlewares";

const originalErrorHandler = errorHandler();

// The product index declares filterable `status` and `sales_channel_ids`, so
// the route narrows it to published products in the key's sales channels.
export default defineMiddlewares({
  routes: [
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
  // Report only real server faults to Sentry: MedusaError 4xx from user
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
    }
    originalErrorHandler(error, req, res, next);
  },
});
