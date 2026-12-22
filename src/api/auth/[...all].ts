import type { APIHandler } from "filesystem-routing/api";

import { auth } from "../../lib/auth";

export const GET: APIHandler = (event) => auth.handler(event.request);
export const POST: APIHandler = (event) => auth.handler(event.request);
export const PUT: APIHandler = (event) => auth.handler(event.request);
export const PATCH: APIHandler = (event) => auth.handler(event.request);
export const DELETE: APIHandler = (event) => auth.handler(event.request);
export const OPTIONS: APIHandler = (event) => auth.handler(event.request);
export const HEAD: APIHandler = (event) => auth.handler(event.request);
