declare module "@reorderjs/reorder/workflows" {
  type WorkflowRunner = (container: unknown) => {
    run(input: { input: Record<string, unknown>; container?: unknown }): Promise<{
      result: any;
    }>;
  };

  export const createSubscriptionFromCartWorkflow: WorkflowRunner;
  export const cancelSubscriptionWorkflow: WorkflowRunner;
  export const pauseSubscriptionWorkflow: WorkflowRunner;
  export const resumeSubscriptionWorkflow: WorkflowRunner;
  export const updateSubscriptionPaymentMethodWorkflow: WorkflowRunner;
  export const runDunningRetryWorkflow: WorkflowRunner;
  export const createOrUpsertPlanOfferWorkflow: WorkflowRunner;
  export const forceRenewalCycleWorkflow: WorkflowRunner;
}
