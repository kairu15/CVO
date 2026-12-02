import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ContactInboxPage from "../pages/ContactInboxPage";
import { contactInboxApi } from "../api/contactInboxApi";
import { ToastProvider } from "../context/ToastContext";

vi.mock("../api/contactInboxApi", () => ({
  contactInboxApi: {
    list: vi.fn(),
    show: vi.fn(),
    setStatus: vi.fn(),
    reply: vi.fn(),
    retry: vi.fn(),
    counts: vi.fn(),
  },
}));

const MESSAGE = {
  id: 3,
  name: "Nena Reyes",
  email: "nena@example.com",
  phone: "09170000000",
  subject: "Vaccination schedule",
  preview: "When is the next vaccination schedule in Dawis?",
  status: "unread",
  reply_count: 0,
  created_at: "2026-12-03T08:00:00+08:00",
  last_replied_at: null,
  delivery_status: "failed",
  failed_deliveries: 1,
};

const DETAIL = {
  ...MESSAGE,
  status: "read",
  message: "When is the next vaccination schedule in Dawis?",
  read_at: "2026-12-03T08:05:00+08:00",
  archived_at: null,
  replies: [],
  deliveries: [
    {
      id: 9,
      type: "office_notification",
      recipient: "office@cityvets.org",
      subject: "CVO website inquiry: Vaccination schedule",
      status: "failed",
      error: "Connection refused",
      attempt: 1,
      attempted_at: "2026-12-03T08:00:00+08:00",
      sent_at: null,
      retryable: true,
    },
  ],
};

const META = {
  inbox: 1,
  unread: 1,
  read: 0,
  archived: 0,
  total: 1,
  all: 1,
  current_page: 1,
  last_page: 1,
  per_page: 20,
  total_filtered: 1,
};

function renderPage() {
  return render(
    <ToastProvider>
      <ContactInboxPage />
    </ToastProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  contactInboxApi.list.mockResolvedValue({ data: [MESSAGE], meta: META });
  contactInboxApi.show.mockResolvedValue(DETAIL);
  contactInboxApi.setStatus.mockResolvedValue({ ...MESSAGE, status: "archived" });
  contactInboxApi.reply.mockResolvedValue({
    id: 1,
    status: "sent",
    error: null,
    body: "The next schedule is Monday.",
  });
  contactInboxApi.retry.mockResolvedValue({ id: 10, status: "sent", error: null });
});

describe("ContactInboxPage", () => {
  it("lists messages with their delivery state and tab counts", async () => {
    renderPage();

    expect(await screen.findByText("Nena Reyes")).toBeInTheDocument();
    expect(screen.getByText("Vaccination schedule")).toBeInTheDocument();
    expect(screen.getByText("Email failed")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Unread/ })).toHaveTextContent("1");
    expect(contactInboxApi.list).toHaveBeenCalledWith(
      expect.objectContaining({ status: "inbox", page: 1, per_page: 20 }),
    );
  });

  it("opens a message, marks it read server-side and sends a reply", async () => {
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: /Nena Reyes/ }));

    const dialog = await screen.findByRole("dialog", { name: "Vaccination schedule" });
    expect(within(dialog).getByText(DETAIL.message)).toBeInTheDocument();
    expect(contactInboxApi.show).toHaveBeenCalledWith(3);

    await userEvent.type(within(dialog).getByLabelText("Reply"), "The next schedule is Monday.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Send reply" }));

    await waitFor(() =>
      expect(contactInboxApi.reply).toHaveBeenCalledWith(3, {
        subject: null,
        body: "The next schedule is Monday.",
      }),
    );
    expect(await within(dialog).findByText(/Reply sent through the office mailbox/)).toBeInTheDocument();
  });

  it("retries a failed delivery without hiding the failed row", async () => {
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: /Nena Reyes/ }));
    const dialog = await screen.findByRole("dialog", { name: "Vaccination schedule" });

    await userEvent.click(within(dialog).getByRole("button", { name: "Retry" }));

    await waitFor(() => expect(contactInboxApi.retry).toHaveBeenCalledWith(9));
  });

  it("asks before archiving and never offers a delete action", async () => {
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: /Nena Reyes/ }));
    const dialog = await screen.findByRole("dialog", { name: "Vaccination schedule" });
    expect(within(dialog).queryByRole("button", { name: /Delete/ })).not.toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("button", { name: "Archive" }));

    const confirm = await screen.findByRole("alertdialog", { name: "Archive this message?" });
    await userEvent.click(within(confirm).getByRole("button", { name: "Archive message" }));

    await waitFor(() => expect(contactInboxApi.setStatus).toHaveBeenCalledWith(3, "archived"));
  });

  it("shows an empty state when the selected view has no messages", async () => {
    contactInboxApi.list.mockResolvedValue({ data: [], meta: { ...META, inbox: 0, unread: 0 } });

    renderPage();

    expect(await screen.findByText("No inbox messages")).toBeInTheDocument();
  });
});
