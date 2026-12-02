import { api, ensureCsrfCookie, unwrap } from "./client";

/**
 * Office SMTP configuration. The password is write-only: `get` returns
 * `has_password`, never the credential itself.
 */
export const emailSettingsApi = {
  get: async () => {
    const response = await api.get("/api/v1/admin/email-settings");

    return unwrap(response);
  },

  save: async (values) => {
    await ensureCsrfCookie();
    const response = await api.patch("/api/v1/admin/email-settings", values);

    return { data: unwrap(response), message: response.data?.message };
  },

  test: async (values) => {
    await ensureCsrfCookie();
    const response = await api.post("/api/v1/admin/email-settings/test", values);

    return { data: unwrap(response), message: response.data?.message };
  },
};
