import {
  SubscriberArgs,
  type SubscriberConfig,
} from "@medusajs/medusa"
import { getOrderByIdWorkflow } from "../workflows/order/get-order-by-id"
import { runAutomationWorkflow } from "../workflows/mpn-automation/run-automation"
import { TriggerType } from "../utils/types"

const eventName = "order.placed"

export default async function automationOrderPlacedHandler({
  event: {
    data: { id },
  },
  container,
}: SubscriberArgs<{ id: string }>) {
  if (!id) {
    return
  }

  const {
    result: { order },
  } = await getOrderByIdWorkflow(container).run({
    input: {
      order_id: id,
    },
  })

  if (!order) {
    return
  }

  await runAutomationWorkflow(container).run({
    input: {
      eventName,
      eventType: TriggerType.EVENT,
      triggerKey: `order-${id}`,
      context: {
        order,
      },
      contextType: "order",
    },
  })
}

export const config: SubscriberConfig = {
  event: eventName,
}
