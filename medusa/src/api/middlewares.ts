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
  // Report every HTTP error that reaches Medusa's error handler to Sentry,
  // then run Medusa's default handler so responses stay unchanged.
  errorHandler: (
    error: unknown,
    req: MedusaRequest,
    res: MedusaResponse,
    next: MedusaNextFunction,
  ) => {
    Sentry.captureException(error, {
      tags: { area: "medusa-http" },
      extra: {
        method: req.method,
        path: req.path,
      },
    });
    originalErrorHandler(error, req, res, next);
  },
});
