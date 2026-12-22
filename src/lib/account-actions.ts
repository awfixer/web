import { requireVerifiedAccount } from "../server/account";
import {
  createAccountAddress as createAddress,
  createAccountPaymentMethodSetup,
  deleteAccountAddress as deleteAddress,
  deleteAccountPaymentMethod,
  setDefaultAccountPaymentMethod,
  updateAccountAddress as updateAddress,
} from "./medusa";
import type {
  AccountAddressInput,
  AccountAddressesView,
  AccountPaymentMethodsView,
  AccountPaymentMethodSetupType,
} from "./account-types";

function requireAddressId(addressId: string): string {
  const trimmed = addressId.trim();
  if (!trimmed) throw new Error("Missing address.");
  return trimmed;
}

function requirePaymentMethodId(paymentMethodId: string): string {
  const trimmed = paymentMethodId.trim();
  if (!trimmed) throw new Error("Missing payment method.");
  return trimmed;
}

function requirePaymentMethodSetupType(
  type: AccountPaymentMethodSetupType,
): AccountPaymentMethodSetupType {
  if (type !== "card" && type !== "cashapp") {
    throw new Error("Unsupported payment method.");
  }
  return type;
}

export async function createAccountAddress(
  input: AccountAddressInput,
): Promise<AccountAddressesView> {
  "use server";
  return createAddress(await requireVerifiedAccount(), input);
}

export async function updateAccountAddress(
  addressId: string,
  input: AccountAddressInput,
): Promise<AccountAddressesView> {
  "use server";
  return updateAddress(
    await requireVerifiedAccount(),
    requireAddressId(addressId),
    input,
  );
}

export async function deleteAccountAddress(
  addressId: string,
): Promise<AccountAddressesView> {
  "use server";
  return deleteAddress(
    await requireVerifiedAccount(),
    requireAddressId(addressId),
  );
}

export async function createPaymentMethodSetup(
  type: AccountPaymentMethodSetupType = "card",
): Promise<{
  clientSecret: string;
}> {
  "use server";
  return createAccountPaymentMethodSetup(
    await requireVerifiedAccount(),
    requirePaymentMethodSetupType(type),
  );
}

export async function deleteAccountPaymentMethodAction(
  paymentMethodId: string,
): Promise<AccountPaymentMethodsView> {
  "use server";
  return deleteAccountPaymentMethod(
    await requireVerifiedAccount(),
    requirePaymentMethodId(paymentMethodId),
  );
}

export async function setDefaultAccountPaymentMethodAction(
  paymentMethodId: string,
): Promise<AccountPaymentMethodsView> {
  "use server";
  return setDefaultAccountPaymentMethod(
    await requireVerifiedAccount(),
    requirePaymentMethodId(paymentMethodId),
  );
}
