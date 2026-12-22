import { defineWidgetConfig } from "@medusajs/admin-sdk";
import { Button, Container, Heading, Text, toast } from "@medusajs/ui";
import { useMutation } from "@tanstack/react-query";
import { useParams } from "react-router-dom";

import { sdk } from "../lib/sdk";

interface NotifyResponse {
  sent: boolean;
  email?: string | null;
}

const StoreCreditNoticeWidget = () => {
  const { id } = useParams();
  const notify = useMutation({
    mutationFn: () =>
      sdk.client.fetch<NotifyResponse>(
        `/admin/store-credit-accounts/${id}/notify`,
        { method: "POST", body: {} },
      ),
    onSuccess: (result) => {
      toast.success(
        result.email
          ? `Store credit notice sent to ${result.email}.`
          : "Store credit notice sent.",
      );
    },
    onError: (error: Error) => {
      toast.error(error.message || "Could not send the store credit notice.");
    },
  });

  if (!id) return null;

  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">Store credit notice</Heading>
      </div>
      <div className="flex flex-col items-start gap-3 px-6 py-4">
        <Text size="small" className="text-ui-fg-subtle">
          New credits are emailed automatically. You can send the latest credit
          notice again here.
        </Text>
        <Button
          variant="secondary"
          size="small"
          onClick={() => notify.mutate()}
          isLoading={notify.isPending}
        >
          Email credit notice
        </Button>
      </div>
    </Container>
  );
};

export const config = defineWidgetConfig({
  zone: "store_credit_account.details.side.after",
});

export default StoreCreditNoticeWidget;
