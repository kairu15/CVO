import { api, unwrap } from "./client";

/**
 * Archive (recycle bin) API.
 *
 * A deleted household is only reachable through these endpoints: its rows are
 * soft-deleted with one `deletion_batch`, and restore/purge act on that exact
 * batch. Purge is admin-only and needs the literal word DELETE, the row count
 * and the administrator's password.
 */
export const archiveApi = {
  async list(params = {}, signal) {
    const response = await api.get("/api/v1/archive/beneficiaries", {
      params,
      signal,
    });

    const page = unwrap.page(response);

    return {
      ...page,
      retentionDays: response?.data?.retention_days ?? null,
    };
  },

  async get(id, signal) {
    return unwrap(
      await api.get(`/api/v1/archive/beneficiaries/${id}`, { signal }),
    );
  },

  /**
   * Fetch every id matching the current filters, for "select all matching".
   * The normal page only holds 50 rows; this walks the paginator so a bulk
   * restore/purge covers the whole result set, not just the visible page.
   */
  async allMatching(params = {}, signal) {
    const rows = [];
    let page = 1;
    let lastPage = 1;

    do {
      const response = await api.get("/api/v1/archive/beneficiaries", {
        params: { ...params, page, per_page: 100 },
        signal,
      });
      const body = response?.data ?? {};
      const batch = Array.isArray(body.data) ? body.data : [];

      rows.push(...batch);

      lastPage = Number(body.meta?.last_page ?? 1) || 1;
      page += 1;

      // A runaway pager (server ignoring the page) must not loop forever.
      if (page > 20 || batch.length === 0) break;
    } while (page <= lastPage);

    return rows;
  },

  async restore(ids) {
    return unwrap(
      await api.post("/api/v1/archive/beneficiaries/restore", { ids }),
    );
  },

  async purge({ ids, count, confirmation, password }) {
    return unwrap(
      await api.post("/api/v1/archive/beneficiaries/purge", {
        ids,
        count,
        confirmation,
        password,
      }),
    );
  },
};
