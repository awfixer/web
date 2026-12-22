import { apiKeyClient } from "@better-auth/api-key/client";
import { dashClient } from "@better-auth/infra/client";
import { passkeyClient } from "@better-auth/passkey/client";
import { createAuthClient } from "better-auth/client";
import {
  adminClient,
  deviceAuthorizationClient,
  jwtClient,
  lastLoginMethodClient,
  oneTimeTokenClient,
} from "better-auth/client/plugins";

export const authClient = createAuthClient({
  plugins: [
    dashClient(),
    passkeyClient(),
    adminClient(),
    apiKeyClient(),
    deviceAuthorizationClient(),
    jwtClient(),
    lastLoginMethodClient(),
    oneTimeTokenClient(),
  ],
});
