import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import BackupPage from "../pages/BackupPage";
import { backupApi } from "../api/backupApi";
import { useToast } from "../context/ToastContext";

vi.mock("../api/backupApi", () => ({
  backupApi: {
    list: vi.fn(),
    run: vi.fn(),
    verify: vi.fn(),
    keep: vi.fn(),
    remove: vi.fn(),
    restore: vi.fn(),
    settings: vi.fn(),
    updateSettings: vi.fn(),
    runIntegrity: vi.fn(),
    reviewFinding: vi.fn(),
    download: vi.fn(),
    uploadFile: vi.fn(),
  },
}));

vi.mock("../context/ToastContext", () => ({ useToast: vi.fn() }));

const STATUS = {
  configured: true,
  schedule_enabled: true,
  next_run: "2026-12-01T02:00:00+08:00",
  free_bytes: 10 * 1024 * 1024 * 1024,
  min_free_bytes: 512 * 1024 * 1024,
  last_backup: {
    id: 1,
    set_id: "cvo-backup-2026-11-30-0200-9f3a",
    type: "full",
    status: "verified",
    size_bytes: 1024 * 1024,
    checksum: "abc",
    created_at: "2026-11-30T02:00:00+08:00",
    verified_at: "2026-11-30T02:01:00+08:00",
    downloadable: true,
    uploaded_targets: [],
    trigger: "schedule",
  },
  settings: {
    schedule_enabled: true,
    full_cron: "0 2 * * *",
    database_cron: "0 */6 * * *",
    keep_daily: 7,
    keep_weekly: 4,
    keep_monthly: 12,
    disks: ["local"],
    passphrase_set: true,
  },
};

const SET = {
  id: 1,
  set_id: "cvo-backup-2026-11-30-0200-9f3a",
  type: "full",
  status: "verified",
  size_bytes: 1024 * 1024,
  checksum: "abc",
  kept: false,
  downloadable: true,
  uploaded_targets: [{ disk: "local", ok: true }],
  trigger: "schedule",
  created_at: "2026-11-30T02:00:00+08:00",
  verified_at: "2026-11-30T02:01:00+08:00",
  manifest: { files: { file_count: 2, bytes: 100 }, database: { row_counts: {} } },
};

const DATA = {
  status: STATUS,
  sets: [SET],
  meta: { current_page: 1, last_page: 1, per_page: 25, total: 1 },
  integrity: { unreviewed: 0, critical: 0, warning: 0, info: 0, last_run: null },
  findings: [],
  checklist: {
    passphrase: true,
    remote_target: false,
    verified_backup: true,
    restore_tested: true,
    usb_copy: false,
  },
};

let toast;

beforeEach(() => {
  vi.clearAllMocks();
  toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() };
  useToast.mockReturnValue(toast);
  backupApi.list.mockResolvedValue(DATA);
  backupApi.run.mockResolvedValue({ set_id: SET.set_id });
});

describe("BackupPage", () => {
  it("shows backup status, verified sets and the first-run checklist", async () => {
    render(<BackupPage />);

    expect(await screen.findByRole("heading", { name: "Backup & Recovery" })).toBeInTheDocument();
    expect(screen.getAllByText("cvo-backup-2026-11-30-0200-9f3a").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Verified").length).toBeGreaterThan(0);
    expect(screen.getByText("Backup passphrase configured")).toBeInTheDocument();
    expect(screen.getByText("At least one verified backup")).toBeInTheDocument();
  });

  it("shows passphrase status in settings without exposing an input", async () => {
    const user = userEvent.setup();
    render(<BackupPage />);
    await screen.findByRole("heading", { name: "Backup & Recovery" });
    await screen.findByText("Backup passphrase configured");

    await user.click(screen.getByRole("button", { name: "Settings" }));
    const dialog = await screen.findByRole("dialog", { name: "Backup settings" });

    expect(within(dialog).getByText("Backup passphrase")).toBeInTheDocument();
    expect(within(dialog).getByText("Configured")).toBeInTheDocument();
    expect(within(dialog).queryByRole("textbox", { name: /passphrase/i })).not.toBeInTheDocument();
  });

  it("queues a full backup", async () => {
    const user = userEvent.setup();
    render(<BackupPage />);
    await screen.findByRole("heading", { name: "Backup & Recovery" });

    await user.click(screen.getByRole("button", { name: "Back up now" }));

    expect(backupApi.run).toHaveBeenCalledWith("full");
    expect(toast.success).toHaveBeenCalled();
  });

  it("keeps restore disabled until the password and typed RESTORE are supplied", async () => {
    const user = userEvent.setup();
    render(<BackupPage />);
    await screen.findByRole("heading", { name: "Backup & Recovery" });

    await user.click(screen.getAllByRole("button", { name: "Restore" })[0]);
    const dialog = await screen.findByRole("dialog", { name: "Restore from backup" });
    const confirm = within(dialog).getByRole("button", { name: "Restore" });

    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByLabelText("Your administrator password"), "secret");
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByLabelText("Type RESTORE to confirm"), "RESTORE");
    expect(confirm).toBeEnabled();
  });

  it("opens System health and marks a finding reviewed", async () => {
    backupApi.list.mockResolvedValue({
      ...DATA,
      integrity: { ...DATA.integrity, unreviewed: 1, critical: 1 },
      findings: [{
        id: 9,
        check_name: "audit_modified",
        severity: "critical",
        title: "Audit row content changed",
        detail: "Audit row #12 no longer matches its hash.",
        occurrences: 2,
        last_seen_at: "2026-11-30T03:00:00+08:00",
        reviewed_at: null,
      }],
    });
    backupApi.reviewFinding.mockResolvedValue({ id: 9 });
    const user = userEvent.setup();

    render(<BackupPage />);
    await screen.findByRole("heading", { name: "Backup & Recovery" });
    await user.click(screen.getByRole("button", { name: /System health/ }));

    expect(await screen.findByText("Audit row content changed")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Mark reviewed" }));
    expect(backupApi.reviewFinding).toHaveBeenCalledWith(9);
  });
});
