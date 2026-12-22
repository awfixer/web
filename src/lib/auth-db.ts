import "server-only";

import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";

import { env } from "virtual:solid-env/server";
import * as authSchema from "./auth-schema";

export const authDb = drizzle(neon(env.DATABASE_URL), { schema: authSchema });
