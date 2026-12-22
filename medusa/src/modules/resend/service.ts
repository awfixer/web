import {
  AbstractNotificationProviderService,
  MedusaError,
} from "@medusajs/framework/utils";
import type {
  Logger,
  ProviderSendNotificationDTO,
  ProviderSendNotificationResultsDTO,
} from "@medusajs/framework/types";

type ResendOptions = {
  apiKey: string;
  from: string;
  replyTo?: string;
  channels?: string[];
};

type InjectedDependencies = {
  logger: Logger;
};

interface OrderItemLike {
  title?: string | null;
  product_title?: string | null;
  variant_title?: string | null;
  subtitle?: string | null;
  quantity?: number | null;
  total?: number | string | null;
  unit_price?: number | string | null;
}

interface OrderLike {
  id?: string;
  display_id?: number | string | null;
  email?: string | null;
  currency_code?: string | null;
  total?: number | string | null;
  subtotal?: number | string | null;
  shipping_total?: number | string | null;
  tax_total?: number | string | null;
  discount_total?: number | string | null;
  items?: OrderItemLike[] | null;
  shipping_address?: {
    first_name?: string | null;
    last_name?: string | null;
    address_1?: string | null;
    address_2?: string | null;
    city?: string | null;
    province?: string | null;
    postal_code?: string | null;
    country_code?: string | null;
  } | null;
}

interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

interface StoreCreditNoticeCustomer {
  first_name?: string | null;
  last_name?: string | null;
}

interface StoreCreditNoticeAccount {
  currency_code?: string | null;
  balance?: number | string | null;
}

interface StoreCreditNoticeTransaction {
  amount?: number | string | null;
  note?: string | null;
  created_at?: string | null;
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatMoney(value: unknown, currencyCode: string): string {
  const amount =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number.parseFloat(value)
        : NaN;
  if (!Number.isFinite(amount)) return "—";
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currencyCode.toUpperCase(),
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currencyCode.toUpperCase()}`;
  }
}

function emailShell(options: {
  title: string;
  heading: string;
  intro: string;
  content: string;
  note: string;
}): string {
  const title = escapeHtml(options.title);
  const heading = escapeHtml(options.heading);
  const intro = escapeHtml(options.intro);
  const note = escapeHtml(options.note);

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title}</title>
  </head>
  <body style="margin:0;padding:0;background:#000;color:#fff;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#000;">
      <tr>
        <td align="center" style="padding:40px 20px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:540px;border:1px solid #ffffff33;border-radius:12px;background:#080808;">
            <tr>
              <td style="padding:34px 32px;">
                <p style="margin:0 0 28px;font-size:13px;letter-spacing:0.12em;color:#8a8a8a;">ACW</p>
                <h1 style="margin:0 0 16px;font-size:24px;line-height:1.15;font-weight:700;color:#fff;">${heading}</h1>
                <p style="margin:0 0 24px;font-family:Georgia,'Times New Roman',serif;font-size:16px;line-height:1.5;color:#c8c8c8;">${intro}</p>
                ${options.content}
                <p style="margin:24px 0 0;font-size:12px;line-height:1.5;color:#8a8a8a;">${note}</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function renderOrderPlaced(data: Record<string, unknown> | null): RenderedEmail | null {
  const order = data?.order as OrderLike | undefined;
  if (!order) return null;

  const currency = order.currency_code || "usd";
  const orderNumber = order.display_id ?? order.id ?? "";
  const items = Array.isArray(order.items) ? order.items : [];
  const itemRows = items
    .map((item) => {
      const title =
        item.product_title || item.title || item.subtitle || "Item";
      const variant = item.variant_title ? ` — ${item.variant_title}` : "";
      const quantity = item.quantity ?? 1;
      const total = formatMoney(
        item.total ?? item.unit_price ?? 0,
        currency,
      );
      return `<tr>
        <td style="padding:10px 0;border-top:1px solid #ffffff22;color:#fff;font-size:13px;">${escapeHtml(title)}${escapeHtml(variant)} × ${escapeHtml(quantity)}</td>
        <td align="right" style="padding:10px 0;border-top:1px solid #ffffff22;color:#c8c8c8;font-size:13px;white-space:nowrap;">${escapeHtml(total)}</td>
      </tr>`;
    })
    .join("");

  const totalRow = (label: string, value: unknown) =>
    `<tr>
      <td style="padding:4px 0;color:#8a8a8a;font-size:12px;">${escapeHtml(label)}</td>
      <td align="right" style="padding:4px 0;color:#c8c8c8;font-size:12px;">${escapeHtml(formatMoney(value, currency))}</td>
    </tr>`;

  const content = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
      ${itemRows}
    </table>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:20px;">
      ${order.subtotal != null ? totalRow("Subtotal", order.subtotal) : ""}
      ${order.shipping_total != null ? totalRow("Shipping", order.shipping_total) : ""}
      ${order.tax_total != null ? totalRow("Tax", order.tax_total) : ""}
      ${order.discount_total != null && Number(order.discount_total) !== 0 ? totalRow("Discount", order.discount_total) : ""}
      <tr>
        <td style="padding:10px 0 0;border-top:1px solid #ffffff33;color:#fff;font-size:13px;font-weight:700;">Total</td>
        <td align="right" style="padding:10px 0 0;border-top:1px solid #ffffff33;color:#fff;font-size:13px;font-weight:700;">${escapeHtml(formatMoney(order.total ?? order.subtotal ?? 0, currency))}</td>
      </tr>
    </table>`;

  const subject = orderNumber
    ? `Your acw order #${orderNumber}`
    : "Your acw order";
  const html = emailShell({
    title: subject,
    heading: "Order confirmed",
    intro: `Thanks for your order. We're getting it ready and will keep you posted when it ships.`,
    content,
    note: "Questions about your order? Reply to this email or reach out at x.com/awfixer.",
  });
  const textLines = [
    "Order confirmed",
    "",
    "Thanks for your order.",
    "",
    ...items.map((item) => {
      const title =
        item.product_title || item.title || item.subtitle || "Item";
      const variant = item.variant_title ? ` — ${item.variant_title}` : "";
      const quantity = item.quantity ?? 1;
      const total = formatMoney(item.total ?? item.unit_price ?? 0, currency);
      return `${title}${variant} × ${quantity}: ${total}`;
    }),
    "",
    `Total: ${formatMoney(order.total ?? order.subtotal ?? 0, currency)}`,
  ];

  return { subject, html, text: textLines.join("\n") };
}

function renderStoreCreditNotice(
  data: Record<string, unknown> | null,
): RenderedEmail | null {
  const customer = (data?.customer as StoreCreditNoticeCustomer | undefined) ?? {};
  const account = (data?.account as StoreCreditNoticeAccount | undefined) ?? {};
  const transaction =
    (data?.transaction as StoreCreditNoticeTransaction | undefined) ?? {};
  if (account.balance === undefined && transaction.amount === undefined) {
    return null;
  }

  const currency = account.currency_code || "usd";
  const amount = formatMoney(transaction.amount ?? 0, currency);
  const balance = formatMoney(account.balance ?? 0, currency);
  const name = customer.first_name?.trim() || "there";
  const note = transaction.note?.trim();
  const accountUrl =
    typeof data?.account_url === "string" && data.account_url
      ? data.account_url
      : "https://acw.rest/account";

  const content = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px;border:1px solid #ffffff33;">
      <tr>
        <td style="padding:16px 18px;border-bottom:1px solid #ffffff22;color:#8a8a8a;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;">Store credit added</td>
        <td align="right" style="padding:16px 18px;border-bottom:1px solid #ffffff22;color:#fff;font-size:16px;font-weight:700;white-space:nowrap;">+${escapeHtml(amount)}</td>
      </tr>
      <tr>
        <td style="padding:16px 18px;color:#8a8a8a;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;">Current balance</td>
        <td align="right" style="padding:16px 18px;color:#fff;font-size:16px;font-weight:700;white-space:nowrap;">${escapeHtml(balance)}</td>
      </tr>
    </table>
    ${
      note
        ? `<p style="margin:0 0 24px;font-size:13px;line-height:1.5;color:#c8c8c8;">Note: ${escapeHtml(note)}</p>`
        : ""
    }
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px;">
      <tr>
        <td style="border-radius:8px;background:#fff;">
          <a href="${escapeHtml(accountUrl)}" style="display:inline-block;padding:14px 22px;color:#000;font-size:14px;font-weight:700;text-decoration:none;letter-spacing:0.04em;">VIEW YOUR ACCOUNT</a>
        </td>
      </tr>
    </table>`;

  const subject = `${amount} in acw store credit added`;
  const html = emailShell({
    title: subject,
    heading: "Store credit added",
    intro: note
      ? `Hi ${name}, we added ${amount} in store credit to your acw account. Note: ${note}`
      : `Hi ${name}, we added ${amount} in store credit to your acw account.`,
    content,
    note: "You can see your balance and activity in your account. Questions? Reply to this email.",
  });
  const text = [
    "Store credit added",
    "",
    note
      ? `Hi ${name}, we added ${amount} in store credit to your acw account. Note: ${note}`
      : `Hi ${name}, we added ${amount} in store credit to your acw account.`,
    "",
    `Added: +${amount}`,
    `Current balance: ${balance}`,
    "",
    `View your account: ${accountUrl}`,
    "",
    "You can see your balance and activity in your account. Questions? Reply to this email.",
  ].join("\n");

  return { subject, html, text };
}

class ResendNotificationProviderService extends AbstractNotificationProviderService {
  static identifier = "notification-resend";

  private readonly options_: ResendOptions;
  private readonly logger_: Logger;

  constructor({ logger }: InjectedDependencies, options: ResendOptions) {
    super();
    this.logger_ = logger;
    this.options_ = options;
  }

  static validateOptions(options: Record<string, unknown>) {
    if (!options.apiKey) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Option `apiKey` is required in the Resend provider's options.",
      );
    }
    if (!options.from) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Option `from` is required in the Resend provider's options.",
      );
    }
  }

  private render(
    notification: ProviderSendNotificationDTO,
  ): RenderedEmail | null {
    switch (notification.template) {
      case "order-placed":
        return renderOrderPlaced(notification.data ?? null);
      case "store-credit-notice":
        return renderStoreCreditNotice(notification.data ?? null);
      default:
        return null;
    }
  }

  async send(
    notification: ProviderSendNotificationDTO,
  ): Promise<ProviderSendNotificationResultsDTO> {
    const rendered = this.render(notification);
    if (!rendered) {
      this.logger_.error(
        `Resend provider has no template for "${notification.template}".`,
      );
      return {};
    }

    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.options_.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: this.options_.from,
        to: [notification.to],
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        ...(this.options_.replyTo
          ? { reply_to: [this.options_.replyTo] }
          : {}),
      }),
      signal: AbortSignal.timeout(15_000),
    });

    const payload = (await response.json().catch(() => null)) as
      | { id?: string; message?: string; error?: { message?: string } }
      | null;

    if (!response.ok || !payload?.id) {
      const message =
        payload?.error?.message ||
        payload?.message ||
        `Resend responded with HTTP ${response.status}`;
      this.logger_.error(
        `Resend failed to send "${notification.template}" notification: ${message}`,
      );
      throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, message);
    }

    return { id: payload.id };
  }
}

export default ResendNotificationProviderService;
