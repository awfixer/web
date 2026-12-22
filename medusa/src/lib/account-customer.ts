import type { MedusaContainer } from "@medusajs/framework/types";
import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils";

export interface AccountAddressRow {
  is_default_billing?: boolean | null;
  company?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  phone?: string | null;
  address_1?: string | null;
  address_2?: string | null;
  city?: string | null;
  country_code?: string | null;
  postal_code?: string | null;
  province?: string | null;
}

export interface AccountHolderRow {
  id: string;
  provider_id: string;
  external_id: string;
  email?: string | null;
  data?: Record<string, unknown> | null;
}

export interface AccountCustomerRow {
  id: string;
  email?: string | null;
  company_name?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  phone?: string | null;
  addresses?: AccountAddressRow[] | null;
  account_holders?: AccountHolderRow[] | null;
}

export async function getAccountCustomer(
  container: MedusaContainer,
  customerId: string,
  email?: string,
): Promise<AccountCustomerRow> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  const { data } = await query.graph({
    entity: "customer",
    fields: [
      "id",
      "email",
      "company_name",
      "first_name",
      "last_name",
      "phone",
      "addresses.*",
      "account_holders.*",
    ],
    filters: { id: customerId },
  });
  const customer = (data as AccountCustomerRow[] | undefined)?.[0];
  if (!customer) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "Customer account was not found.",
    );
  }
  const normalizedEmail = email?.trim().toLowerCase();
  if (
    !normalizedEmail ||
    !customer.email ||
    customer.email.trim().toLowerCase() !== normalizedEmail
  ) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "Customer account does not match this email.",
    );
  }
  return customer;
}
