export type SupportMessageDirection = "user" | "support";
export type SupportMessageSource = "web" | "email";
export type SupportTicketStatus = "open" | "answered";

export interface SupportMessageView {
  id: string;
  direction: SupportMessageDirection;
  source: SupportMessageSource;
  body: string;
  createdAt: string;
}

export interface SupportTicketView {
  id: string;
  ref: string;
  subject: string;
  status: SupportTicketStatus;
  createdAt: string;
  updatedAt: string;
  messages: SupportMessageView[];
}

export interface SupportMutationResult {
  tickets: SupportTicketView[];
  ticketId: string;
  emailed: boolean;
}
