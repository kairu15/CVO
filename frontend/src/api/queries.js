import { useEffect } from "react";
import { QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { notificationsApi } from "./notificationsApi";
import { contactInboxApi } from "./contactInboxApi";
import { monitoringApi } from "./monitoringApi";
import { beneficiariesApi } from "./beneficiariesApi";
import { symptomRulesApi } from "./symptomRulesApi";
import { dashboardApi } from "./dashboardApi";
import { technicianApi } from "./technicianApi";

/**
 * Live data, the polling way.
 *
 * One shared QueryClient; the hooks below re-fetch on an interval AND when
 * the browser tab regains focus. Polling pauses while the tab is hidden —
 * React Query only runs refetchInterval on visible windows, so a background
 * tab stops hammering the server instead of polling into the void.
 *
 * Intervals, chosen per data type:
 *  - notifications (badge + feed): 15s — the live pulse; cheap endpoint.
 *  - monitoring records:           20s — rows change when others act;
 *    20s feels current without 4 requests a minute.
 *  - technician's beneficiary list: 30s — assignments change rarely.
 *  - barangay/purok reference lists: never — they are constants, polled
 *    data would be 100% waste.
 * Everything also refetches on window focus, so switching back to the tab
 * is always current even mid-interval.
 */

export const POLL_INTERVALS = {
  notifications: 15_000,
  monitoring: 20_000,
  beneficiaries: 30_000,
};

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: true,
      retry: 1,
      staleTime: 5_000,
    },
  },
});

/** The unread count behind the bell badge. */
export function useUnreadNotificationsCount(enabled = true) {
  return useQuery({
    queryKey: ["notifications", "unread-count"],
    queryFn: async () => {
      const response = await notificationsApi.unreadCount();
      return response.data?.unread ?? 0;
    },
    refetchInterval: POLL_INTERVALS.notifications,
    enabled,
  });
}

/** The contact-inbox unread badge, shared with the sidebar. */
export function useUnreadContactMessagesCount(enabled = true) {
  return useQuery({
    queryKey: ["contact-messages", "counts"],
    queryFn: () => contactInboxApi.counts(),
    select: (counts) => counts?.unread ?? 0,
    refetchInterval: POLL_INTERVALS.notifications,
    enabled,
  });
}

/**
 * The notification feed, polled.
 *
 * `filter` is "all" (stored events + derived alerts) or "smart" (the daily
 * rule-based flags only). The remaining filters are sent to the API so large
 * stored inboxes are narrowed before pagination; empty values are omitted from
 * the request rather than sent as blank query parameters.
 */
export function useNotificationsFeed(limit = 20, filter = "all", page = 1, filters = {}) {
  const params = { limit, page };

  if (filter !== "all") params.filter = filter;
  for (const key of ["status", "category", "priority", "search", "from", "to"]) {
    if (filters[key]) params[key] = filters[key];
  }

  return useQuery({
    queryKey: ["notifications", "feed", limit, filter, page, params],
    queryFn: () => notificationsApi.list(params),
    refetchInterval: POLL_INTERVALS.notifications,
  });
}

/**
 * Role-scoped monitoring records, polled, optionally bucketed to one month
 * and/or narrowed to a farmer name.
 *
 * The month filter and the name search are SERVER-side query parameters —
 * filtering an already paginated fetch client-side is how a month tab ends
 * up showing a slice of a month (or a search hiding every match on a later
 * page). `month` is "YYYY-MM" or null (all records); `search` is the raw
 * farmer-name term or ""; `page` paginates within the current selection.
 */
export function useMonitoringRecords({
  month = null,
  page = 1,
  search = "",
  animalType = null,
  classificationId = null,
  barangay = null,
  attention = "",
  sort = "date",
  direction = "desc",
  groupBy = null,
  perPage = 50,
  enabled = true,
} = {}) {
  return useQuery({
    queryKey: [
      "monitoring-records",
      {
        month,
        page,
        search,
        animalType,
        classificationId,
        barangay,
        attention,
        sort,
        direction,
        groupBy,
        perPage,
      },
    ],
    queryFn: () =>
      monitoringApi.list({
        // 50 is the server's cap; asking for more only wasted a round trip.
        per_page: perPage,
        ...(month ? { month } : {}),
        ...(search ? { search } : {}),
        ...(animalType ? { animal_type: animalType } : {}),
        ...(classificationId ? { classification_id: classificationId } : {}),
        ...(barangay ? { barangay } : {}),
        ...(attention ? { attention } : {}),
        ...(groupBy ? { group_by: groupBy } : {}),
        sort,
        direction,
        page,
      }),
    refetchInterval: POLL_INTERVALS.monitoring,
    enabled,
    // Switching months paginates through different row sets; without this
    // React Query would render the previous month's rows for one tick.
    placeholderData: (previous) => previous,
  });
}

/** The KPI strip's aggregate, polled slower than the rows it summarizes. */
export function useMonitoringSummary(enabled = true) {
  return useQuery({
    queryKey: ["monitoring-records", "summary"],
    queryFn: () => monitoringApi.summary(),
    refetchInterval: 60_000,
    enabled,
  });
}

/** The distinct months with records, oldest → newest — the tab list. */
export function useMonitoringMonths(enabled = true) {
  return useQuery({
    queryKey: ["monitoring-records", "months"],
    queryFn: () => monitoringApi.months(),
    refetchInterval: POLL_INTERVALS.monitoring,
    enabled,
  });
}

/**
 * The distinct animal types present in the records, alphabetical — the
 * animal-type filter's options. Only types with data appear, and the list is
 * refreshed by the same invalidation as the records, so an import's new types
 * show up immediately.
 */
export function useMonitoringAnimalTypes(enabled = true) {
  return useQuery({
    queryKey: ["monitoring-records", "animal-types"],
    queryFn: () => monitoringApi.animalTypes(),
    refetchInterval: POLL_INTERVALS.monitoring,
    enabled,
  });
}

/**
 * The active health-concern hint rules — matched in the browser while a
 * technician types, so this is NOT polled: the table is small reference data an
 * admin edits rarely, and the form only needs it once per open.
 */
export function useSymptomRules(enabled = true) {
  return useQuery({
    queryKey: ["symptom-rules", "active"],
    queryFn: () => symptomRulesApi.active(),
    staleTime: 5 * 60_000,
    enabled,
  });
}

/** The technician's assigned beneficiaries, polled. */
export function useAssignedBeneficiaries(enabled = true) {
  return useQuery({
    queryKey: ["beneficiaries", "assigned"],
    // `assigned` is a server-side technician filter. The picker used to ask
    // for the city-wide list and rely on local state, which contradicted both
    // the hook name and the "my households" workflow.
    queryFn: () => beneficiariesApi.list({ assigned: 1, per_page: 50 }),
    refetchInterval: POLL_INTERVALS.beneficiaries,
    enabled,
  });
}

/**
 * The technician's task dashboard — plans, assignments, due households and
 * recent activity in one aggregate. Polled on the same 30s cadence as the
 * beneficiary directory; a technician standing in the field sees a plan they
 * completed on another device close within half a minute.
 */
export function useTechnicianDashboard(enabled = true) {
  return useQuery({
    queryKey: ["technician", "dashboard"],
    queryFn: ({ signal }) => technicianApi.dashboard(signal),
    refetchInterval: 30_000,
    enabled,
  });
}

/**
 * The Admin Dashboard Overview — the whole command-center payload in one
 * request. Polled at the server cache's own cadence (60s): faster polling
 * would only re-read the same cached answer, slower would let the "Data as
 * of" stamp drift from what a fresh visit sees.
 */
export function useDashboardOverview(enabled = true) {
  return useQuery({
    queryKey: ["dashboard", "overview"],
    queryFn: ({ signal }) => dashboardApi.overview(signal),
    staleTime: 30_000,
    refetchInterval: 60_000,
    enabled,
  });
}

/** Imperative helpers for post-mutation refreshes (accept, mark-read…). */
export function useInvalidate() {
  const client = useQueryClient();

  return {
    notifications: () => {
      client.invalidateQueries({ queryKey: ["notifications"] });
    },
    monitoring: () => {
      client.invalidateQueries({ queryKey: ["monitoring-records"] });
    },
    // The technician's assigned-farmer picker and every beneficiary-derived
    // view. Needed after a farmer delete, which removes them everywhere —
    // not only from the monitoring table the admin clicked in.
    beneficiaries: () => {
      client.invalidateQueries({ queryKey: ["beneficiaries"] });
    },
    technicianDashboard: () => {
      client.invalidateQueries({ queryKey: ["technician", "dashboard"] });
    },
    // A technician's completed visit feeds the admin command center. Marking
    // the aggregate stale here means the next admin visit refetches instead
    // of showing a snapshot from before the fieldwork.
    adminDashboard: () => {
      client.invalidateQueries({ queryKey: ["dashboard", "overview"] });
    },
  };
}

/** How often legacy (non-React-Query) pages quietly re-fetch in the background. */
export const AUTO_REFRESH_INTERVAL = 30_000;

/**
 * Auto-refresh for the pages that still load data the plain way (local state
 * + a `load()` callback) instead of through React Query. Re-runs `load(true)`
 * on an interval and when the tab regains focus, so rows imported, accepted
 * or logged by other users show up without a manual reload.
 *
 * `load` receives a `quiet` flag: pages use it to skip the skeleton flash and
 * only clear errors when it is a background refresh (`load(false)` stays the
 * loud, first/mutation refresh). Polling pauses while the tab is hidden, and
 * `load` identity changes (filter/search edits) restart the timer.
 */
export function useAutoRefresh(load, { enabled = true, interval = AUTO_REFRESH_INTERVAL } = {}) {
  useEffect(() => {
    if (!enabled) return undefined;

    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") load(true);
    }, interval);

    const onVisible = () => {
      if (document.visibilityState === "visible") load(true);
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load, enabled, interval]);
}

