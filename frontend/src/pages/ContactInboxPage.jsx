import { useCallback, useEffect, useState } from "react";
import { Select } from "../components/Select";
import { contactInboxApi } from "../api/contactInboxApi";
import { getErrorMessage, getFieldErrors } from "../api/client";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { EmptyState } from "../components/EmptyState";
import { Icon } from "../components/Icons";
import { InlineAlert } from "../components/InlineAlert";
import { Modal } from "../components/Modal";
import { PaginationFooter } from "../components/PaginationFooter";
import { SearchField } from "../components/SearchField";
import { SkeletonList } from "../components/Skeleton";
import { useToast } from "../context/ToastContext";
import { useDebouncedValue } from "../hooks/useDebouncedValue";

const TABS = [
  { value: "inbox", label: "Inbox", count: "inbox" },
  { value: "unread", label: "Unread", count: "unread" },
  { value: "read", label: "Read", count: "read" },
  { value: "archived", label: "Archived", count: "archived" },
];

const DELIVERY_LABELS = {
  sent: "Email sent",
  failed: "Email failed",
  sending: "Sending",
};

const DELIVERY_TONES = {
  sent: "bg-brand-50 text-brand-800 dark:bg-brand-100 dark:text-brand-800",
  failed: "bg-red-50 text-red-700 dark:bg-red-100 dark:text-red-700",
  sending: "bg-slate-100 text-slate-600 dark:bg-slate-200/60 dark:text-slate-600",
};

const REPLY_TONES = {
  sent: "bg-brand-50 text-brand-800 dark:bg-brand-100 dark:text-brand-800",
  failed: "bg-red-50 text-red-700 dark:bg-red-100 dark:text-red-700",
  sending: "bg-amber-50 text-amber-800 dark:bg-amber-100 dark:text-amber-800",
};

const TYPE_LABELS = {
  office_notification: "Office notification",
  visitor_acknowledgment: "Visitor acknowledgment",
  staff_reply: "Staff reply",
  test: "Test email",
};

function formatDateTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function relativeDay(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  return sameDay
    ? date.toLocaleTimeString(undefined, { timeStyle: "short" })
    : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function StatusBadge({ status }) {
  const unread = status === "unread";
  const archived = status === "archived";

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-pill px-2.5 py-1 text-[11px] font-semibold ${
        unread
          ? "bg-brand-50 text-brand-800 dark:bg-brand-100 dark:text-brand-800"
          : archived
            ? "bg-slate-100 text-slate-500 dark:bg-slate-200/60 dark:text-slate-500"
            : "bg-slate-50 text-slate-600 dark:bg-slate-200/50 dark:text-slate-500"
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          unread ? "bg-brand-600" : archived ? "bg-slate-400" : "bg-slate-300"
        }`}
        aria-hidden="true"
      />
      {unread ? "Unread" : archived ? "Archived" : "Read"}
    </span>
  );
}

/**
 * Authorized staff contact inbox.
 *
 * The list is server-paginated and server-filtered; opening a message marks
 * it read through the API. Archive is the strongest action — there is no
 * delete control because the API has no delete route. Replies are real email
 * attempts, and a failed send stays in the history with a retry button.
 */
export default function ContactInboxPage() {
  const toast = useToast();
  const [view, setView] = useState("inbox");
  const [search, setSearch] = useState("");
  const [delivery, setDelivery] = useState("");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState(null);
  const [replySubject, setReplySubject] = useState("");
  const [replyBody, setReplyBody] = useState("");
  const [replyErrors, setReplyErrors] = useState({});
  const [replyBusy, setReplyBusy] = useState(false);
  const [replyNotice, setReplyNotice] = useState(null);
  const [actionBusy, setActionBusy] = useState(null);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [retryingId, setRetryingId] = useState(null);

  const debouncedSearch = useDebouncedValue(search, 300);

  const loadList = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoading(true);
      setError(null);

      try {
        const result = await contactInboxApi.list({
          status: view,
          search: debouncedSearch.trim() || undefined,
          delivery: delivery || undefined,
          page,
          per_page: 20,
        });
        setRows(result.data);
        setMeta(result.meta);
      } catch (err) {
        setError(getErrorMessage(err));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [view, debouncedSearch, delivery, page],
  );

  useEffect(() => {
    loadList();
  }, [loadList]);

  useEffect(() => {
    setPage(1);
  }, [view, debouncedSearch, delivery]);

  async function openMessage(id) {
    setSelectedId(id);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    setReplySubject("");
    setReplyBody("");
    setReplyErrors({});
    setReplyNotice(null);

    try {
      const message = await contactInboxApi.show(id);
      setDetail(message);

      // Opening marks it read; keep the row and the tab counts honest without
      // flashing the whole list skeleton.
      loadList({ silent: true });
    } catch (err) {
      setDetailError(getErrorMessage(err));
    } finally {
      setDetailLoading(false);
    }
  }

  function closeDetail() {
    setSelectedId(null);
    setDetail(null);
    setDetailError(null);
    setReplyNotice(null);
    setConfirmArchive(false);
  }

  async function refreshDetail() {
    if (selectedId == null) return;

    try {
      setDetail(await contactInboxApi.show(selectedId));
    } catch (err) {
      setDetailError(getErrorMessage(err));
    }
  }

  async function changeStatus(status) {
    if (selectedId == null) return;
    setActionBusy(status);
    setError(null);

    try {
      await contactInboxApi.setStatus(selectedId, status);
      toast.success(
        status === "archived"
          ? "Message archived."
          : status === "unread"
            ? "Message marked unread."
            : "Message restored to the inbox.",
      );
      setConfirmArchive(false);
      closeDetail();
      await loadList({ silent: true });
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setActionBusy(null);
    }
  }

  async function sendReply(event) {
    event.preventDefault();

    if (replyBody.trim().length < 2) {
      setReplyErrors({ body: "Write a reply before sending." });
      return;
    }

    setReplyBusy(true);
    setReplyErrors({});
    setReplyNotice(null);

    try {
      const result = await contactInboxApi.reply(selectedId, {
        subject: replySubject.trim() || null,
        body: replyBody.trim(),
      });

      setReplyBody("");
      setReplySubject("");
      setReplyNotice({
        tone: result.status === "sent" ? "success" : "warning",
        message:
          result.status === "sent"
            ? "Reply sent through the office mailbox."
            : `Reply saved, but delivery failed: ${result.error ?? "check the SMTP settings."}`,
      });

      await refreshDetail();
      await loadList({ silent: true });
    } catch (err) {
      const fields = getFieldErrors(err);
      if (fields) setReplyErrors(fields);
      else toast.error(getErrorMessage(err));
    } finally {
      setReplyBusy(false);
    }
  }

  async function retryDelivery(log) {
    setRetryingId(log.id);

    try {
      const result = await contactInboxApi.retry(log.id);
      toast[result.status === "sent" ? "success" : "error"](
        result.status === "sent"
          ? "Email delivered."
          : `Retry failed: ${result.error ?? "check the SMTP configuration."}`,
      );
      await refreshDetail();
      await loadList({ silent: true });
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setRetryingId(null);
    }
  }

  const activeTab = TABS.find((tab) => tab.value === view) ?? TABS[0];

  return (
    <div className="space-y-5">
      <section className="card p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="eyebrow">Communication</p>
            <h2 className="mt-2 font-display text-xl font-bold text-slate-900 sm:text-2xl">
              Message Inbox
            </h2>
            <p className="mt-2 max-w-2xl text-sm text-slate-600">
              Inquiries submitted through the public Contact form. Opening a
              message marks it read; replies are sent through the configured
              office mailbox and every attempt is recorded.
            </p>
          </div>
          <span className="rounded-pill bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-800 dark:bg-brand-100 dark:text-brand-800">
            {meta?.unread ?? 0} unread
          </span>
        </div>

        <div className="mt-4 flex flex-wrap gap-1.5" role="tablist" aria-label="Message views">
          {TABS.map((tab) => {
            const selected = view === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setView(tab.value)}
                className={`inline-flex items-center gap-2 rounded-pill border px-3.5 py-1.5 text-xs font-semibold transition ${
                  selected
                    ? "border-brand-700 bg-brand-700 text-white"
                    : "border-slate-200 text-slate-600 hover:border-brand-300 hover:text-brand-800"
                }`}
              >
                {tab.label}
                <span
                  className={`rounded-pill px-1.5 py-0.5 text-[10px] ${
                    selected ? "bg-white/20" : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {meta?.[tab.count] ?? 0}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-[var(--hr-line)] p-4 sm:flex-row sm:items-end dark:border-slate-200/60">
          <SearchField
            id="contact-inbox-search"
            label="Search messages"
            placeholder="Search by name or ID"
            value={search}
            onChange={setSearch}
            context="contact-inbox"
            className="min-w-0 flex-1"
          />
          <div className="filter-field">
            <label htmlFor="contact-inbox-delivery" className="filter-label">
              Delivery
            </label>
            <Select
              id="contact-inbox-delivery"
              className="field"
              value={delivery}
              onChange={(event) => setDelivery(event.target.value)}
            >
              <option value="">Filter by delivery</option>
              <option value="failed">Needs retry</option>
            </Select>
          </div>
          <button
            type="button"
            onClick={() => loadList()}
            className="btn-secondary inline-flex items-center gap-2 rounded-pill px-4 py-2 text-sm font-semibold"
          >
            <Icon name="refresh" className="h-4 w-4" />
            Refresh
          </button>
        </div>

        {error && (
          <div className="p-4">
            <InlineAlert message={error} onDismiss={() => setError(null)} />
          </div>
        )}

        {loading ? (
          <SkeletonList rows={6} rowClassName="h-20" />
        ) : rows.length === 0 ? (
          <EmptyState
            title={
              error
                ? "Messages could not be loaded"
                : view === "archived"
                  ? "No archived messages"
                  : `No ${activeTab.label.toLowerCase()} messages`
            }
            description={
              error
                ? "Check the connection and try again."
                : search || delivery
                  ? "No message matches the current search and delivery filter."
                  : "New messages from the public Contact form will appear here."
            }
          />
        ) : (
          <ul className="divide-y divide-[var(--hr-line)] dark:divide-[var(--hr-line)]">
            {rows.map((message) => (
              <li key={message.id}>
                <button
                  type="button"
                  onClick={() => openMessage(message.id)}
                  className="flex w-full items-start gap-3 px-4 py-4 text-left transition hover:bg-brand-50/50 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-700 dark:hover:bg-brand-100/20"
                >
                  <span
                    className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${
                      message.status === "unread"
                        ? "bg-brand-600"
                        : message.status === "archived"
                          ? "bg-slate-300"
                          : "bg-slate-200"
                    }`}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                      <span
                        className={`truncate text-sm ${
                          message.status === "unread"
                            ? "font-bold text-slate-900"
                            : "font-medium text-slate-700"
                        }`}
                      >
                        {message.name}
                      </span>
                      <span className="truncate text-xs text-slate-400">{message.email}</span>
                    </span>
                    <span className="mt-1 block truncate text-sm font-semibold text-slate-800">
                      {message.subject}
                    </span>
                    <span className="mt-0.5 block line-clamp-2 text-xs leading-relaxed text-slate-500">
                      {message.preview}
                    </span>
                    <span className="mt-2 flex flex-wrap items-center gap-1.5">
                      <StatusBadge status={message.status} />
                      {message.delivery_status && (
                        <span
                          className={`rounded-pill px-2 py-0.5 text-[10px] font-semibold ${
                            DELIVERY_TONES[message.delivery_status] ?? DELIVERY_TONES.sending
                          }`}
                        >
                          {DELIVERY_LABELS[message.delivery_status] ?? message.delivery_status}
                        </span>
                      )}
                      {message.reply_count > 0 && (
                        <span className="rounded-pill bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-200/60 dark:text-slate-600">
                          {message.reply_count} {message.reply_count === 1 ? "reply" : "replies"}
                        </span>
                      )}
                    </span>
                  </span>
                  <span className="shrink-0 text-right text-xs text-slate-400">
                    {relativeDay(message.created_at)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <PaginationFooter
          meta={meta ? { ...meta, total: meta.total_filtered ?? meta.total } : null}
          shown={rows.length}
          noun="message"
          onPageChange={setPage}
        />
      </section>

      <Modal
        open={selectedId != null}
        title={detail ? detail.subject : "Message"}
        onClose={closeDetail}
        contentClassName="max-w-3xl"
        trapFocus
      >
        {detailLoading ? (
          <SkeletonList rows={5} rowClassName="h-14" />
        ) : detailError ? (
          <InlineAlert message={detailError} onDismiss={() => setDetailError(null)} />
        ) : detail ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">{detail.name}</p>
                <p className="mt-0.5 text-xs text-slate-500">
                  <a
                    href={`mailto:${detail.email}`}
                    className="break-all underline-offset-2 hover:text-brand-800 hover:underline"
                  >
                    {detail.email}
                  </a>
                  {detail.phone ? (
                    <span className="mt-1 block whitespace-nowrap sm:mt-0 sm:inline">
                      <span aria-hidden="true" className="hidden sm:inline">
                        {" · "}
                      </span>
                      {detail.phone}
                    </span>
                  ) : null}
                </p>
                <p className="mt-1 text-xs text-slate-400">{formatDateTime(detail.created_at)}</p>
              </div>
              <StatusBadge status={detail.status} />
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-sm leading-relaxed whitespace-pre-wrap text-slate-700 dark:border-slate-200/60 dark:bg-slate-100/50 dark:text-slate-600">
              {detail.message}
            </div>

            <div className="flex flex-wrap gap-2">
              {detail.status === "archived" ? (
                <button
                  type="button"
                  onClick={() => changeStatus("read")}
                  disabled={actionBusy !== null}
                  className="btn-secondary inline-flex items-center gap-2 rounded-pill px-4 py-2 text-xs font-semibold disabled:opacity-60"
                >
                  <Icon name="archive" className="h-3.5 w-3.5" />
                  {actionBusy === "read" ? "Restoring…" : "Restore to inbox"}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => changeStatus("unread")}
                    disabled={actionBusy !== null}
                    className="btn-secondary inline-flex items-center gap-2 rounded-pill px-4 py-2 text-xs font-semibold disabled:opacity-60"
                  >
                    <Icon name="mail" className="h-3.5 w-3.5" />
                    {actionBusy === "unread" ? "Updating…" : "Mark as unread"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmArchive(true)}
                    disabled={actionBusy !== null}
                    className="btn-secondary inline-flex items-center gap-2 rounded-pill px-4 py-2 text-xs font-semibold disabled:opacity-60"
                  >
                    <Icon name="archive" className="h-3.5 w-3.5" />
                    Archive
                  </button>
                </>
              )}
            </div>

            {replyNotice && (
              <InlineAlert
                tone={replyNotice.tone}
                message={replyNotice.message}
                onDismiss={() => setReplyNotice(null)}
              />
            )}

            {detail.status !== "archived" && (
              <form onSubmit={sendReply} className="rounded-xl border border-slate-200 p-4">
                <h4 className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <Icon name="mail" className="h-4 w-4 text-brand-700" />
                  Reply through the office mailbox
                </h4>
                <div className="mt-3 space-y-3">
                  <div>
                    <label htmlFor="contact-reply-subject" className="block text-xs font-semibold text-slate-600">
                      Subject
                    </label>
                    <input
                      id="contact-reply-subject"
                      type="text"
                      maxLength={255}
                      className="field mt-1.5"
                      value={replySubject}
                      onChange={(event) => setReplySubject(event.target.value)}
                      placeholder={`Re: ${detail.subject}`}
                    />
                  </div>
                  <div>
                    <label htmlFor="contact-reply-body" className="block text-xs font-semibold text-slate-600">
                      Reply
                    </label>
                    <textarea
                      id="contact-reply-body"
                      rows={4}
                      required
                      className={`field mt-1.5 resize-y ${
                        replyErrors.body ? "field-invalid" : ""
                      }`}
                      value={replyBody}
                      onChange={(event) => {
                        setReplyBody(event.target.value);
                        setReplyErrors((prev) => ({ ...prev, body: undefined }));
                      }}
                      placeholder={`Hello ${detail.name},`}
                    />
                    {replyErrors.body && (
                      <p className="mt-1 text-xs font-medium text-red-600">{replyErrors.body}</p>
                    )}
                  </div>
                </div>
                <div className="mt-3 flex justify-end">
                  <button
                    type="submit"
                    disabled={replyBusy}
                    className="btn-primary inline-flex items-center gap-2 rounded-pill px-4 py-2 text-sm font-semibold disabled:opacity-60"
                  >
                    <Icon name="arrow-right" className="h-4 w-4" />
                    {replyBusy ? "Sending…" : "Send reply"}
                  </button>
                </div>
              </form>
            )}

            <section>
              <h4 className="text-xs font-semibold tracking-wide text-slate-600 uppercase">
                Reply history
              </h4>
              {detail.replies.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">No replies sent yet.</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {detail.replies.map((reply) => (
                    <li key={reply.id} className="rounded-xl border border-slate-200 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-slate-800">{reply.subject}</p>
                        <span
                          className={`rounded-pill px-2 py-0.5 text-[10px] font-semibold ${
                            REPLY_TONES[reply.status] ?? REPLY_TONES.sending
                          }`}
                        >
                          {reply.status === "sent" ? "Sent" : reply.status === "failed" ? "Failed" : "Sending"}
                        </span>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed whitespace-pre-wrap text-slate-600">
                        {reply.body}
                      </p>
                      <p className="mt-2 text-[11px] text-slate-400">
                        {reply.sent_by ? `${reply.sent_by} · ` : ""}
                        {reply.sent_at
                          ? `Sent ${formatDateTime(reply.sent_at)}`
                          : `Saved ${formatDateTime(reply.created_at)}`}
                      </p>
                      {reply.error && (
                        <p className="mt-1.5 rounded-lg bg-red-50 px-2.5 py-1.5 text-[11px] text-red-700">
                          {reply.error}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <h4 className="text-xs font-semibold tracking-wide text-slate-600 uppercase">
                Email delivery attempts
              </h4>
              {detail.deliveries.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">No delivery attempts recorded.</p>
              ) : (
                <ul className="mt-2 divide-y divide-[var(--hr-line)] rounded-xl border border-slate-200 dark:divide-[var(--hr-line)]">
                  {detail.deliveries.map((log) => (
                    <li
                      key={log.id}
                      className="flex flex-wrap items-start justify-between gap-3 px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-700">
                          {TYPE_LABELS[log.type] ?? log.type} · attempt {log.attempt}
                        </p>
                        <p className="mt-0.5 break-all text-[11px] text-slate-400">
                          {log.recipient} · {formatDateTime(log.attempted_at)}
                        </p>
                        {log.error && (
                          <p className="mt-1 max-w-xl text-[11px] leading-relaxed text-red-600">
                            {log.error}
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span
                          className={`rounded-pill px-2 py-0.5 text-[10px] font-semibold ${
                            DELIVERY_TONES[log.status] ?? DELIVERY_TONES.sending
                          }`}
                        >
                          {DELIVERY_LABELS[log.status] ?? log.status}
                        </span>
                        {log.retryable && (
                          <button
                            type="button"
                            onClick={() => retryDelivery(log)}
                            disabled={retryingId === log.id}
                            className="rounded-pill border border-slate-200 px-2.5 py-1 text-[10px] font-semibold text-slate-600 transition hover:border-brand-300 hover:text-brand-800 disabled:opacity-60"
                          >
                            {retryingId === log.id ? "Retrying…" : "Retry"}
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={confirmArchive}
        title="Archive this message?"
        message="It leaves the inbox but remains available under Archived. Nothing is deleted."
        confirmLabel="Archive message"
        cancelLabel="Keep in inbox"
        onConfirm={() => changeStatus("archived")}
        onCancel={() => setConfirmArchive(false)}
      />
    </div>
  );
}
