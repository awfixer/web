import { MedusaError } from "@medusajs/framework/utils";
import { z } from "@medusajs/framework/zod";

const nullableText = (max: number) =>
  z.string().trim().max(max).nullable().optional();

export const CustomerIdSchema = z.object({
  customerId: z.string().trim().min(1, "Missing customer."),
});

export const PaymentMethodActionSchema = CustomerIdSchema.extend({
  payment_method_id: z
    .string()
    .trim()
    .min(1, "Choose a payment method."),
});

export const PaymentMethodSetupSchema = CustomerIdSchema.extend({
  payment_method_type: z.enum(["card", "cashapp"]).default("card"),
});

export const SubscriptionPlanSchema = z.enum(["base", "pro", "max"]);
export const SubscriptionFundingSchema = z.enum(["store_credit", "card"]);

export const SubscriptionCheckoutSchema = CustomerIdSchema.extend({
  plan: SubscriptionPlanSchema,
  funding: SubscriptionFundingSchema.default("store_credit"),
  payment_method_id: z.string().trim().min(1).nullable().optional(),
});

export const SubscriptionPlanChangeSchema = CustomerIdSchema.extend({
  plan: SubscriptionPlanSchema,
  funding: SubscriptionFundingSchema.default("store_credit"),
  payment_method_id: z.string().trim().min(1).nullable().optional(),
});

export const SubscriptionFundingChangeSchema = CustomerIdSchema.extend({
  funding: SubscriptionFundingSchema,
  payment_method_id: z.string().trim().min(1).nullable().optional(),
});

export const AddressFieldsSchema = z.object({
  address_name: nullableText(120),
  first_name: z.string().trim().min(1, "First name is required.").max(120),
  last_name: z.string().trim().min(1, "Last name is required.").max(120),
  company: nullableText(160),
  address_1: z.string().trim().min(1, "Address line 1 is required.").max(200),
  address_2: nullableText(200),
  city: z.string().trim().min(1, "City is required.").max(120),
  province: nullableText(120),
  postal_code: nullableText(40),
  country_code: z
    .string()
    .trim()
    .length(2, "Use a two-letter country code.")
    .transform((value) => value.toLowerCase()),
  phone: nullableText(60),
  is_default_shipping: z.boolean().optional().default(false),
  is_default_billing: z.boolean().optional().default(false),
});

export const AddressActionSchema = AddressFieldsSchema.extend({
  address_id: z.string().trim().min(1, "Missing address."),
});

export const AddressDeleteSchema = z.object({
  address_id: z.string().trim().min(1, "Missing address."),
});

function issuesMessage(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Invalid input.";
}

export function parseAccountSchema<T>(
  schema: z.ZodType<T>,
  input: unknown,
): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      issuesMessage(result.error),
    );
  }
  return result.data;
}
