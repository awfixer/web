import { GET } from "@solidjs/web/server-functions";

import { requireStepUpAccount } from "../server/account";
import {
  loadAccountAddresses,
  loadAccountGiftCards,
  loadAccountOrders,
  loadAccountPaymentMethods,
  loadAccountStoreCredit,
  loadAccountSubscriptions,
} from "./medusa";
import type {
  AccountAddressesView,
  AccountGiftCardsView,
  AccountOrdersView,
  AccountPaymentMethodsView,
  AccountStoreCreditView,
  AccountSubscriptionsView,
} from "./account-types";

export const getAccountStoreCredit = GET(
  async (): Promise<AccountStoreCreditView> => {
    "use server";
    return loadAccountStoreCredit(await requireStepUpAccount());
  },
);

export const getAccountOrders = GET(async (): Promise<AccountOrdersView> => {
  "use server";
  return loadAccountOrders(await requireStepUpAccount());
});

export const getAccountSubscriptions = GET(
  async (): Promise<AccountSubscriptionsView> => {
    "use server";
    return loadAccountSubscriptions(await requireStepUpAccount());
  },
);

export const getAccountGiftCards = GET(
  async (): Promise<AccountGiftCardsView> => {
    "use server";
    return loadAccountGiftCards(await requireStepUpAccount());
  },
);

export const getAccountAddresses = GET(
  async (): Promise<AccountAddressesView> => {
    "use server";
    return loadAccountAddresses(await requireStepUpAccount());
  },
);

export const getAccountPaymentMethods = GET(
  async (): Promise<AccountPaymentMethodsView> => {
    "use server";
    return loadAccountPaymentMethods(await requireStepUpAccount());
  },
);
