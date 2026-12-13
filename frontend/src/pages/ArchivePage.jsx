import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Select } from "../components/Select";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { archiveApi } from "../api/archiveApi";
import { getErrorMessage } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { useBarangays } from "../hooks/useBarangays";
import { useDebouncedValue } from "../hooks/useDebouncedValue";
import { Modal } from "../components/Modal";
import { Icon } from "../components/Icons";
import { SearchField } from "../components/SearchField";
import { SelectAllCheckbox } from "../components/SelectAllCheckbox";
import { PaginationFooter } from "../components/PaginationFooter";
import { EmptyState } from "../components/EmptyState";
import { SkeletonList } from "../components/Skeleton";
import { InlineAlert } from "../components/InlineAlert";
import { ButtonSpinner } from "../components/LoadingSpinner";
import {
  FilterField,
  FilterToolbar,
} from "../components/FilterToolbar";

const COUNT_TYPES = [
  "monitoring_records",
  "health_records",
  "case_notes",
  "field_visits",
  "field_visit_photos",
  "technician_assignments",
  "dispersal_events",
  "vaccinations",
  "field_visit_plans",
  "vaccination_schedule_overrides",
  "animals",
];

const ICON_BUTTON =
  "grid h-8 w-8 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 dark:text-slate-400 dark:hover:bg-slate-200/40 dark:hover:text-slate-200";

const EMPTY_COUNTS = Object.fromEntries([
  ...COUNT_TYPES.map((key) => [key, 0]),
  ["total", 0],
]);

function sumCounts(rows) {
  return rows.reduce((totals, row) => {
    const counts = row?.counts ?? row?.cluster_counts ?? EMPTY_COUNTS;
    const next = { ...totals };

    for (const key of [...COUNT_TYPES, "total"]) {
      next[key] += Number(counts[key] ?? 0);
    }

    return next;
  }, { ...EMPTY_COUNTS });
}

function formatDate(value, withTime = false) {
  if (!value) return "—";

  return new Date(value).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}

function toIsoDay(value) {
  return value || undefined;
}

/**
 * The beneficiary Archive ("recycle bin").
 *
 * Only deleted households appear here, and only an administrator can open the
 * screen. A row can be restored (the household plus the exact records that were
 * deleted in its batch) or permanently erased (every record, current-owned
 * animal and stored photo). Permanent deletion requires typing DELETE and the
 * administrator's password; notifications are already gone and the UI says so.
 */
export default function ArchivePage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [barangays] = useBarangays();

  const searchTerm = params.get("search") ?? "";
  const barangayFilter = params.get("barangay") ?? "";
  const deletedFrom = params.get("deleted_from") ?? "";
  const deletedTo = params.get("deleted_to") ?? "";
  const sort = params.get("sort") === "oldest" ? "oldest" : "newest";
  const page = Math.max(1, Number(params.get("page") ?? "1") || 1);
  const perPage = 25;

  const [searchInput, setSearchInput] = useState(searchTerm);
  const debouncedSearch = useDebouncedValue(searchInput, 300);

  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState(null);
  const [retentionDays, setRetentionDays] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selected, setSelected] = useState(() => new Set());
  const [selectingAll, setSelectingAll] = useState(false);

  const [detailId, setDetailId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState(null);

  const [restoreTarget, setRestoreTarget] = useState(null);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [restoreError, setRestoreError] = useState(null);

  const [purgeTarget, setPurgeTarget] = useState(null);
  const [purgeCounts, setPurgeCounts] = useState(null);
  const [purgeCountsLoading, setPurgeCountsLoading] = useState(false);
  const [purgeBusy, setPurgeBusy] = useState(false);
  const [purgeError, setPurgeError] = useState(null);
  const [confirmation, setConfirmation] = useState("");
  const [password, setPassword] = useState("");

  const rowCache = useRef(new Map());
  const detailCloseRef = useRef(null);

  const canRestore =
    user?.role === "admin" &&
    (user?.permissions ?? []).includes("beneficiaries.archive.restore");
  const canPurge =
    user?.role === "admin" &&
    (user?.permissions ?? []).includes("beneficiaries.archive.purge");

  const filters = useMemo(
    () => ({
      search: searchTerm || undefined,
      barangay: barangayFilter || undefined,
      deleted_from: toIsoDay(deletedFrom),
      deleted_to: toIsoDay(deletedTo),
      sort,
    }),
    [searchTerm, barangayFilter, deletedFrom, deletedTo, sort],
  );

  const updateParams = useCallback(
    (updates, { resetPage = true } = {}) => {
      setSelected(new Set());
      setParams(
        (previous) => {
          const next = new URLSearchParams(previous);

          for (const [key, value] of Object.entries(updates)) {
            if (value === null || value === undefined || value === "") next.delete(key);
            else next.set(key, String(value));
          }

          if (resetPage) next.delete("page");

          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  useEffect(() => {
    const next = debouncedSearch.trim();

    if (next !== searchTerm) updateParams({ search: next || null });
  }, [debouncedSearch, searchTerm, updateParams]);

  const load = useCallback(
    async (signal) => {
      setLoading(true);
      setError(null);

      try {
        const result = await archiveApi.list(
          {
            ...filters,
            page,
            per_page: perPage,
          },
          signal,
        );

        setRows(result.data);
        setMeta(result.meta);
        setRetentionDays(result.retentionDays);

        for (const row of result.data) {
          rowCache.current.set(row.id, row);
        }
      } catch (err) {
        if (err?.code === "ERR_CANCELED" || signal?.aborted) return;
        setError(err);
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [filters, page, perPage],
  );

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);

    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    if (!detailId) return undefined;

    const controller = new AbortController();
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);

    archiveApi
      .get(detailId, controller.signal)
      .then((value) => {
        setDetail(value);
        rowCache.current.set(value.id, { ...rowCache.current.get(value.id), ...value });
      })
      .catch((err) => {
        if (err?.code === "ERR_CANCELED" || controller.signal.aborted) return;
        setDetailError(err);
      })
      .finally(() => {
        if (!controller.signal.aborted) setDetailLoading(false);
      });

    return () => controller.abort();
  }, [detailId]);

  useEffect(() => {
    if (!detailId) return undefined;

    function onKeyDown(event) {
      if (event.key === "Escape") setDetailId(null);
    }

    document.addEventListener("keydown", onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    detailCloseRef.current?.focus();

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [detailId]);

  async function refreshAfterAction() {
    await load();
    // A restore/purge changes the beneficiary list, map, dashboard, reports and
    // analytics at once. Invalidating every query makes each active screen
    // refetch without a manual reload.
    queryClient.invalidateQueries();
  }

  function toggleRow(id) {
    setSelected((previous) => {
      const next = new Set(previous);

      if (next.has(id)) next.delete(id);
      else next.add(id);

      return next;
    });
  }

  function toggleVisible(ids) {
    setSelected((previous) => {
      const next = new Set(previous);
      const allSelected = ids.every((id) => next.has(id));

      for (const id of ids) {
        if (allSelected) next.delete(id);
        else next.add(id);
      }

      return next;
    });
  }

  async function selectEveryMatch() {
    setSelectingAll(true);

    try {
      const matching = await archiveApi.allMatching(filters);
      const capped = matching.slice(0, 500); // the API accepts at most 500 ids

      for (const row of matching) rowCache.current.set(row.id, row);

      setSelected(new Set(capped.map((row) => row.id)));

      if (matching.length > 500) {
        toast.warning(
          t("archive.selectionCapped", { count: 500, total: matching.length }),
        );
      }
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSelectingAll(false);
    }
  }

  function openRestore(ids) {
    setRestoreError(null);
    setRestoreTarget({ ids, count: ids.length });
  }

  async function confirmRestore() {
    if (!restoreTarget?.ids.length) return;

    setRestoreBusy(true);
    setRestoreError(null);

    try {
      const result = await archiveApi.restore(restoreTarget.ids);
      const failed = result?.failed?.length ?? 0;

      setRestoreTarget(null);
      setDetailId(null);
      setSelected(new Set());
      await refreshAfterAction();

      toast.success(
        failed > 0
          ? t("archive.restorePartial", { done: result.done, failed })
          : t("archive.restoreSuccess", { count: result.done }),
      );
    } catch (err) {
      setRestoreError(err);
    } finally {
      setRestoreBusy(false);
    }
  }

  async function openPurge(ids) {
    setPurgeError(null);
    setPurgeCounts(null);
    setConfirmation("");
    setPassword("");
    setPurgeCountsLoading(true);

    try {
      const known = ids.map((id) => rowCache.current.get(id));

      if (known.every(Boolean)) {
        setPurgeCounts(sumCounts(known));
      } else {
        const fetched = await Promise.all(ids.map((id) => archiveApi.get(id)));

        for (const row of fetched) rowCache.current.set(row.id, row);

        setPurgeCounts(sumCounts(fetched));
      }

      setPurgeTarget({ ids, count: ids.length });
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setPurgeCountsLoading(false);
    }
  }

  async function confirmPurge() {
    if (!purgeTarget || confirmation !== "DELETE" || !password) return;

    setPurgeBusy(true);
    setPurgeError(null);

    try {
      const result = await archiveApi.purge({
        ids: purgeTarget.ids,
        count: purgeTarget.count,
        confirmation,
        password,
      });
      const failed = result?.failed?.length ?? 0;

      setPurgeTarget(null);
      setDetailId(null);
      setSelected(new Set());
      await refreshAfterAction();

      toast.success(
        failed > 0
          ? t("archive.purgePartial", { done: result.done, failed })
          : t("archive.purgeSuccess", { count: result.done }),
      );
    } catch (err) {
      setPurgeError(err);
    } finally {
      setPurgeBusy(false);
    }
  }

  function clearFilters() {
    setSearchInput("");
    updateParams({
      search: null,
      barangay: null,
      deleted_from: null,
      deleted_to: null,
      sort: null,
    });
  }

  const hasFilters = Boolean(
    searchTerm || barangayFilter || deletedFrom || deletedTo || sort !== "newest",
  );
  const pagedIds = rows.map((row) => row.id);
  const pageFullySelected =
    pagedIds.length > 0 && pagedIds.every((id) => selected.has(id));
  const hasUnseenMatches =
    pageFullySelected && Number(meta?.total ?? 0) > pagedIds.length;

  const activeFilters = [
    barangayFilter && {
      key: "barangay",
      label: barangayFilter,
      onClear: () => updateParams({ barangay: null }),
    },
    deletedFrom && {
      key: "deleted_from",
      label: `${t("archive.deletedFrom")}: ${deletedFrom}`,
      onClear: () => updateParams({ deleted_from: null }),
    },
    deletedTo && {
      key: "deleted_to",
      label: `${t("archive.deletedTo")}: ${deletedTo}`,
      onClear: () => updateParams({ deleted_to: null }),
    },
  ].filter(Boolean);

  const purgeReady =
    confirmation === "DELETE" && password.length > 0 && !purgeBusy;

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-100 text-brand-800 dark:bg-brand-100/20 dark:text-brand-200">
              <Icon name="archive" className="h-5 w-5" />
            </span>
            <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
              {t("archive.title")}
            </h1>
          </div>
          <p className="mt-1 max-w-2xl text-sm text-slate-500 dark:text-slate-400">
            {t("archive.subtitle")}
          </p>
        </div>

        {retentionDays === 0 ? (
          <span className="rounded-pill bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:bg-slate-200/60 dark:text-slate-500">
            {t("archive.autoPurgeOff")}
          </span>
        ) : retentionDays ? (
          <span className="rounded-pill bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 dark:bg-amber-400/10 dark:text-amber-200">
            {t("archive.retentionNotice", { days: retentionDays })}
          </span>
        ) : null}
      </header>

      <div className="card overflow-hidden">
        <div className="border-b border-[var(--hr-line)] px-4 py-4 sm:px-5 dark:border-slate-200/60">
          <FilterToolbar
            actions={
              <p className="hidden pb-2.5 text-xs font-medium text-slate-500 sm:block dark:text-slate-400">
                {t("archive.archivedCount", { count: meta?.total ?? 0 })}
              </p>
            }
            search={
              <SearchField
                id="archive-search"
                value={searchInput}
                onChange={setSearchInput}
                label={t("archive.searchLabel")}
                placeholder={t("archive.searchPlaceholder")}
                context="archive"
              />
            }
            activeFilters={activeFilters}
            onClearAll={clearFilters}
            onReset={clearFilters}
            collapsible
            title={t("archive.filters")}
          >
            <FilterField label={t("archive.barangay")} htmlFor="archive-barangay">
              <Select
                id="archive-barangay"
                className="field"
                value={barangayFilter}
                onChange={(event) => updateParams({ barangay: event.target.value })}
              >
                <option value="">{t("archive.allBarangays")}</option>
                {barangays.map((barangay) => (
                  <option key={barangay.name} value={barangay.name}>
                    {barangay.name}
                  </option>
                ))}
              </Select>
            </FilterField>

            <FilterField label={t("archive.deletedFrom")} htmlFor="archive-from">
              <input
                id="archive-from"
                type="date"
                className="field"
                value={deletedFrom}
                max={deletedTo || undefined}
                onChange={(event) => updateParams({ deleted_from: event.target.value })}
              />
            </FilterField>

            <FilterField label={t("archive.deletedTo")} htmlFor="archive-to">
              <input
                id="archive-to"
                type="date"
                className="field"
                value={deletedTo}
                min={deletedFrom || undefined}
                onChange={(event) => updateParams({ deleted_to: event.target.value })}
              />
            </FilterField>

            <FilterField label={t("archive.sort")} htmlFor="archive-sort">
              <Select
                id="archive-sort"
                className="field"
                value={sort}
                onChange={(event) => updateParams({ sort: event.target.value })}
              >
                <option value="newest">{t("archive.sortNewest")}</option>
                <option value="oldest">{t("archive.sortOldest")}</option>
              </Select>
            </FilterField>
          </FilterToolbar>
        </div>

        {selected.size > 0 && (
          <div
            role="region"
            aria-label={t("archive.bulkActions")}
            className="flex flex-wrap items-center gap-2 border-b border-[var(--hr-line)] bg-brand-50/60 px-4 py-2.5 dark:border-slate-200/60 dark:bg-brand-100/40"
          >
            <span className="text-xs font-semibold text-brand-900">
              {t("archive.selected", { count: selected.size })}
            </span>

            <div className="ml-auto flex flex-wrap items-center gap-2">
              {hasUnseenMatches && !selectingAll && (
                <button
                  type="button"
                  className="rounded-pill px-3 py-1.5 text-xs font-semibold text-brand-800 underline decoration-brand-300 underline-offset-2"
                  onClick={selectEveryMatch}
                >
                  {t("archive.selectAllMatching", { count: meta?.total ?? 0 })}
                </button>
              )}

              {canRestore && (
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded-pill bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm ring-1 ring-slate-200 transition hover:bg-slate-50 dark:bg-slate-100 dark:text-slate-800"
                  onClick={() => openRestore([...selected])}
                >
                  <Icon name="refresh" className="h-3.5 w-3.5" />
                  {t("archive.restoreSelected", { count: selected.size })}
                </button>
              )}

              {canPurge && (
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded-pill bg-danger px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-danger-hover"
                  onClick={() => openPurge([...selected])}
                >
                  <Icon name="trash" className="h-3.5 w-3.5" />
                  {t("archive.purgeSelected", { count: selected.size })}
                </button>
              )}

              <button
                type="button"
                className="rounded-pill px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-white"
                onClick={() => setSelected(new Set())}
              >
                {t("archive.clearSelection")}
              </button>
            </div>
          </div>
        )}

        {error ? (
          <div className="space-y-3 p-6">
            <InlineAlert tone="error" message={getErrorMessage(error)} />
            <button type="button" className="btn-secondary" onClick={() => load()}>
              {t("archive.retry")}
            </button>
          </div>
        ) : loading ? (
          <SkeletonList rows={6} className="space-y-3 p-6" rowClassName="h-12" />
        ) : rows.length === 0 ? (
          <EmptyState
            title={hasFilters ? t("archive.noResultsTitle") : t("archive.emptyTitle")}
            description={
              hasFilters
                ? t("archive.noResultsDescription")
                : t("archive.emptyDescription")
            }
            action={
              hasFilters ? (
                <button type="button" className="btn-secondary" onClick={clearFilters}>
                  {t("archive.clearFilters")}
                </button>
              ) : null
            }
          />
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead className="border-b border-[var(--hr-line)] bg-slate-50/70 text-[11px] tracking-wide text-slate-500 uppercase dark:border-slate-200/60 dark:bg-slate-200/30 dark:text-slate-400">
                  <tr>
                    <th className="w-10 px-4 py-3">
                      <SelectAllCheckbox
                        ids={pagedIds}
                        selected={selected}
                        onToggleAll={toggleVisible}
                        label={t("archive.selectPage")}
                      />
                    </th>
                    <th className="px-4 py-3">{t("archive.farmer")}</th>
                    <th className="px-4 py-3">{t("archive.barangay")}</th>
                    <th className="px-4 py-3">{t("archive.animal")}</th>
                    <th className="px-4 py-3">{t("archive.deletedBy")}</th>
                    <th className="px-4 py-3">{t("archive.deletedOn")}</th>
                    <th className="px-4 py-3">{t("archive.purgesIn")}</th>
                    <th className="px-4 py-3">{t("archive.records")}</th>
                    <th className="px-4 py-3 text-right">{t("archive.actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--hr-line)] dark:divide-[var(--hr-line)]">
                  {rows.map((row) => (
                    <tr
                      key={row.id}
                      className="align-top transition hover:bg-slate-50/70 dark:hover:bg-slate-200/20"
                    >
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          className="mt-1 h-4 w-4 rounded accent-brand-700"
                          checked={selected.has(row.id)}
                          onChange={() => toggleRow(row.id)}
                          aria-label={t("archive.selectRow", { name: row.name })}
                        />
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          className="text-left font-semibold text-slate-900 hover:text-brand-800 hover:underline dark:text-white"
                          onClick={() => setDetailId(row.id)}
                        >
                          {row.name}
                        </button>
                        <p className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-slate-500">
                          <span className="font-mono tabular-nums">#{row.id}</span>
                          <span aria-hidden="true">·</span>
                          <span>{t("archive.daysInArchive", { count: row.days_in_archive ?? 0 })}</span>
                        </p>
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                        {row.barangay || "—"}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                        {row.animal_type || "—"}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                        {row.deleted_by}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-slate-600 dark:text-slate-400">
                        {formatDate(row.deleted_at, true)}
                      </td>
                      <td className="px-4 py-3">
                        <PurgeCountdown row={row} t={t} />
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                        {row.total_records}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            className={ICON_BUTTON}
                            title={t("archive.view")}
                            aria-label={t("archive.view")}
                            onClick={() => setDetailId(row.id)}
                          >
                            <Icon name="eye" className="h-4 w-4" />
                          </button>

                          {canRestore && (
                            <button
                              type="button"
                              className={ICON_BUTTON}
                              title={t("archive.restore")}
                              aria-label={t("archive.restore")}
                              onClick={() => openRestore([row.id])}
                            >
                              <Icon name="refresh" className="h-4 w-4" />
                            </button>
                          )}

                          {canPurge && (
                            <button
                              type="button"
                              className={`${ICON_BUTTON} text-danger hover:bg-red-50`}
                              title={t("archive.purge")}
                              aria-label={t("archive.purge")}
                              onClick={() => openPurge([row.id])}
                            >
                              <Icon name="trash" className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="divide-y divide-[var(--hr-line)] md:hidden dark:divide-[var(--hr-line)]">
              {rows.map((row) => (
                <article key={row.id} className="p-4">
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      className="mt-1 h-4 w-4 rounded accent-brand-700"
                      checked={selected.has(row.id)}
                      onChange={() => toggleRow(row.id)}
                      aria-label={t("archive.selectRow", { name: row.name })}
                    />
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        className="text-left font-semibold text-slate-900 dark:text-white"
                        onClick={() => setDetailId(row.id)}
                      >
                        {row.name}
                      </button>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {row.barangay || "—"} · {row.animal_type || "—"}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-500">
                        {t("archive.deletedMeta", {
                          by: row.deleted_by,
                          date: formatDate(row.deleted_at),
                        })}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                        <PurgeCountdown row={row} t={t} />
                        <span>·</span>
                        <span>{t("archive.recordCount", { count: row.total_records })}</span>
                      </div>

                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          className="btn-secondary px-3 py-1.5 text-xs"
                          onClick={() => setDetailId(row.id)}
                        >
                          {t("archive.view")}
                        </button>
                        {canRestore && (
                          <button
                            type="button"
                            className="btn-secondary px-3 py-1.5 text-xs"
                            onClick={() => openRestore([row.id])}
                          >
                            {t("archive.restore")}
                          </button>
                        )}
                        {canPurge && (
                          <button
                            type="button"
                            className="rounded-pill bg-danger px-3 py-1.5 text-xs font-semibold text-white"
                            onClick={() => openPurge([row.id])}
                          >
                            {t("archive.purge")}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </article>
              ))}
            </div>

            <PaginationFooter
              meta={meta}
              shown={rows.length}
              noun={t("archive.household")}
              plural={t("archive.households")}
              onPageChange={(next) => updateParams({ page: next }, { resetPage: false })}
            />
          </>
        )}
      </div>

      {detailId && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <button
            type="button"
            className="absolute inset-0 bg-slate-950/40 backdrop-blur-[1px]"
            aria-label={t("archive.closeDetail")}
            onClick={() => setDetailId(null)}
          />

          <aside
            role="dialog"
            aria-modal="true"
            aria-label={t("archive.detailTitle")}
            className="relative flex h-full w-full max-w-lg flex-col overflow-y-auto bg-white shadow-2xl dark:bg-slate-900"
          >
            <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-[var(--hr-line)] bg-white px-5 py-4 dark:border-slate-200/60 dark:bg-slate-900">
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                {t("archive.detailTitle")}
              </h2>
              <button
                ref={detailCloseRef}
                type="button"
                className={ICON_BUTTON}
                onClick={() => setDetailId(null)}
                aria-label={t("archive.close")}
              >
                <Icon name="close" className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-5 p-5">
              {detailLoading ? (
                <SkeletonList rows={5} className="space-y-3" />
              ) : detailError ? (
                <InlineAlert tone="error" message={getErrorMessage(detailError)} />
              ) : detail ? (
                <>
                  <div>
                    <p className="text-lg font-semibold text-slate-900 dark:text-white">
                      {detail.name}
                    </p>
                    <p className="mt-0.5 text-sm text-slate-500">
                      {detail.barangay || "—"} · {detail.animal_type || "—"}
                    </p>
                    <dl className="mt-3 grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <dt className="text-slate-500">{t("archive.deletedBy")}</dt>
                        <dd className="mt-0.5 font-semibold text-slate-800 dark:text-slate-200">
                          {detail.deleted_by}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">{t("archive.deletedOn")}</dt>
                        <dd className="mt-0.5 font-semibold text-slate-800 dark:text-slate-200">
                          {formatDate(detail.deleted_at, true)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">{t("archive.daysInArchiveLabel")}</dt>
                        <dd className="mt-0.5 font-semibold text-slate-800 dark:text-slate-200">
                          {detail.days_in_archive ?? 0}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">{t("archive.purgesIn")}</dt>
                        <dd className="mt-0.5 font-semibold text-slate-800 dark:text-slate-200">
                          {detail.purges_in_days === null
                            ? t("archive.noAutoPurge")
                            : t("archive.purgesInDays", { count: detail.purges_in_days })}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  <section>
                    <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                      {t("archive.whatRestored")}
                    </h3>
                    <p className="mt-1 text-xs text-slate-500">
                      {t("archive.restoreCountNote", { count: detail.restore_total })}
                    </p>
                    <CountTable counts={detail.restore_counts} t={t} />
                  </section>

                  <section>
                    <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                      {t("archive.whatErased")}
                    </h3>
                    <p className="mt-1 text-xs text-slate-500">
                      {t("archive.purgeCountNote", { count: detail.total_records })}
                    </p>
                    <CountTable counts={detail.counts} t={t} />
                  </section>

                  <InlineAlert
                    tone="warning"
                    message={t("archive.notificationsLost")}
                  />

                  <p className="text-xs text-slate-500">{t("archive.ownershipNote")}</p>

                  <div className="flex flex-wrap gap-2 border-t border-[var(--hr-line)] pt-4 dark:border-slate-200/60">
                    {canRestore && (
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() => openRestore([detail.id])}
                      >
                        {t("archive.restore")}
                      </button>
                    )}
                    {canPurge && (
                      <button
                        type="button"
                        className="inline-flex items-center gap-1.5 rounded-pill bg-danger px-4 py-2 text-sm font-semibold text-white hover:bg-danger-hover"
                        onClick={() => openPurge([detail.id])}
                      >
                        <Icon name="trash" className="h-4 w-4" />
                        {t("archive.purge")}
                      </button>
                    )}
                  </div>
                </>
              ) : null}
            </div>
          </aside>
        </div>
      )}

      <Modal
        open={Boolean(restoreTarget)}
        title={t("archive.restoreTitle", { count: restoreTarget?.count ?? 0 })}
        onClose={() => !restoreBusy && setRestoreTarget(null)}
        closeDisabled={restoreBusy}
      >
        <div className="space-y-3 text-sm text-slate-600 dark:text-slate-400">
          <p>{t("archive.restoreBody", { count: restoreTarget?.count ?? 0 })}</p>
          <InlineAlert tone="info" message={t("archive.restoreDetail")} />
          <InlineAlert tone="warning" message={t("archive.notificationsLost")} />
          {restoreError && (
            <InlineAlert tone="error" message={getErrorMessage(restoreError)} />
          )}
          <p className="text-xs text-slate-500">{t("archive.restoreCollisionNote")}</p>
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setRestoreTarget(null)}
            disabled={restoreBusy}
          >
            {t("archive.cancel")}
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={confirmRestore}
            disabled={restoreBusy}
          >
            {restoreBusy ? (
              <>
                <ButtonSpinner />
                {t("archive.restoring")}
              </>
            ) : (
              t("archive.restoreConfirm", { count: restoreTarget?.count ?? 0 })
            )}
          </button>
        </div>
      </Modal>

      <Modal
        open={Boolean(purgeTarget)}
        title={t("archive.purgeTitle", { count: purgeTarget?.count ?? 0 })}
        onClose={() => !purgeBusy && setPurgeTarget(null)}
        closeDisabled={purgeBusy}
        contentClassName="max-w-xl"
      >
        <div className="space-y-4 text-sm text-slate-600 dark:text-slate-400">
          <InlineAlert
            tone="error"
            message={`${t("archive.purgeWarning")} ${t("archive.purgeBody")}`}
          />

          {purgeCountsLoading ? (
            <SkeletonList rows={3} className="space-y-2" rowClassName="h-8" />
          ) : purgeCounts ? (
            <CountTable counts={purgeCounts} t={t} />
          ) : null}

          <p className="text-xs text-slate-500">{t("archive.ownershipNote")}</p>

          <div>
            <label htmlFor="archive-confirm" className="filter-label">
              {t("archive.typeDeleteLabel")}
            </label>
            <input
              id="archive-confirm"
              className="field"
              autoComplete="off"
              placeholder="Type DELETE to confirm"
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              aria-describedby="archive-confirm-hint"
            />
            <p id="archive-confirm-hint" className="mt-1 text-[11px] text-slate-500">
              {t("archive.typeDeleteHint")}
            </p>
          </div>

          <div>
            <label htmlFor="archive-password" className="filter-label">
              {t("archive.passwordLabel")}
            </label>
            <input
              id="archive-password"
              type="password"
              className="field"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={t("archive.passwordPlaceholder")}
            />
          </div>

          {purgeError && (
            <InlineAlert tone="error" message={getErrorMessage(purgeError)} />
          )}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setPurgeTarget(null)}
            disabled={purgeBusy}
          >
            {t("archive.cancel")}
          </button>
          <button
            type="button"
            className="inline-flex items-center gap-2 rounded-pill bg-danger px-4 py-2 text-sm font-semibold text-white transition hover:bg-danger-hover disabled:cursor-not-allowed disabled:opacity-50"
            onClick={confirmPurge}
            disabled={!purgeReady}
          >
            {purgeBusy ? <ButtonSpinner /> : <Icon name="trash" className="h-4 w-4" />}
            {purgeBusy ? t("archive.purging") : t("archive.purgeConfirm")}
          </button>
        </div>
      </Modal>
    </div>
  );
}

function PurgeCountdown({ row, t }) {
  if (row.purges_in_days === null) {
    return <span className="text-slate-500">{t("archive.noAutoPurge")}</span>;
  }

  const due = row.purges_in_days <= 0;

  return (
    <span
      className={
        due
          ? "font-semibold text-danger"
          : "font-medium text-slate-600 dark:text-slate-400"
      }
    >
      {due
        ? t("archive.purgeDue")
        : t("archive.purgesInDays", { count: row.purges_in_days })}
    </span>
  );
}

function CountTable({ counts, t }) {
  if (!counts) return null;

  return (
    <dl className="mt-2 divide-y divide-[var(--hr-line)] rounded-xl border border-[var(--hr-line)] dark:divide-[var(--hr-line)] dark:border-slate-200/60">
      {COUNT_TYPES.map((key) => (
        <div key={key} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
          <dt className="text-slate-600 dark:text-slate-400">
            {t(`archive.recordTypes.${key}`)}
          </dt>
          <dd className="font-semibold text-slate-900 dark:text-white">
            {counts[key] ?? 0}
          </dd>
        </div>
      ))}
      <div className="flex items-center justify-between gap-3 bg-slate-50 px-3 py-2 text-xs dark:bg-slate-200/20">
        <dt className="font-semibold text-slate-800 dark:text-slate-200">
          {t("archive.totalRecords")}
        </dt>
        <dd className="font-bold text-slate-900 dark:text-white">
          {counts.total ?? 0}
        </dd>
      </div>
    </dl>
  );
}
