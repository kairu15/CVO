import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { backupApi } from "../api/backupApi";
import { getErrorMessage } from "../api/client";
import { EmptyState } from "../components/EmptyState";
import { Icon } from "../components/Icons";
import { InlineAlert } from "../components/InlineAlert";
import { ButtonSpinner } from "../components/LoadingSpinner";
import { Modal } from "../components/Modal";
import { SkeletonList } from "../components/Skeleton";
import { useToast } from "../context/ToastContext";

const TABS = ["backups", "health"];

function formatBytes(bytes) {
  const value = Number(bytes || 0);
  if (!Number.isFinite(value) || value <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(units.length - 1, Math.floor(Math.log(value) / Math.log(1024)));
  return `${(value / 1024 ** index).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function formatDate(value) {
  if (!value) return "—";
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(value));
  } catch {
    return value;
  }
}

function StatusCard({ icon, label, value, detail, tone = "slate" }) {
  const palette = {
    slate: "border-slate-200 bg-white text-slate-900 dark:border-slate-200/60 dark:bg-slate-200/40",
    green: "border-brand-200 bg-brand-50 text-brand-900 dark:border-brand-200/50 dark:bg-brand-100/40 dark:text-brand-900",
    amber: "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-200/50 dark:bg-amber-100/40 dark:text-amber-900",
    red: "border-red-200 bg-red-50 text-red-800 dark:border-red-200/50 dark:bg-red-100/40 dark:text-red-800",
  };

  return (
    <div className={`rounded-2xl border p-4 ${palette[tone] ?? palette.slate}`}>
      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide opacity-70">
        <Icon name={icon} className="h-4 w-4" />
        {label}
      </div>
      <p className="mt-2 font-display text-lg font-semibold">{value}</p>
      {detail ? <p className="mt-1 text-xs leading-snug opacity-75">{detail}</p> : null}
    </div>
  );
}

function Badge({ children, tone = "slate" }) {
  const palette = {
    slate: "bg-slate-100 text-slate-600 dark:bg-slate-200/60 dark:text-slate-700",
    green: "bg-brand-100 text-brand-800 dark:bg-brand-100 dark:text-brand-900",
    amber: "bg-amber-100 text-amber-800 dark:bg-amber-100 dark:text-amber-900",
    red: "bg-red-100 text-red-700 dark:bg-red-100 dark:text-red-800",
  };

  return (
    <span className={`inline-flex rounded-pill px-2.5 py-1 text-[11px] font-semibold ${palette[tone] ?? palette.slate}`}>
      {children}
    </span>
  );
}

function Field({ id, label, hint, children }) {
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-semibold text-slate-600">
        {label}
      </label>
      {children}
      {hint ? <span className="mt-1 block text-[11px] text-slate-500">{hint}</span> : null}
    </div>
  );
}

export default function BackupPage() {
  const { t } = useTranslation();
  const toast = useToast();
  const [tab, setTab] = useState("backups");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);
  const [restoreSet, setRestoreSet] = useState(null);
  const [restorePassword, setRestorePassword] = useState("");
  const [restoreWord, setRestoreWord] = useState("");
  const [restoreDatabase, setRestoreDatabase] = useState(true);
  const [restoreFiles, setRestoreFiles] = useState(true);
  const [restorePreview, setRestorePreview] = useState(null);
  const [deleteSet, setDeleteSet] = useState(null);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteWord, setDeleteWord] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState(null);
  const [uploadProgress, setUploadProgress] = useState(null);
  const fileInput = useRef(null);

  const load = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setLoading(true);
    try {
      setData(await backupApi.list({ per_page: 50 }));
      setError(null);
    } catch (err) {
      if (!quiet) setError(getErrorMessage(err, t("backup.loadError")));
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    load();
  }, [load]);

  // Poll only while work is in flight; a started backup/restore must not leave
  // the page frozen on a spinner with no way to see the outcome.
  useEffect(() => {
    const active = data?.sets?.some((set) => ["pending", "running", "restoring"].includes(set.status));
    if (!active) return undefined;
    const timer = window.setInterval(() => load({ quiet: true }), 5000);
    return () => window.clearInterval(timer);
  }, [data, load]);

  const status = data?.status;
  const sets = data?.sets ?? [];
  const integrity = data?.integrity;
  const findings = data?.findings ?? [];
  const checklist = data?.checklist ?? {};

  const latestDownloadable = useMemo(
    () => sets.find((set) => set.downloadable) ?? null,
    [sets],
  );

  const integrityTone = integrity?.critical > 0 ? "red" : integrity?.warning > 0 ? "amber" : "green";

  async function runAction(label, fn) {
    setBusy(label);
    try {
      await fn();
    } catch (err) {
      toast.error(getErrorMessage(err, t("backup.actionError")));
    } finally {
      setBusy(null);
    }
  }

  async function runBackup() {
    await runAction("run", async () => {
      await backupApi.run("full");
      toast.success(t("backup.queued"));
      await load({ quiet: true });
    });
  }

  async function downloadSet(set) {
    await runAction(`download-${set.id}`, async () => {
      const file = await backupApi.download(set.id);
      const url = URL.createObjectURL(file.blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${set.set_id}.cvobak`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.success(
        file.checksum
          ? t("backup.downloadedChecksum", { checksum: file.checksum })
          : t("backup.downloaded"),
      );
    });
  }

  async function verifySet(set) {
    await runAction(`verify-${set.id}`, async () => {
      await backupApi.verify(set.id, true);
      toast.success(t("backup.verified"));
      await load({ quiet: true });
    });
  }

  async function toggleKeep(set) {
    await runAction(`keep-${set.id}`, async () => {
      await backupApi.keep(set.id, !set.kept);
      toast.success(set.kept ? t("backup.unkept") : t("backup.kept"));
      await load({ quiet: true });
    });
  }

  async function uploadFile(file) {
    if (!file) return;
    setUploadProgress(0);
    try {
      const imported = await backupApi.uploadFile(file, setUploadProgress);
      toast.success(t("backup.imported"));
      await load({ quiet: true });
      setRestoreSet(imported);
      resetRestore();
      setUploadProgress(null);
    } catch (err) {
      setUploadProgress(null);
      toast.error(getErrorMessage(err, t("backup.uploadError")));
    }
  }

  function resetRestore() {
    setRestorePassword("");
    setRestoreWord("");
    setRestorePreview(null);
    setRestoreDatabase(true);
    setRestoreFiles(true);
  }

  async function previewRestore() {
    await runAction("preview", async () => {
      const preview = await backupApi.restore(restoreSet.id, {
        password: restorePassword,
        confirmation: "RESTORE",
        database: restoreDatabase,
        files: restoreFiles,
        dry_run: true,
      });
      setRestorePreview(preview);
    });
  }

  async function confirmRestore() {
    await runAction("restore", async () => {
      await backupApi.restore(restoreSet.id, {
        password: restorePassword,
        confirmation: restoreWord,
        database: restoreDatabase,
        files: restoreFiles,
      });
      toast.success(t("backup.restoreQueued"));
      setRestoreSet(null);
      resetRestore();
      await load({ quiet: true });
    });
  }

  async function confirmDelete() {
    await runAction("delete", async () => {
      await backupApi.remove(deleteSet.id, deletePassword);
      toast.success(t("backup.deleted"));
      setDeleteSet(null);
      setDeletePassword("");
      setDeleteWord("");
      await load({ quiet: true });
    });
  }

  async function runIntegrityCheck() {
    await runAction("integrity", async () => {
      await backupApi.runIntegrity();
      toast.success(t("backup.integrityQueued"));
      window.setTimeout(() => load({ quiet: true }), 1500);
    });
  }

  async function reviewFinding(finding) {
    await runAction(`review-${finding.id}`, async () => {
      await backupApi.reviewFinding(finding.id);
      toast.success(t("backup.reviewed"));
      await load({ quiet: true });
    });
  }

  function openSettings() {
    const settings = status?.settings ?? {};
    setSettingsDraft({
      schedule_enabled: Boolean(settings.schedule_enabled),
      keep_daily: settings.keep_daily ?? 7,
      keep_weekly: settings.keep_weekly ?? 4,
      keep_monthly: settings.keep_monthly ?? 12,
      disks: settings.disks ?? ["local"],
      full_cron: settings.full_cron ?? "0 2 * * *",
      database_cron: settings.database_cron ?? "0 */6 * * *",
    });
    setSettingsOpen(true);
  }

  async function saveSettings() {
    await runAction("settings", async () => {
      await backupApi.updateSettings(settingsDraft);
      toast.success(t("backup.settingsSaved"));
      setSettingsOpen(false);
      await load({ quiet: true });
    });
  }

  const canRestore = restorePassword.length > 0 && restoreWord === "RESTORE" && (restoreDatabase || restoreFiles);
  const canDelete = deletePassword.length > 0 && deleteWord === "DELETE";
  const configured = Boolean(status?.configured);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-700 dark:text-brand-300">
            {t("backup.eyebrow")}
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-slate-900">
            {t("backup.title")}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500 dark:text-slate-400">
            {t("backup.subtitle")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary" onClick={openSettings} disabled={!status}>
            <Icon name="sliders" className="h-4 w-4" />
            {t("backup.settings")}
          </button>
          <button type="button" className="btn-primary" onClick={runBackup} disabled={!configured || busy === "run"}>
            {busy === "run" ? <ButtonSpinner /> : <Icon name="archive" className="h-4 w-4" />}
            {t("backup.runNow")}
          </button>
        </div>
      </header>

      {!configured && status ? (
        <InlineAlert tone="warning" message={t("backup.passphraseMissing")} />
      ) : null}
      {error ? (
        <InlineAlert
          tone="error"
          message={error}
          onDismiss={() => setError(null)}
        />
      ) : null}

      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-1 dark:border-slate-200/60">
        {TABS.map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            aria-pressed={tab === key}
            className={`rounded-t-xl px-4 py-2 text-sm font-semibold transition ${
              tab === key
                ? "bg-white text-brand-800 shadow-sm dark:bg-slate-200/70 dark:text-slate-900"
                : "text-slate-500 hover:text-slate-800 dark:text-slate-400"
            }`}
          >
            {key === "backups" ? t("backup.tabBackups") : t("backup.tabHealth")}
            {key === "health" && (integrity?.unreviewed ?? 0) > 0 ? (
              <span className="ml-1.5 rounded-pill bg-red-100 px-1.5 py-0.5 text-[10px] text-red-700">
                {integrity.unreviewed}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      {loading ? (
        <SkeletonList rows={4} />
      ) : tab === "backups" ? (
        <>
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label={t("backup.status")}>
            <StatusCard
              icon="archive"
              label={t("backup.lastBackup")}
              value={status?.last_backup ? formatDate(status.last_backup.created_at) : t("backup.never")}
              detail={
                status?.last_backup
                  ? `${formatBytes(status.last_backup.size_bytes)} · ${status.last_backup.verified_at ? t("backup.verifiedShort") : t("backup.notVerified")}`
                  : t("backup.noneYet")
              }
              tone={status?.last_backup?.verified_at ? "green" : "slate"}
            />
            <StatusCard
              icon="clock"
              label={t("backup.nextRun")}
              value={status?.next_run ? formatDate(status.next_run) : t("backup.paused")}
              detail={status?.schedule_enabled ? t("backup.scheduled") : t("backup.schedulePaused")}
            />
            <StatusCard
              icon="shield"
              label={t("backup.integrity")}
              value={
                integrity?.critical
                  ? t("backup.criticalCount", { count: integrity.critical })
                  : integrity?.warning
                    ? t("backup.warningCount", { count: integrity.warning })
                    : t("backup.clear")
              }
              detail={
                integrity?.last_run
                  ? t("backup.lastChecked", { time: formatDate(integrity.last_run) })
                  : t("backup.notChecked")
              }
              tone={integrityTone}
            />
            <StatusCard
              icon="archive"
              label={t("backup.freeSpace")}
              value={formatBytes(status?.free_bytes)}
              detail={t("backup.minimumSpace", { size: formatBytes(status?.min_free_bytes) })}
              tone={
                status?.free_bytes != null && status?.min_free_bytes != null && status.free_bytes < status.min_free_bytes
                  ? "red"
                  : "slate"
              }
            />
          </section>

          <section className="card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--hr-line)] px-4 py-3 dark:border-slate-200/60">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  {t("backup.sets")}
                </h2>
                <p className="text-xs text-slate-500">
                  {t("backup.setsHint")}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  ref={fileInput}
                  type="file"
                  accept=".cvobak,application/octet-stream"
                  tabIndex={-1}
                  aria-hidden="true"
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    uploadFile(file);
                  }}
                />
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => fileInput.current?.click()}
                  disabled={uploadProgress !== null}
                >
                  <Icon name="refresh" className="h-4 w-4" />
                  {t("backup.restoreFromFile")}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => latestDownloadable && downloadSet(latestDownloadable)}
                  disabled={!latestDownloadable || busy === `download-${latestDownloadable?.id}`}
                >
                  <Icon name="archive" className="h-4 w-4" />
                  {t("backup.downloadOffline")}
                </button>
              </div>
            </div>

            {uploadProgress !== null ? (
              <div className="border-b border-[var(--hr-line)] px-4 py-3 dark:border-slate-200/60">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                  <span>{t("backup.uploading")}</span>
                  <span>{uploadProgress}%</span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full bg-brand-600 transition-all" style={{ width: `${uploadProgress}%` }} />
                </div>
              </div>
            ) : null}

            {sets.length === 0 ? (
              <EmptyState
                title={t("backup.noSets")}
                description={t("backup.noSetsHint")}
                action={
                  <button type="button" className="btn-primary" onClick={runBackup} disabled={!configured}>
                    {t("backup.runNow")}
                  </button>
                }
              />
            ) : (
              <>
                <div className="hidden overflow-x-auto sm:block">
                  <table className="min-w-full text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500 dark:bg-slate-200/40 dark:text-slate-400">
                      <tr>
                        <th className="px-4 py-2.5">{t("backup.type")}</th>
                        <th className="px-4 py-2.5">{t("backup.created")}</th>
                        <th className="px-4 py-2.5">{t("backup.size")}</th>
                        <th className="px-4 py-2.5">{t("backup.status")}</th>
                        <th className="px-4 py-2.5">{t("backup.targets")}</th>
                        <th className="px-4 py-2.5 text-right">{t("backup.actions")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--hr-line)] dark:divide-slate-200/40">
                      {sets.map((set) => (
                        <tr key={set.id} className="align-top">
                          <td className="px-4 py-3">
                            <p className="font-semibold text-slate-900">{set.type}</p>
                            <p className="break-all text-[11px] text-slate-400">{set.set_id}</p>
                            <p className="text-[11px] text-slate-400">{set.trigger}</p>
                            {set.kept ? <Badge tone="amber">{t("backup.kept")}</Badge> : null}
                          </td>
                          <td className="px-4 py-3 text-slate-600">
                            {formatDate(set.created_at)}
                          </td>
                          <td className="px-4 py-3 text-slate-600">{formatBytes(set.size_bytes)}</td>
                          <td className="px-4 py-3">
                            <Badge tone={set.status === "verified" ? "green" : set.status === "failed" ? "red" : "amber"}>
                              {t(`backup.status_${set.status}`, set.status)}
                            </Badge>
                            {set.error ? <p className="mt-1 max-w-xs text-[11px] text-red-600">{set.error}</p> : null}
                          </td>
                          <td className="px-4 py-3 text-[11px] text-slate-500">
                            {(set.uploaded_targets ?? []).length
                              ? set.uploaded_targets.map((target) => `${target.disk}${target.ok ? "" : " (failed)"}`).join(", ")
                              : "local"}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap justify-end gap-1.5">
                              <button type="button" className="btn-icon" title={t("backup.verify")} aria-label={t("backup.verify")} onClick={() => verifySet(set)} disabled={busy === `verify-${set.id}`}>
                                <Icon name="shield" className="h-4 w-4" />
                              </button>
                              <button type="button" className="btn-icon" title={t("backup.download")} aria-label={t("backup.download")} onClick={() => downloadSet(set)} disabled={!set.downloadable}>
                                <Icon name="archive" className="h-4 w-4" />
                              </button>
                              <button type="button" className="btn-icon" title={set.kept ? t("backup.unkeep") : t("backup.keep")} aria-label={set.kept ? t("backup.unkeep") : t("backup.keep")} onClick={() => toggleKeep(set)}>
                                <Icon name={set.kept ? "check" : "archive"} className="h-4 w-4" />
                              </button>
                              <button type="button" className="btn-icon" title={t("backup.restore")} aria-label={t("backup.restore")} onClick={() => { setRestoreSet(set); resetRestore(); }} disabled={set.status !== "verified"}>
                                <Icon name="refresh" className="h-4 w-4" />
                              </button>
                              <button type="button" className="btn-icon text-red-600" title={t("backup.delete")} aria-label={t("backup.delete")} onClick={() => { setDeleteSet(set); setDeletePassword(""); setDeleteWord(""); }} disabled={set.kept}>
                                <Icon name="trash" className="h-4 w-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <ul className="divide-y divide-[var(--hr-line)] sm:hidden dark:divide-slate-200/40">
                  {sets.map((set) => (
                    <li key={set.id} className="space-y-3 px-4 py-4">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-slate-900">{set.type}</p>
                          <p className="break-all text-[11px] text-slate-400">{set.set_id}</p>
                          <p className="text-xs text-slate-500">{formatDate(set.created_at)} · {formatBytes(set.size_bytes)}</p>
                        </div>
                        <Badge tone={set.status === "verified" ? "green" : set.status === "failed" ? "red" : "amber"}>
                          {t(`backup.status_${set.status}`, set.status)}
                        </Badge>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className="btn-secondary text-xs" onClick={() => verifySet(set)} disabled={busy === `verify-${set.id}`}>
                          {t("backup.verify")}
                        </button>
                        <button type="button" className="btn-secondary text-xs" onClick={() => downloadSet(set)} disabled={!set.downloadable}>
                          {t("backup.download")}
                        </button>
                        <button type="button" className="btn-secondary text-xs" onClick={() => { setRestoreSet(set); resetRestore(); }} disabled={set.status !== "verified"}>
                          {t("backup.restore")}
                        </button>
                        <button type="button" className="btn-secondary text-xs text-red-700" onClick={() => { setDeleteSet(set); setDeletePassword(""); setDeleteWord(""); }} disabled={set.kept}>
                          {t("backup.delete")}
                        </button>
                      </div>
                      {set.error ? <p className="text-xs text-red-600">{set.error}</p> : null}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <section className="card p-4">
            <h2 className="font-display text-base font-semibold text-slate-900">{t("backup.checklist")}</h2>
            <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
              {[
                ["passphrase", t("backup.checkPassphrase")],
                ["remote_target", t("backup.checkRemote")],
                ["verified_backup", t("backup.checkVerified")],
                ["restore_tested", t("backup.checkRestoreTest")],
                ["usb_copy", t("backup.checkUsb")],
              ].map(([key, label]) => (
                <li key={key} className="flex items-start gap-2 text-slate-600">
                  <Icon
                    name={checklist[key] ? "check" : "alert-circle"}
                    className={`mt-0.5 h-4 w-4 shrink-0 ${checklist[key] ? "text-brand-600" : "text-amber-500"}`}
                  />
                  <span>{label}</span>
                </li>
              ))}
            </ul>
          </section>
        </>
      ) : (
        <section className="space-y-4">
          <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">{t("backup.health")}</h2>
              <p className="text-xs text-slate-500">{t("backup.healthHint")}</p>
            </div>
            <button type="button" className="btn-secondary" onClick={runIntegrityCheck} disabled={busy === "integrity"}>
              {busy === "integrity" ? <ButtonSpinner className="border-slate-300 border-t-slate-700" /> : <Icon name="refresh" className="h-4 w-4" />}
              {t("backup.runIntegrity")}
            </button>
          </div>

          {findings.length === 0 ? (
            <EmptyState title={t("backup.noFindings")} description={t("backup.noFindingsHint")} />
          ) : (
            <ul className="space-y-2">
              {findings.map((finding) => (
                <li key={finding.id} className="card p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={finding.severity === "critical" ? "red" : finding.severity === "warning" ? "amber" : "slate"}>
                          {finding.severity}
                        </Badge>
                        <p className="font-semibold text-slate-900">{finding.title}</p>
                        {finding.reviewed_at ? <Badge tone="green">{t("backup.reviewed")}</Badge> : null}
                      </div>
                      <p className="mt-1 text-sm text-slate-600">{finding.detail}</p>
                      <p className="mt-1 text-[11px] text-slate-400">
                        {formatDate(finding.last_seen_at)} · {t("backup.occurrences", { count: finding.occurrences })}
                      </p>
                    </div>
                    {!finding.reviewed_at ? (
                      <button type="button" className="btn-secondary text-xs" onClick={() => reviewFinding(finding)} disabled={busy === `review-${finding.id}`}>
                        {t("backup.markReviewed")}
                      </button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <Modal open={Boolean(restoreSet)} onClose={() => { setRestoreSet(null); resetRestore(); }} title={t("backup.restoreTitle")} contentClassName="max-w-xl" trapFocus>
        {restoreSet ? (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              {t("backup.restoreWarning", { set: restoreSet.set_id })}
            </p>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={restoreDatabase} onChange={(event) => setRestoreDatabase(event.target.checked)} />
                {t("backup.database")}
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={restoreFiles} onChange={(event) => setRestoreFiles(event.target.checked)} />
                {t("backup.files")}
              </label>
            </div>
            <Field id="restore-password" label={t("backup.adminPassword")}>
              <input id="restore-password" type="password" className="field" value={restorePassword} onChange={(event) => setRestorePassword(event.target.value)} autoComplete="current-password" />
            </Field>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn-secondary" onClick={previewRestore} disabled={!restorePassword || busy === "preview"}>
                {t("backup.preview")}
              </button>
              {restorePreview ? (
                <span className="text-xs text-slate-500">
                  {t("backup.previewReady")}
                </span>
              ) : null}
            </div>
            {restorePreview ? (
              <pre className="max-h-52 overflow-auto rounded-xl bg-slate-950 p-3 text-[11px] text-slate-100">
                {JSON.stringify(restorePreview, null, 2)}
              </pre>
            ) : null}
            <Field id="restore-word" label={t("backup.typeToConfirm", { word: "RESTORE" })}>
              <input id="restore-word" className="field" value={restoreWord} onChange={(event) => setRestoreWord(event.target.value)} autoComplete="off" />
            </Field>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => { setRestoreSet(null); resetRestore(); }}>{t("common.cancel")}</button>
              <button type="button" className="btn-danger" onClick={confirmRestore} disabled={!canRestore || busy === "restore"}>
                {busy === "restore" ? <ButtonSpinner /> : <Icon name="refresh" className="h-4 w-4" />}
                {t("backup.restore")}
              </button>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal open={Boolean(deleteSet)} onClose={() => setDeleteSet(null)} title={t("backup.deleteTitle")} contentClassName="max-w-md" trapFocus>
        <div className="space-y-3">
          <p className="text-sm text-slate-600">{t("backup.deleteWarning", { set: deleteSet?.set_id })}</p>
          <Field id="delete-password" label={t("backup.adminPassword")}>
            <input id="delete-password" type="password" className="field" value={deletePassword} onChange={(event) => setDeletePassword(event.target.value)} autoComplete="current-password" />
          </Field>
          <Field id="delete-word" label={t("backup.typeToConfirm", { word: "DELETE" })}>
            <input id="delete-word" className="field" value={deleteWord} onChange={(event) => setDeleteWord(event.target.value)} autoComplete="off" />
          </Field>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setDeleteSet(null)}>{t("common.cancel")}</button>
            <button type="button" className="btn-danger" onClick={confirmDelete} disabled={!canDelete || busy === "delete"}>
              {t("backup.delete")}
            </button>
          </div>
        </div>
      </Modal>

      <Modal open={settingsOpen} onClose={() => setSettingsOpen(false)} title={t("backup.settingsTitle")} contentClassName="max-w-xl" trapFocus>
        {settingsDraft ? (
          <div className="space-y-4">
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" checked={settingsDraft.schedule_enabled} onChange={(event) => setSettingsDraft({ ...settingsDraft, schedule_enabled: event.target.checked })} />
              {t("backup.scheduleEnabled")}
            </label>
            <div className="grid gap-3 sm:grid-cols-3">
              {[
                ["keep_daily", t("backup.keepDaily")],
                ["keep_weekly", t("backup.keepWeekly")],
                ["keep_monthly", t("backup.keepMonthly")],
              ].map(([key, label]) => (
                <Field key={key} id={`settings-${key}`} label={label}>
                  <input id={`settings-${key}`} type="number" min="0" className="field" value={settingsDraft[key]} onChange={(event) => setSettingsDraft({ ...settingsDraft, [key]: Number(event.target.value) })} />
                </Field>
              ))}
            </div>
            <Field id="settings-full-cron" label={t("backup.fullCron")}>
              <input id="settings-full-cron" className="field" value={settingsDraft.full_cron} onChange={(event) => setSettingsDraft({ ...settingsDraft, full_cron: event.target.value })} />
            </Field>
            <Field id="settings-db-cron" label={t("backup.databaseCron")}>
              <input id="settings-db-cron" className="field" value={settingsDraft.database_cron} onChange={(event) => setSettingsDraft({ ...settingsDraft, database_cron: event.target.value })} />
            </Field>
            <p className="text-xs text-slate-500">
              {t("backup.disksHint", { disks: (settingsDraft.disks ?? []).join(", ") })}
            </p>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-200/60 dark:bg-slate-200/40">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-600">{t("backup.passphraseLabel")}</span>
                <Badge tone={configured ? "green" : "amber"}>
                  {configured ? t("backup.passphraseConfigured") : t("backup.passphraseNotConfigured")}
                </Badge>
              </div>
              <p className="mt-1 text-xs text-slate-500">{t("backup.passphraseEnvHint")}</p>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setSettingsOpen(false)}>{t("common.cancel")}</button>
              <button type="button" className="btn-primary" onClick={saveSettings} disabled={busy === "settings"}>{t("common.save")}</button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
