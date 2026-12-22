import { GET } from "@solidjs/web/server-functions";

import { readAccount } from "../server/account";

export const getAccount = GET(async () => {
  "use server";
  return readAccount();
});
