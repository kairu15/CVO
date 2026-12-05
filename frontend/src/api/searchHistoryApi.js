import { api, ensureCsrfCookie } from "./client";

/**
 * Per-account search history, one list per search bar.
 *
 * The API is always the caller's own list — no user id is sent anywhere —
 * so one account can never read, edit or clear another's history. `context`
 * is the client's stable name for one search bar (e.g. `beneficiaries`), so
 * unrelated pages never share history.
 */
export const searchHistoryApi = {
  /** Every context's terms for the signed-in user. */
  all: async () => {
    const response = await api.get("/api/v1/search-history");
    const data = response.data?.data;

    return data && typeof data === "object" && !Array.isArray(data) ? data : {};
  },

  /** Record one submitted search; returns the context's terms afterward. */
  remember: async (context, term) => {
    await ensureCsrfCookie();
    const response = await api.post("/api/v1/search-history", { context, term });

    return Array.isArray(response.data?.data?.terms) ? response.data.data.terms : [];
  },

  /** Remove one term from a context (or the context when term is omitted). */
  forget: async (context, term) => {
    await ensureCsrfCookie();
    const response = await api.delete("/api/v1/search-history", {
      data: term === undefined ? { context } : { context, term },
    });

    return Array.isArray(response.data?.data?.terms) ? response.data.data.terms : [];
  },

  /** Clear one search bar's history, or every context when none is given. */
  clear: async (context) => {
    await ensureCsrfCookie();
    await api.delete("/api/v1/search-history", {
      data: context ? { context } : {},
    });
  },
};
