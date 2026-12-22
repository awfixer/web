import type { MedusaContainer } from "@medusajs/framework/types";
import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils";

export interface CustomerAddressRow {
  id: string;
  address_name?: string | null;
  is_default_shipping?: boolean | null;
  is_default_billing?: boolean | null;
  company?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  address_1?: string | null;
  address_2?: string | null;
  city?: string | null;
  country_code?: string | null;
  province?: string | null;
  postal_code?: string | null;
  phone?: string | null;
}

interface CustomerWithAddressesRow {
  id: string;
  addresses?: CustomerAddressRow[] | null;
}

const ADDRESS_FIELDS = [
  "id",
  "addresses.id",
  "addresses.address_name",
  "addresses.is_default_shipping",
  "addresses.is_default_billing",
  "addresses.company",
  "addresses.first_name",
  "addresses.last_name",
  "addresses.address_1",
  "addresses.address_2",
  "addresses.city",
  "addresses.country_code",
  "addresses.province",
  "addresses.postal_code",
  "addresses.phone",
];

export async function loadAddressesForCustomerIds(
  container: MedusaContainer,
  customerIds: string[],
): Promise<CustomerAddressRow[]> {
  if (!customerIds.length) return [];

  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  const { data } = await query.graph({
    entity: "customer",
    fields: ADDRESS_FIELDS,
    filters: { id: customerIds },
    pagination: { take: customerIds.length },
  });

  const seen = new Set<string>();
  const addresses: CustomerAddressRow[] = [];
  for (const customer of (data as CustomerWithAddressesRow[] | undefined) ??
    []) {
    for (const address of customer.addresses ?? []) {
      if (!address?.id || seen.has(address.id)) continue;
      seen.add(address.id);
      addresses.push({
        id: address.id,
        address_name: address.address_name ?? null,
        first_name: address.first_name ?? null,
        last_name: address.last_name ?? null,
        company: address.company ?? null,
        address_1: address.address_1 ?? null,
        address_2: address.address_2 ?? null,
        city: address.city ?? null,
        province: address.province ?? null,
        postal_code: address.postal_code ?? null,
        country_code: address.country_code ?? null,
        phone: address.phone ?? null,
        is_default_shipping: Boolean(address.is_default_shipping),
        is_default_billing: Boolean(address.is_default_billing),
      });
    }
  }
  return addresses;
}

export async function assertAddressOwnedByCustomer(
  container: MedusaContainer,
  customerId: string,
  addressId: string,
): Promise<void> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  const { data } = await query.graph({
    entity: "customer_address",
    fields: ["id", "customer_id"],
    filters: { id: addressId, customer_id: customerId },
  });
  if (!(data as Array<{ id: string }> | undefined)?.length) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "Address was not found on this account.",
    );
  }
}
