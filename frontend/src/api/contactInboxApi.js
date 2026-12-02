import { api, ensureCsrfCookie, unwrap, unwrapPage } from "./client";

/**
 * Administrative contact inbox. The list response is `{ data, meta }`; meta
 * carries the tab counts so the page and its badges read one source.
 */
export const contactInboxApi = {
  list: async (params = {}) => {
    const response = await api.get("/api/v1/admin/contact-messages", { params });

    return unwrapPage(response);
  },

  counts: async () => {
    const response = await api.get("/api/v1/admin/contact-messages/counts");

    return unwrap(response);
  },

  show: async (id) => {
    const response = await api.get(`/api/v1/admin/contact-messages/${id}`);

    return unwrap(response);
  },

  setStatus: async (id, status) => {
    await ensureCsrfCookie();
    const response = await api.patch(`/api/v1/admin/contact-messages/${id}/status`, { status });

    return unwrap(response);
  },

  reply: async (id, payload) => {
    await ensureCsrfCookie();
    const response = await api.post(`/api/v1/admin/contact-messages/${id}/reply`, payload);

    return unwrap(response);
  },

  retry: async (deliveryLogId) => {
    await ensureCsrfCookie();
    const response = await api.post(`/api/v1/admin/email-delivery-logs/${deliveryLogId}/retry`);

    return unwrap(response);
  },
};
