import { For, Loading, Show, createMemo, createSignal } from "solid-js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query";

import { supportTicketsQuery } from "../lib/queries";
import { captureException } from "../lib/sentry-client";
import {
  createSupportTicket,
  replyToSupportTicket,
} from "../lib/support";
import {
  SUPPORT_MESSAGE_MAX,
  SUPPORT_SUBJECT_MAX,
} from "../lib/support-email";
import type {
  SupportMutationResult,
  SupportTicketView,
} from "../lib/support-types";
import RouteStyles from "../lib/route-styles";
import supportCss from "../styles/support.css?raw";

function errorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return error instanceof Error ? error.message : fallback;
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function ticketStatusLabel(ticket: SupportTicketView): string {
  return ticket.status === "answered" ? "Answered" : "Open";
}

function TicketCard(props: { ticket: SupportTicketView }) {
  const queryClient = useQueryClient();
  let form: HTMLFormElement | undefined;
  const [notice, setNotice] = createSignal<string | null>(null);
  const [warning, setWarning] = createSignal<string | null>(null);

  const reply = useMutation(() => ({
    mutationFn: (input: { ticketId: string; message: string }) =>
      replyToSupportTicket(input),
    onSuccess: (result: SupportMutationResult) => {
      queryClient.setQueryData(supportTicketsQuery().queryKey, result.tickets);
      form?.reset();
      setNotice("Reply sent. Responses from acw appear in this thread.");
      setWarning(
        result.emailed
          ? null
          : "Reply saved, but the email notification could not be sent. It is still on the ticket.",
      );
    },
    onError: (error) => {
      captureException(error, {
        tags: { area: "support", operation: "reply" },
      });
    },
  }));

  const replyError = createMemo(() =>
    reply.error
      ? errorMessage(reply.error, "Could not send the reply. Try again.")
      : null,
  );
  const hasSupportReply = () =>
    props.ticket.messages.some((message) => message.direction === "support");

  function handleReply(event: SubmitEvent) {
    event.preventDefault();
    if (reply.isPending) return;
    setNotice(null);
    setWarning(null);
    const data = new FormData(event.currentTarget as HTMLFormElement);
    reply.mutate({
      ticketId: props.ticket.id,
      message: String(data.get("message") ?? ""),
    });
  }

  return (
    <article
      class="support-ticket"
      id={`ticket-${props.ticket.id}`}
      aria-labelledby={`ticket-${props.ticket.id}-title`}
    >
      <header class="support-ticket-head">
        <div class="support-ticket-meta">
          <span class="support-ticket-ref">{props.ticket.ref}</span>
          <span
            class={[
              "account-badge",
              "caps",
              { "is-verified": props.ticket.status === "answered" },
            ]}
          >
            {ticketStatusLabel(props.ticket)}
          </span>
        </div>
        <h3
          class="support-ticket-title"
          id={`ticket-${props.ticket.id}-title`}
        >
          {props.ticket.subject}
        </h3>
        <p class="support-ticket-dates">
          Opened <time datetime={props.ticket.createdAt}>{formatDate(props.ticket.createdAt)}</time>
          {" / "}
          Updated <time datetime={props.ticket.updatedAt}>{formatDate(props.ticket.updatedAt)}</time>
        </p>
      </header>

      <ol class="support-thread">
        <For each={props.ticket.messages}>
          {(message) => (
            <li
              class={[
                "support-message",
                message.direction === "support" ? "is-support" : "is-user",
              ]}
            >
              <div class="support-message-head">
                <span class="support-message-author">
                  {message.direction === "support" ? "acw" : "You"}
                </span>
                <time datetime={message.createdAt}>
                  {formatDate(message.createdAt)}
                </time>
              </div>
              <p class="support-message-body">{message.body}</p>
            </li>
          )}
        </For>
      </ol>

      <Show when={!hasSupportReply()}>
        <p class="support-muted">
          No response yet. Replies from acw arrive by email and appear here.
        </p>
      </Show>

      <form
        class="support-form support-reply"
        ref={(element) => {
          form = element;
        }}
        onSubmit={handleReply}
      >
        <div class="support-field">
          <label class="auth-label" for={`reply-${props.ticket.id}`}>
            Reply to {props.ticket.ref}
          </label>
          <textarea
            class="auth-input support-textarea"
            id={`reply-${props.ticket.id}`}
            name="message"
            rows={4}
            maxlength={SUPPORT_MESSAGE_MAX}
            placeholder="Add more detail or answer a question."
            required
            disabled={reply.isPending}
          />
        </div>
        <div class="support-form-foot">
          <button
            type="submit"
            class="support-button support-button-primary"
            disabled={reply.isPending}
            aria-busy={reply.isPending ? "true" : "false"}
          >
            {reply.isPending ? "Sending…" : "Send reply"}
          </button>
          <Show when={notice()}>
            {(text) => (
              <span class="support-muted" role="status">
                {text()}
              </span>
            )}
          </Show>
          <Show when={warning()}>
            {(text) => (
              <span class="support-warning" role="alert">
                {text()}
              </span>
            )}
          </Show>
          <Show when={replyError()}>
            {(text) => (
              <span class="shop-error" role="alert">
                {text()}
              </span>
            )}
          </Show>
        </div>
      </form>
    </article>
  );
}

function SupportContent() {
  const queryClient = useQueryClient();
  const ticketsQuery = useQuery(supportTicketsQuery);
  const [notice, setNotice] = createSignal<string | null>(null);
  const [warning, setWarning] = createSignal<string | null>(null);
  let form: HTMLFormElement | undefined;

  const tickets = () => ticketsQuery.data ?? [];
  const openCount = () =>
    tickets().filter((ticket) => ticket.status === "open").length;

  const create = useMutation(() => ({
    mutationFn: (input: { subject: string; message: string }) =>
      createSupportTicket(input),
    onSuccess: (result: SupportMutationResult) => {
      queryClient.setQueryData(supportTicketsQuery().queryKey, result.tickets);
      form?.reset();
      const ref = result.tickets.find(
        (ticket) => ticket.id === result.ticketId,
      )?.ref;
      setNotice(
        ref
          ? `Ticket ${ref} opened. Replies arrive here.`
          : "Ticket opened. Replies arrive here.",
      );
      setWarning(
        result.emailed
          ? null
          : "Ticket saved, but the email notification could not be sent. It is still listed below.",
      );
    },
    onError: (error) => {
      captureException(error, {
        tags: { area: "support", operation: "create" },
      });
    },
  }));

  const createError = createMemo(() =>
    create.error
      ? errorMessage(create.error, "Could not open the ticket. Try again.")
      : null,
  );

  function handleCreate(event: SubmitEvent) {
    event.preventDefault();
    if (create.isPending) return;
    setNotice(null);
    setWarning(null);
    const data = new FormData(event.currentTarget as HTMLFormElement);
    create.mutate({
      subject: String(data.get("subject") ?? ""),
      message: String(data.get("message") ?? ""),
    });
  }

  return (
    <div class="support-layout">
      <section class="support-panel" aria-labelledby="support-new-title">
        <header class="support-panel-head">
          <h2 id="support-new-title">Open a ticket</h2>
          <span class="account-badge caps">Email thread</span>
        </header>
        <p class="support-intro">
          Describe the problem or question. acw receives it by email and
          replies to this thread; responses show up below.
        </p>
        <form
          class="support-form"
          ref={(element) => {
            form = element;
          }}
          onSubmit={handleCreate}
        >
          <div class="support-field">
            <label class="auth-label" for="support-subject">
              Subject
            </label>
            <input
              class="auth-input"
              id="support-subject"
              name="subject"
              type="text"
              autocomplete="off"
              maxlength={SUPPORT_SUBJECT_MAX}
              placeholder="A short summary"
              required
              disabled={create.isPending}
            />
          </div>
          <div class="support-field">
            <label class="auth-label" for="support-message">
              Message
            </label>
            <textarea
              class="auth-input support-textarea"
              id="support-message"
              name="message"
              rows={6}
              maxlength={SUPPORT_MESSAGE_MAX}
              placeholder="What happened, what you expected, and anything else useful."
              required
              disabled={create.isPending}
            />
          </div>
          <div class="support-form-foot">
            <button
              type="submit"
              class="support-button support-button-primary"
              disabled={create.isPending}
              aria-busy={create.isPending ? "true" : "false"}
            >
              {create.isPending ? "Opening…" : "Open ticket"}
            </button>
            <Show when={notice()}>
              {(text) => (
                <span class="support-muted" role="status">
                  {text()}
                </span>
              )}
            </Show>
            <Show when={warning()}>
              {(text) => (
                <span class="support-warning" role="alert">
                  {text()}
                </span>
              )}
            </Show>
            <Show when={createError()}>
              {(text) => (
                <span class="shop-error" role="alert">
                  {text()}
                </span>
              )}
            </Show>
          </div>
        </form>
      </section>

      <section class="support-section" aria-labelledby="support-tickets-title">
        <header class="support-section-head">
          <h2 id="support-tickets-title">Your tickets</h2>
          <span class="account-badge caps">
            {tickets().length} total
            {openCount() > 0 ? ` / ${openCount()} open` : ""}
          </span>
        </header>

        <Show
          when={tickets().length > 0}
          fallback={
            <div class="support-empty">
              <p>No tickets yet.</p>
              <p class="support-muted">
                Open one above and it will appear here with the full thread.
              </p>
            </div>
          }
        >
          <div class="support-ticket-list">
            <For each={tickets()}>
              {(ticket) => <TicketCard ticket={ticket} />}
            </For>
          </div>
        </Show>
      </section>
    </div>
  );
}

export default function SupportPage() {
  return (
    <main class="support-page">
      <RouteStyles id="support" css={supportCss} />
      <header class="shop-header">
        <p class="shop-kicker caps">Support</p>
        <h1>Support</h1>
        <p class="shop-lede">
          Open a ticket, then follow the whole thread here. Replies from acw
          are pulled in from email.
        </p>
      </header>
      <Loading fallback={<p class="shop-status">Loading your tickets…</p>}>
        <SupportContent />
      </Loading>
    </main>
  );
}
