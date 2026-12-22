import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";

import { sendStoreCreditNoticeWorkflow } from "../../../../../workflows/send-store-credit-notice";

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const body = (req.body ?? {}) as { transaction_id?: unknown };
  const transactionId =
    typeof body.transaction_id === "string" && body.transaction_id.trim()
      ? body.transaction_id.trim()
      : undefined;

  const { result } = await sendStoreCreditNoticeWorkflow(req.scope).run({
    input: {
      account_id: req.params.id,
      ...(transactionId ? { transaction_id: transactionId } : {}),
    },
  });

  const notice = (result as { notice?: { email?: string } })?.notice;
  res.json({ sent: true, email: notice?.email ?? null });
}
