import { api, unwrap } from "./client";

const BASE = "/api/v1/admin/backups";

/** Admin backup & recovery endpoints. */
export const backupApi = {
  async list(params = {}) {
    const response = await api.get(BASE, { params });
    const body = response.data ?? {};
    return {
      ...(body.data ?? {}),
      meta: body.data?.meta ?? body.meta ?? null,
    };
  },

  async run(type = "full") {
    return unwrap(await api.post(`${BASE}/run`, { type }));
  },

  async verify(id, restoreTest = false) {
    return unwrap(await api.post(`${BASE}/${id}/verify`, { restore_test: restoreTest }));
  },

  async keep(id, kept) {
    return unwrap(await api.patch(`${BASE}/${id}/keep`, { kept }));
  },

  async remove(id, password) {
    return unwrap(await api.delete(`${BASE}/${id}`, { data: { password, confirmation: "DELETE" } }));
  },

  async restore(id, payload) {
    return unwrap(await api.post(`${BASE}/${id}/restore`, payload));
  },

  async settings() {
    return unwrap(await api.get(`${BASE}/settings`));
  },

  async updateSettings(payload) {
    return unwrap(await api.patch(`${BASE}/settings`, payload));
  },

  async runIntegrity() {
    return unwrap(await api.post(`${BASE}/integrity/run`));
  },

  async reviewFinding(id) {
    return unwrap(await api.patch(`${BASE}/findings/${id}/review`));
  },

  async download(id) {
    const response = await api.get(`${BASE}/${id}/download`, { responseType: "blob" });
    return {
      blob: response.data,
      checksum: response.headers?.["x-backup-sha256"] ?? null,
      disposition: response.headers?.["content-disposition"] ?? "",
    };
  },

  /**
   * Chunked upload: the server stages bytes, verifies the zip header and only
   * then registers the set. A 4-8 MiB chunk stays under PHP's 10/12 MiB limits.
   */
  async uploadFile(file, onProgress = () => {}) {
    const init = unwrap(
      await api.post(`${BASE}/upload/init`, { filename: file.name, size: file.size }),
    );
    const chunkBytes = init.chunk_bytes || 4 * 1024 * 1024;
    let offset = 0;

    while (offset < file.size) {
      const slice = file.slice(offset, Math.min(file.size, offset + chunkBytes));
      const form = new FormData();
      form.append("offset", String(offset));
      form.append("chunk", slice, file.name);
      const response = await api.post(`${BASE}/upload/${init.upload_id}/chunk`, form, {
        timeout: 120_000,
      });
      offset = unwrap(response).received_bytes;
      onProgress(Math.min(99, Math.round((offset / file.size) * 100)));
    }

    onProgress(100);
    return unwrap(await api.post(`${BASE}/upload/${init.upload_id}/complete`));
  },
};
