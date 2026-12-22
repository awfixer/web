import { requireStepUpAccount } from "../server/account";
import {
  createAccountAddress as createAddress,
  createAccountPaymentMethodSetup,
  deleteAccountAddress as deleteAddress,
  deleteAccountPaymentMethod,
  setDefaultAccountPaymentMethod,
  updateAccountAddress as updateAddress,
} from "./medusa";
import { inputBoolean, inputString, inputText } from "./inputs";
import type {
  AccountAddressInput,
  AccountAddressesView,
  AccountPaymentMethodsView,
  AccountPaymentMethodSetupType,
} from "./account-types";

const MAX_ADDRESS_FIELD = 300;

function nullableText(value: unknown): string | null {
  const text = inputText(value, MAX_ADDRESS_FIELD);
  return text ? text : null;
}

/**
 * Coerce a remotely-callable address payload into the typed input: malformed
 * values become empty strings (→ the usual "required field" validation) and
 * every free-text field is length-capped before it reaches Medusa.
 */
function addressInputFrom(value: unknown): AccountAddressInput {
  const raw =
    typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : {};
  return {
    label: nullableText(raw.label),
    firstName: nullableText(raw.firstName),
    lastName: nullableText(raw.lastName),
    company: nullableText(raw.company),
    line1: inputText(raw.line1, MAX_ADDRESS_FIELD),
    line2: nullableText(raw.line2),
    city: inputText(raw.city, MAX_ADDRESS_FIELD),
    province: nullableText(raw.province),
    postalCode: nullableText(raw.postalCode),
    countryCode: inputText(raw.countryCode, 8),
    phone: nullableText(raw.phone),
    isDefaultShipping: inputBoolean(raw.isDefaultShipping),
    isDefaultBilling: inputBoolean(raw.isDefaultBilling),
  };
}

function requireAddressId(addressId: unknown): string {
  const trimmed = inputString(addressId).trim();
  if (!trimmed) throw new Error("Missing address.");
  return trimmed;
}

function requirePaymentMethodId(paymentMethodId: unknown): string {
  const trimmed = inputString(paymentMethodId).trim();
  if (!trimmed) throw new Error("Missing payment method.");
  return trimmed;
}

function requirePaymentMethodSetupType(
  type: unknown,
): AccountPaymentMethodSetupType {
  if (type !== "card" && type !== "cashapp") {
    throw new Error("Unsupported payment method.");
  }
  return type;
}

export async function createAccountAddress(
  input: unknown,
): Promise<AccountAddressesView> {
  "use server";
  return createAddress(await requireStepUpAccount(), addressInputFrom(input));
}

export async function updateAccountAddress(
  addressId: unknown,
  input: unknown,
): Promise<AccountAddressesView> {
  "use server";
  return updateAddress(
    await requireStepUpAccount(),
    requireAddressId(addressId),
    addressInputFrom(input),
  );
}

export async function deleteAccountAddress(
  addressId: unknown,
): Promise<AccountAddressesView> {
  "use server";
  return deleteAddress(
    await requireStepUpAccount(),
    requireAddressId(addressId),
  );
}

export async function createPaymentMethodSetup(
  type: unknown = "card",
): Promise<{
  clientSecret: string;
}> {
  "use server";
  return createAccountPaymentMethodSetup(
    await requireStepUpAccount(),
    requirePaymentMethodSetupType(type),
  );
}

export async function deleteAccountPaymentMethodAction(
  paymentMethodId: unknown,
): Promise<AccountPaymentMethodsView> {
  "use server";
  return deleteAccountPaymentMethod(
    await requireStepUpAccount(),
    requirePaymentMethodId(paymentMethodId),
  );
}

export async function setDefaultAccountPaymentMethodAction(
  paymentMethodId: unknown,
): Promise<AccountPaymentMethodsView> {
  "use server";
  return setDefaultAccountPaymentMethod(
    await requireStepUpAccount(),
    requirePaymentMethodId(paymentMethodId),
  );
}
