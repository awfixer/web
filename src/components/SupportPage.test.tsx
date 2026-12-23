import { fireEvent, render } from "@solidjs/testing-library";
import { QueryClientProvider } from "@tanstack/solid-query";
import { flush } from "solid-js";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { createQueryClient, supportTicketsQuery } from "../lib/queries";
import type {
  SupportMutationResult,
  SupportTicketView,
} from "../lib/support-types";
import { expectNoAxeViolations } from "../test/a11y";
import { TestRouter, createTestRouter } from "../test/router";
import SupportPage from "./SupportPage";

const supportMocks = vi.hoisted(() => ({
  createSupportTicket: vi.fn(),
  replyToSupportTicket: vi.fn(),
}));

vi.mock("../lib/support", () => supportMocks);
vi.mock("../lib/betterstack-client", () => ({ captureException: vi.fn() }));

const baseTicket: SupportTicketView = {
  id: "ticket_1",
  ref: "ACW-12345678",
  subject: "Can't sign in",
  status: "open",
  createdAt: "2026-12-22T10:00:00.000Z",
  updatedAt: "2026-12-22T10:00:00.000Z",
  messages: [
    {
      id: "message_1",
      direction: "user",
      source: "web",
      body: "I get an error after entering my password.",
      createdAt: "2026-12-22T10:00:00.000Z",
    },
  ],
};

const answeredTicket: SupportTicketView = {
  ...baseTicket,
  status: "answered",
  updatedAt: "2026-12-22T11:00:00.000Z",
  messages: [
    ...baseTicket.messages,
    {
      id: "message_2",
      direction: "support",
      source: "email",
      body: "Try the passkey button instead.",
      createdAt: "2026-12-22T11:00:00.000Z",
    },
  ],
};

function renderPage(tickets: SupportTicketView[] = []) {
  const queryClient = createQueryClient();
  queryClient.setQueryData(supportTicketsQuery().queryKey, tickets);
  const router = createTestRouter("/support");
  return render(() => (
    <QueryClientProvider client={queryClient}>
      <TestRouter router={router}>
        <SupportPage />
      </TestRouter>
    </QueryClientProvider>
  ));
}

beforeEach(() => {
  vi.clearAllMocks();
  supportMocks.createSupportTicket.mockResolvedValue({
    tickets: [baseTicket],
    ticketId: baseTicket.id,
    emailed: true,
  } satisfies SupportMutationResult);
  supportMocks.replyToSupportTicket.mockResolvedValue({
    tickets: [answeredTicket],
    ticketId: answeredTicket.id,
    emailed: true,
  } satisfies SupportMutationResult);
});

describe("<SupportPage />", () => {
  test("shows the empty state when there are no tickets", async () => {
    const { findByText, getByRole } = renderPage([]);
    expect(
      getByRole("heading", { level: 1, name: "Support" }),
    ).toBeInTheDocument();
    expect(await findByText("No tickets yet.")).toBeInTheDocument();
  });

  test("renders tickets, messages, and support responses", async () => {
    const { findByText, getByText } = renderPage([answeredTicket]);
    expect(await findByText("Can't sign in")).toBeInTheDocument();
    expect(getByText("ACW-12345678")).toBeInTheDocument();
    expect(getByText("Answered")).toBeInTheDocument();
    expect(
      getByText("I get an error after entering my password."),
    ).toBeInTheDocument();
    expect(getByText("Try the passkey button instead.")).toBeInTheDocument();
    expect(getByText("acw")).toBeInTheDocument();
  });

  test("opens a new ticket and clears the form", async () => {
    const { findByText, getByLabelText, getByRole } = renderPage([]);
    await findByText("No tickets yet.");

    const subject = getByLabelText("Subject") as HTMLInputElement;
    const message = getByLabelText("Message") as HTMLTextAreaElement;
    fireEvent.input(subject, { target: { value: "Can't sign in" } });
    fireEvent.input(message, {
      target: { value: "I get an error after entering my password." },
    });
    fireEvent.click(getByRole("button", { name: "Open ticket" }));
    flush();

    await vi.waitFor(() => {
      expect(supportMocks.createSupportTicket).toHaveBeenCalledWith({
        subject: "Can't sign in",
        message: "I get an error after entering my password.",
      });
      expect(getByRole("status")).toHaveTextContent(
        "Ticket ACW-12345678 opened. Replies arrive here.",
      );
    });
    expect(subject.value).toBe("");
    expect(message.value).toBe("");
  });

  test("sends a reply on a ticket", async () => {
    const { findByText, getByLabelText, getByRole } = renderPage([baseTicket]);
    await findByText("Can't sign in");

    const reply = getByLabelText("Reply to ACW-12345678") as HTMLTextAreaElement;
    fireEvent.input(reply, { target: { value: "Any update?" } });
    fireEvent.click(getByRole("button", { name: "Send reply" }));
    flush();

    await vi.waitFor(() => {
      expect(supportMocks.replyToSupportTicket).toHaveBeenCalledWith({
        ticketId: "ticket_1",
        message: "Any update?",
      });
      expect(getByRole("status")).toHaveTextContent("Reply sent.");
    });
    expect(reply.value).toBe("");
    expect(await findByText("Try the passkey button instead.")).toBeInTheDocument();
  });

  test("shows a warning when the ticket is saved but email notification fails", async () => {
    supportMocks.createSupportTicket.mockResolvedValue({
      tickets: [baseTicket],
      ticketId: baseTicket.id,
      emailed: false,
    } satisfies SupportMutationResult);
    const { findByText, getByLabelText, getByRole } = renderPage([]);
    await findByText("No tickets yet.");

    fireEvent.input(getByLabelText("Subject"), {
      target: { value: "Can't sign in" },
    });
    fireEvent.input(getByLabelText("Message"), {
      target: { value: "Help" },
    });
    fireEvent.click(getByRole("button", { name: "Open ticket" }));
    flush();

    await vi.waitFor(() => {
      expect(getByRole("alert")).toHaveTextContent(
        "Ticket saved, but the email notification could not be sent.",
      );
    });
  });

  test("passes component-level axe checks with tickets rendered", async () => {
    const { container, findByText } = renderPage([answeredTicket]);
    await findByText("Can't sign in");
    await expectNoAxeViolations(container);
  });
});
