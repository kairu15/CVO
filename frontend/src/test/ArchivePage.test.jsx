import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ArchivePage from "../pages/ArchivePage";
import { archiveApi } from "../api/archiveApi";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";

vi.mock("../api/archiveApi", () => ({
  archiveApi: {
    list: vi.fn(),
    get: vi.fn(),
    allMatching: vi.fn(),
    restore: vi.fn(),
    purge: vi.fn(),
  },
}));

vi.mock("../context/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("../context/ToastContext", () => ({ useToast: vi.fn() }));
vi.mock("../hooks/useBarangays", () => ({
  useBarangays: () => [[{ name: "Poblacion" }, { name: "Dawis" }], "ready"],
}));
vi.mock("../hooks/useDebouncedValue", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useDebouncedValue: (value) => value };
});

const COUNTS = {
  monitoring_records: 1,
  health_records: 1,
  case_notes: 1,
  field_visits: 1,
  field_visit_photos: 2,
  technician_assignments: 1,
  dispersal_events: 0,
  vaccinations: 1,
  field_visit_plans: 0,
  vaccination_schedule_overrides: 0,
  animals: 1,
  total: 8,
};

const ROW = {
  id: 7,
  name: "Maria Santos",
  barangay: "Poblacion",
  animal_type: "Carabao",
  deleted_at: "2026-11-20T08:30:00+00:00",
  deleted_by: "CVO Administrator",
  deletion_batch: "batch-1",
  days_in_archive: 1,
  purges_in_days: 81,
  counts: COUNTS,
  restore_counts: COUNTS,
  total_records: 8,
  restore_total: 8,
  notifications_lost: true,
};

const ADMIN = {
  id: 1,
  role: "admin",
  permissions: [
    "beneficiaries.archive.view",
    "beneficiaries.archive.restore",
    "beneficiaries.archive.purge",
  ],
};

let toast;

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/dashboard/admin/archive"]}>
        <ArchivePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("ArchivePage", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    useAuth.mockReturnValue({ user: ADMIN });
    toast = {
      success: vi.fn(),
      error: vi.fn(),
      warning: vi.fn(),
      info: vi.fn(),
    };
    useToast.mockReturnValue(toast);

    archiveApi.list.mockResolvedValue({
      data: [ROW],
      meta: { current_page: 1, last_page: 1, total: 1, per_page: 25 },
      retentionDays: 90,
    });
    archiveApi.get.mockResolvedValue({ ...ROW, retention_days: 90 });
    archiveApi.restore.mockResolvedValue({ done: 1, failed: [] });
    archiveApi.purge.mockResolvedValue({ done: 1, failed: [] });
  });

  it("renders the archived household, countdown and counts", async () => {
    renderPage();

    expect((await screen.findAllByText("Maria Santos")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("#7").length).toBeGreaterThan(0);
    expect(screen.getAllByText("1 day in the Archive").length).toBeGreaterThan(0);
    expect(screen.getAllByText("81 days").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/90 days/).length).toBeGreaterThan(0);
    expect(screen.getAllByText("8").length).toBeGreaterThan(0);
    expect(screen.getAllByText("CVO Administrator").length).toBeGreaterThan(0);
  });

  it("shows the empty state when nothing is archived", async () => {
    archiveApi.list.mockResolvedValue({
      data: [],
      meta: { current_page: 1, last_page: 1, total: 0, per_page: 25 },
      retentionDays: 90,
    });

    renderPage();

    expect(await screen.findByText("The Archive is empty")).toBeInTheDocument();
  });

  it("retries a failed load", async () => {
    const user = userEvent.setup();
    archiveApi.list
      .mockRejectedValueOnce(new Error("Network down"))
      .mockResolvedValueOnce({
        data: [ROW],
        meta: { current_page: 1, last_page: 1, total: 1, per_page: 25 },
        retentionDays: 90,
      });

    renderPage();

    expect(await screen.findByText("Network down")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retry" }));

    expect((await screen.findAllByText("Maria Santos")).length).toBeGreaterThan(0);
  });

  it("restores one household and refreshes the list", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findAllByText("Maria Santos");

    const rowRestore = screen.getAllByRole("button", { name: "Restore" })[0];
    await user.click(rowRestore);

    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Restore 1" }));

    await waitFor(() => expect(archiveApi.restore).toHaveBeenCalledWith([7]));
    expect(toast.success).toHaveBeenCalledWith("Restored 1 household(s) from the Archive.");
    expect(archiveApi.list).toHaveBeenCalledTimes(2);
  });

  it("keeps permanent delete disabled until DELETE and the password are entered", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findAllByText("Maria Santos");

    const rowPurge = screen.getAllByRole("button", { name: "Delete permanently" })[0];
    await user.click(rowPurge);

    const dialog = screen.getByRole("dialog");
    const confirm = within(dialog).getByRole("button", { name: "Delete permanently" });

    expect(confirm).toBeDisabled();

    await user.type(within(dialog).getByLabelText("Type DELETE to confirm"), "DELETE");
    expect(confirm).toBeDisabled();

    await user.type(within(dialog).getByLabelText("Your password"), "password");
    expect(confirm).toBeEnabled();

    await user.click(confirm);

    await waitFor(() =>
      expect(archiveApi.purge).toHaveBeenCalledWith({
        ids: [7],
        count: 1,
        confirmation: "DELETE",
        password: "password",
      }),
    );
    expect(toast.success).toHaveBeenCalledWith("Permanently deleted 1 household(s).");
  });

  it("shows the record breakdown in the detail drawer", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findAllByText("Maria Santos");

    await user.click(screen.getAllByRole("button", { name: "View" })[0]);

    expect(await screen.findByText("What restore brings back")).toBeInTheDocument();
    expect(screen.getAllByText("Visit photos").length).toBeGreaterThan(0);
    expect(
      screen.getByText(/Notifications were erased when the household was archived/),
    ).toBeInTheDocument();
  });

  it("hides restore and permanent delete without those permissions", async () => {
    useAuth.mockReturnValue({
      user: {
        id: 2,
        role: "admin",
        permissions: ["beneficiaries.archive.view"],
      },
    });

    renderPage();
    await screen.findAllByText("Maria Santos");

    expect(screen.queryByRole("button", { name: "Restore" })).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Delete permanently" }),
    ).not.toBeInTheDocument();
  });
});
