import type { APIHandler } from "filesystem-routing/api";

import { handleResendWebhook } from "../../server/support-inbound";

// Resend signs inbound webhook deliveries with Svix headers; the handler
// verifies the raw body before fetching the received message content.
export const POST: APIHandler = (event) => handleResendWebhook(event.request);
