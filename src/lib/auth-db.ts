import "server-only";

import { drizzle } from "drizzle-orm/neon-http";

import { createNeonClient } from "../server/neon";
import * as authSchema from "./auth-schema";

export const authDb = drizzle(createNeonClient(), { schema: authSchema });
