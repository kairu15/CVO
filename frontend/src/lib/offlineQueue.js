import { fieldVisitsApi } from "../api/fieldVisitsApi";
import { caseNotesApi } from "../api/caseNotesApi";
import { healthRecordsApi } from "../api/healthRecordsApi";
import { monitoringApi } from "../api/monitoringApi";
import { beneficiariesApi } from "../api/beneficiariesApi";
import { dispersalApi } from "../api/dispersalApi";
import { animalOwnershipApi } from "../api/animalOwnershipApi";
import { syncApi } from "../api/syncApi";
import { withOfflineQueuedAt } from "../api/client";

/**
 * Offline submission queue.
 *
 * Field technicians and veterinarians work where there is no signal, so a
 * submission must never be lost to a dead connection. When a form cannot reach
 * the API it hands its payload to this queue instead of failing: the item sits
 * in IndexedDB (survives reload, backgrounded tab, app restart) and is replayed
 * in order when connectivity returns.
 *
 * Design notes:
 *
 *  - **Ordered, sequential replay.** Items flush oldest-first, one at a time,
 *    so a photo upload cannot overtake the visit it belongs to.
 *  - **Partial failure is preserved, not swallowed.** A server rejection
 *    (422/403/…) marks only that item `error` and the pass continues with the
 *    rest — one bad record never blocks the queue. A failed item is NOT retried
 *    automatically; it waits for the technician's explicit "Retry", so an
 *    invalid payload cannot hammer the server.
 *  - **A transport failure stops the pass.** When an item fails because the
 *    network (or session) is gone, the remaining items are left untouched and
 *    pending — retrying the rest immediately would just fail the same way.
 *  - **Conflict-aware edits.** A queued EDIT of an existing record is checked
 *    against the server before it is applied: if the record changed after the
 *    item was queued, the item parks in `conflict` and the technician decides
 *    (overwrite, last-write-wins — or keep the server's version). Creates are
 *    append-only and never conflict. Every conflict is logged for audit.
 *  - **Two-phase field visits.** A visit is created first, then its photo is
 *    uploaded. The created id is persisted immediately, so a later photo
 *    failure retries only the upload instead of creating a duplicate visit.
 *
 * The IndexedDB adapter is the only browser-specific part and is replaceable —
 * tests inject an in-memory adapter via `__setStoreForTests`.
 */

const DB_NAME = "cvo-offline-queue";
const DB_VERSION = 1;
const STORE_NAME = "submissions";

/* ------------------------------------------------------------------ *
 * Storage adapters
 * ------------------------------------------------------------------ */

/** Real browser storage: IndexedDB (Blob-friendly, unlike localStorage). */
function createIndexedDbStore() {
  let dbPromise = null;

  const open = () => {
    if (dbPromise) return dbPromise;

    dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") {
        reject(new Error("IndexedDB is not available in this environment"));
        return;
      }

      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "id", autoIncrement: true });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    return dbPromise;
  };

  const run = (mode, work) =>
    open().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_NAME, mode);
          const store = tx.objectStore(STORE_NAME);
          const request = work(store);

          if (request) request.onsuccess = () => resolve(request.result);
          tx.oncomplete = () => resolve(request ? request.result : undefined);
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        }),
    );

  return {
    getAll: () => run("readonly", (store) => store.getAll()),
    add: (item) => run("readwrite", (store) => store.add(item)),
    put: (item) => run("readwrite", (store) => store.put(item)),
    remove: (id) => run("readwrite", (store) => store.delete(id)),
  };
}

/** In-memory adapter — same contract, used by tests (no IndexedDB in jsdom). */
export function createMemoryStore() {
  let sequence = 1;
  const rows = new Map();

  return {
    getAll: async () => [...rows.values()],
    add: async (item) => {
      const id = sequence++;
      rows.set(id, { ...item, id });
      return id;
    },
    put: async (item) => {
      rows.set(item.id, { ...item });
    },
    remove: async (id) => {
      rows.delete(id);
    },
  };
}

let store = null;

const backing = () => (store ??= createIndexedDbStore());

/** Swap the storage adapter. Test-only. */
export function __setStoreForTests(next) {
  store = next;
}

/* ------------------------------------------------------------------ *
 * Change notification
 * ------------------------------------------------------------------ */

const listeners = new Set();

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notify() {
  for (const listener of listeners) listener();
}

/* ------------------------------------------------------------------ *
 * Queue operations
 * ------------------------------------------------------------------ */

/**
 * Add a submission to the queue.
 *
 * @param {object} entry
 * @param {string} entry.kind      "field-visit" | "case-note" | "health-record" |
 *                                 "monitoring" | "beneficiary" | "dispersal"
 * @param {"create"|"update"} [entry.mode]  creates are append-only; updates can conflict
 * @param {object|null} entry.payload  request body for the create/update call
 * @param {object|null} [entry.photo]  { blob, meta } for photo-bearing items
 * @param {number|null} [entry.serverId] the record an UPDATE targets (or a known create id)
 * @param {string|null} [entry.label]  human label for the pending-sync list
 * @param {number|null} [entry.userId] the authenticated technician who queued it
 * @returns {Promise<number>} the queue row id
 */
export async function enqueue({
  kind,
  mode = "create",
  payload,
  photo = null,
  serverId = null,
  label = null,
  userId = null,
}) {
  const id = await backing().add({
    kind,
    mode,
    payload,
    photo,
    serverId,
    label,
    userId,
    status: "pending",
    error: null,
    attempts: 0,
    // Set when the technician explicitly chose their offline version.
    resolve: null,
    // Filled when a conflict is detected: which record changed and when.
    conflict: null,
    createdAt: new Date().toISOString(),
  });

  notify();
  return id;
}

/** Every queued submission, oldest first. */
export async function getQueue() {
  const rows = await backing().getAll();
  return rows.sort((a, b) => a.id - b.id);
}

async function getItem(id) {
  const rows = await backing().getAll();
  return rows.find((candidate) => candidate.id === id) ?? null;
}

async function patch(id, changes) {
  const row = await getItem(id);
  if (!row) return;

  await backing().put({ ...row, ...changes });
  notify();
}

/** Clear an item's error so the next flush retries it. */
export const markPending = (id) => patch(id, { status: "pending", error: null, attempts: 0 });

/** Drop an item without sending it. */
export async function discard(id) {
  await backing().remove(id);
  notify();
}

/* ------------------------------------------------------------------ *
 * Flush
 * ------------------------------------------------------------------ */

/**
 * A request that never reached the server (axios has no `response`). The
 * device is offline or the API is unreachable — retryable, not the user's
 * fault. A 401 is treated the same way: the session lapsed, so hold the item
 * rather than flagging it as bad data.
 */
export function isNetworkError(error) {
  return !error?.response;
}

function isRetryable(error) {
  return isNetworkError(error) || error?.response?.status === 401;
}

/** Laravel validation / server wording, or an offline note for transport errors. */
function messageOf(error) {
  const data = error?.response?.data;

  if (data?.errors && typeof data.errors === "object") {
    const first = Object.values(data.errors)[0];
    if (Array.isArray(first) && first.length > 0) return first[0];
  }
  if (data?.message) return data.message;
  if (!error?.response) return "No connection — will retry automatically.";

  return error?.message ?? "Sync failed.";
}

/**
 * How each queued kind is replayed. `apply` may throw; the flush loop decides
 * whether that is a per-item failure or a reason to stop. A consumer that
 * targets an existing record also exposes `currentUpdatedAt`, which is what
 * makes conflict detection possible for edits.
 */
const consumers = {
  "field-visit": {
    conflictEntity: "field_visit",
    async apply(item, helpers) {
      if (item.mode === "update") {
        await fieldVisitsApi.update(item.serverId, item.payload);

        if (item.photo?.blob) {
          await fieldVisitsApi.uploadPhoto(item.serverId, item.photo.blob, item.photo.meta ?? {});
        }
        return;
      }

      let serverId = item.serverId;

      if (!serverId) {
        const created = await fieldVisitsApi.create(item.payload);
        serverId = created.id;
        // Persist before the photo step: if the upload then fails, the retry
        // reuses this id instead of creating a second visit.
        await helpers.patch(item.id, { serverId });
      }

      if (item.photo?.blob) {
        await fieldVisitsApi.uploadPhoto(serverId, item.photo.blob, item.photo.meta ?? {});
      }
    },
    async currentUpdatedAt(item) {
      return (await fieldVisitsApi.get(item.serverId))?.updated_at ?? null;
    },
  },

  "case-note": {
    conflictEntity: "case_note",
    async apply(item) {
      if (item.mode === "update") {
        return caseNotesApi.update(item.serverId, item.payload);
      }
      return caseNotesApi.create(item.payload);
    },
    async currentUpdatedAt(item) {
      return (await caseNotesApi.get(item.serverId))?.updated_at ?? null;
    },
  },

  "health-record": {
    conflictEntity: "health_record",
    async apply(item) {
      if (item.mode === "update") {
        return healthRecordsApi.update(item.serverId, item.payload);
      }
      return healthRecordsApi.create(item.payload);
    },
    async currentUpdatedAt(item) {
      return (await healthRecordsApi.get(item.serverId))?.updated_at ?? null;
    },
  },

  monitoring: {
    conflictEntity: "monitoring_record",
    async apply(item) {
      if (item.mode === "update") {
        return monitoringApi.update(item.serverId, item.payload);
      }
      return monitoringApi.create(item.payload);
    },
    async currentUpdatedAt(item) {
      return (await monitoringApi.get(item.serverId))?.updated_at ?? null;
    },
  },

  beneficiary: {
    async apply(item) {
      return beneficiariesApi.create(item.payload);
    },
  },

  dispersal: {
    async apply(item) {
      return dispersalApi.create(item.payload);
    },
  },

  /**
   * Ownership-chain actions (re-disperse / return / pass on).
   *
   * These are EDITS of an animal's chain, so they carry the `base_event_id`
   * the technician saw when they queued the item. If the chain moved on —
   * another device, or an admin backfilling — the server answers 409
   * `stale_event`; `conflictStatuses` below parks the item as a CONFLICT
   * instead of applying it, exactly as the brief requires.
   *
   * `rebaseConflict` is what makes "keep mine" meaningful here: rather than
   * replaying the stale token (which would 409 forever), it re-reads the
   * animal's current latest event and re-arms the SAME intended handover on
   * top of the state the server actually has.
   */
  "animal-ownership": {
    conflictEntity: "animal_ownership_event",
    conflictStatuses: [409],
    async apply(item) {
      const { action, animalId, payload } = item.payload;

      if (action === "disperse") return animalOwnershipApi.disperse(payload);
      if (action === "redisperse") return animalOwnershipApi.redisperse(animalId, payload);
      if (action === "pass-on") return animalOwnershipApi.passOn(animalId, payload);
      if (action === "return") return animalOwnershipApi.returnToCvo(animalId, payload);

      throw new Error(`Unknown ownership action [${action}].`);
    },
    async rebaseConflict(item) {
      const { animalId, payload } = item.payload;
      const chain = await animalOwnershipApi.ownershipChain(animalId);

      return {
        ...item.payload,
        payload: { ...payload, base_event_id: chain?.latest_event_id ?? null },
      };
    },
  },
};

/** An edit of an existing record that has not already been confirmed to overwrite. */
function shouldCheckConflict(item, consumer) {
  return (
    item.mode === "update" &&
    item.serverId != null &&
    typeof consumer.currentUpdatedAt === "function" &&
    item.resolve !== "overwrite"
  );
}

/**
 * Best-effort audit write. A conflict must be recorded, but an unreachable
 * audit endpoint (we may have gone offline again mid-flush) must never block
 * or fail the queue itself.
 */
async function logConflict(item, resolution) {
  try {
    await syncApi.logConflict({
      entity_type: item.conflict?.entityType,
      entity_id: item.conflict?.entityId,
      kind: item.kind,
      queued_at: item.createdAt,
      server_updated_at: item.conflict?.serverUpdatedAt ?? null,
      resolution,
      summary: item.label ?? null,
    });
  } catch {
    // Swallowed on purpose — see the doc comment.
  }
}

/**
 * Drop a synced item.
 *
 * The "it synced" moment is reported by the batched toast rather than a row
 * that lingers: a lingering row would still be in the store when the next
 * flush runs, and re-applying it is exactly the duplicate we must avoid. The
 * per-item states that matter — pending, syncing, conflict, error — are all
 * visible before this point.
 */
async function markSynced(id) {
  await backing().remove(id);
  notify();
}

let flushing = false;

/**
 * Replay the queue in order. Safe to call often — concurrent calls are
 * coalesced. Only `pending` items are attempted: failed items wait for an
 * explicit retry and conflicts wait for a decision, so nothing is retried
 * forever. Resolves with a summary the UI uses for its batch toast.
 *
 * @returns {Promise<{synced: number, failed: number, conflicts: number}>}
 */
export async function flushQueue() {
  if (flushing) return { synced: 0, failed: 0, conflicts: 0 };
  flushing = true;

  let synced = 0;
  let failed = 0;
  let conflicts = 0;

  try {
    const items = await getQueue();

    // A pass interrupted by a reload or an app kill leaves its row parked in
    // "syncing" forever — nothing ever revisits that status, so the item is
    // stranded: shown in the badge, but skipped by every future pass. Success
    // REMOVES rows (markSynced), so any "syncing" row at the start of a pass
    // is by definition not mid-flight and can safely rejoin the queue. (A
    // second browser tab flushing at the same instant could re-apply such a
    // row; the queue has never been multi-tab safe and one device, one tab is
    // how the field app runs.)
    for (const item of items) {
      if (item.status === "syncing") await patch(item.id, { status: "pending" });
    }

    // Re-read so the pass sees the requeued rows as pending.
    const replayable = await getQueue();

    for (const item of replayable) {
      if (item.status !== "pending") continue;

      const consumer = consumers[item.kind];
      if (!consumer) continue; // unknown kind from a future version: leave it

      try {
        if (shouldCheckConflict(item, consumer)) {
          const serverUpdatedAt = await consumer.currentUpdatedAt(item);

          if (serverUpdatedAt && new Date(serverUpdatedAt) > new Date(item.createdAt)) {
            await patch(item.id, {
              status: "conflict",
              error: "This record was updated by someone else since you were offline.",
              conflict: {
                entityType: consumer.conflictEntity,
                entityId: item.serverId,
                serverUpdatedAt,
              },
              attempts: item.attempts + 1,
            });
            conflicts += 1;
            continue; // never block the rest of the queue
          }
        }

        await patch(item.id, { status: "syncing" });
        // The replayed submission carries the item's device timestamp, so the
        // audit trail records WHEN this was actually recorded (on the device)
        // alongside the sync time — see X-Offline-Queued-At in client.js.
        await withOfflineQueuedAt(item.createdAt, () =>
          consumer.apply(item, { patch }),
        );

        // A confirmed overwrite is logged after it lands, so the audit shows
        // last-write-wins actually happened rather than merely being offered.
        if (item.conflict && item.resolve === "overwrite") {
          await logConflict(item, "overwrite");
        }

        await markSynced(item.id);
        synced += 1;      } catch (error) {
        const retryable = isRetryable(error);

        // A server-DECLARED conflict (the 409 a stale base_event_id earns):
        // the payload is valid, the world moved. Park it for the technician's
        // decision rather than retrying a token that will never be accepted.
        const serverConflict =
          !retryable && (consumer.conflictStatuses ?? []).includes(error?.response?.status);

        await patch(item.id, {
          status: serverConflict ? "conflict" : retryable ? "pending" : "error",
          error: messageOf(error),
          attempts: item.attempts + 1,
          ...(serverConflict
            ? {
                conflict: {
                  entityType: consumer.conflictEntity ?? null,
                  entityId: item.payload?.animalId ?? item.serverId ?? null,
                  serverUpdatedAt: null,
                },
              }
            : {}),
        });

        // Transport failure: the rest would fail identically — stop and wait
        // for the next reconnect rather than burning through the queue.
        if (retryable) break;
        if (serverConflict) {
          conflicts += 1;
          continue;
        }
        failed += 1;
      }
    }
  } finally {
    flushing = false;
  }

  return { synced, failed, conflicts };
}

/**
 * Export the pending queue as an encrypted-at-rest file.
 *
 * The user supplies a local passphrase for this file only; it is never sent to
 * the server, stored in IndexedDB, or reused as BACKUP_PASSPHRASE. Photos are
 * embedded as data URLs so a single export is self-contained.
 *
 * @returns {Promise<Blob>}
 */
export async function exportPending(passphrase) {
  if (!passphrase || passphrase.length < 8) {
    throw new Error("Use at least 8 characters for the pending-data passphrase.");
  }

  const items = await getQueue();
  const serializable = [];

  for (const item of items) {
    const copy = { ...item };
    if (item.photo?.blob instanceof Blob) {
      copy.photo = {
        ...item.photo,
        blob: await blobToDataUrl(item.photo.blob),
        __dataUrl: true,
      };
    }
    serializable.push(copy);
  }

  const plain = new TextEncoder().encode(JSON.stringify({
    format: "cvo-offline-queue/1",
    createdAt: new Date().toISOString(),
    items: serializable,
  }));

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await queueKey(passphrase, salt);
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain);

  return new Blob([JSON.stringify({
    format: "cvo-offline-queue-encrypted/1",
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    data: bytesToBase64(new Uint8Array(ciphertext)),
  })], { type: "application/json" });
}

/**
 * Import a previously exported pending queue. Imported items are new queue
 * rows with status pending; existing conflict checking still runs on replay,
 * so a stale edit parks as a conflict rather than overwriting silently.
 * Duplicate rows (same kind, createdAt and serverId) are skipped.
 */
export async function importPending(file, passphrase) {
  const envelope = JSON.parse(await file.text());
  if (envelope?.format !== "cvo-offline-queue-encrypted/1") {
    throw new Error("This is not a CVO pending-data export.");
  }

  let plain;
  try {
    const key = await queueKey(passphrase, base64ToBytes(envelope.salt));
    const clear = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64ToBytes(envelope.iv) },
      key,
      base64ToBytes(envelope.data),
    );
    plain = JSON.parse(new TextDecoder().decode(clear));
  } catch {
    throw new Error("Wrong passphrase or damaged pending-data file.");
  }

  if (plain?.format !== "cvo-offline-queue/1" || !Array.isArray(plain.items)) {
    throw new Error("The pending-data file has an unsupported format.");
  }

  const existing = await getQueue();
  const seen = new Set(existing.map(queueFingerprint));
  let imported = 0;
  let skipped = 0;

  for (const raw of plain.items) {
    if (!raw || !raw.kind || typeof raw.payload !== "object") {
      skipped += 1;
      continue;
    }
    const fingerprint = queueFingerprint(raw);
    if (seen.has(fingerprint)) {
      skipped += 1;
      continue;
    }

    let photo = raw.photo ?? null;
    if (photo?.__dataUrl && typeof photo.blob === "string") {
      photo = { ...photo, blob: dataUrlToBlob(photo.blob), __dataUrl: undefined };
    }

    await backing().add({
      kind: raw.kind,
      mode: raw.mode === "update" ? "update" : "create",
      payload: raw.payload,
      photo,
      serverId: raw.serverId ?? null,
      label: raw.label ?? null,
      userId: raw.userId ?? null,
      status: "pending",
      error: null,
      attempts: 0,
      resolve: null,
      conflict: null,
      createdAt: raw.createdAt ?? new Date().toISOString(),
    });
    seen.add(fingerprint);
    imported += 1;
  }

  notify();
  return { imported, skipped };
}

/** Pending items older than N days or a nearly-full origin trigger a warning. */
export async function queueHealth(maxAgeDays = 3) {
  const items = await getQueue();
  const oldest = items.reduce((min, item) => {
    const time = new Date(item.createdAt).getTime();
    return Number.isFinite(time) ? Math.min(min, time) : min;
  }, Date.now());
  const ageDays = items.length ? (Date.now() - oldest) / 86_400_000 : 0;
  let usage = null;

  try {
    const estimate = await navigator.storage?.estimate?.();
    if (estimate?.quota) usage = estimate.usage / estimate.quota;
  } catch {
    // Storage estimate is optional.
  }

  return {
    count: items.length,
    ageDays,
    old: ageDays >= maxAgeDays,
    nearFull: usage !== null && usage >= 0.85,
    usage,
  };
}

async function queueKey(passphrase, salt) {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"],
  );

  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 210000, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

function queueFingerprint(item) {
  return `${item.kind}|${item.createdAt}|${item.serverId ?? ""}|${JSON.stringify(item.payload ?? {})}`;
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlob(dataUrl) {
  const [header, payload] = dataUrl.split(",");
  const mime = /data:([^;]+)/.exec(header)?.[1] ?? "application/octet-stream";
  const binary = atob(payload);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

function bytesToBase64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value) {
  const binary = atob(String(value ?? ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * Resolve a detected conflict.
 *
 * - "overwrite": keep the technician's offline version (last-write-wins). The
 *   item re-joins the queue and is applied on the next flush, and the decision
 *   is logged then.
 * - "keep_server": drop the offline edit and keep the newer server version,
 *   logging that decision now.
 */
export async function resolveConflict(id, decision) {
  const item = await getItem(id);
  if (!item) return;

  if (decision === "overwrite") {
    // A consumer may need to re-arm the payload against the server's current
    // state before "keep mine" can succeed — the ownership chain's stale
    // base_event_id, for one. Refreshing it here means the technician's
    // intent is applied, not their stale token.
    const consumer = consumers[item.kind];
    let payload = item.payload;

    if (typeof consumer?.rebaseConflict === "function") {
      try {
        payload = await consumer.rebaseConflict(item);
      } catch {
        // Could not reach the server to refresh — leave the item parked so
        // nothing is discarded and the technician can retry.
        return;
      }
    }

    await patch(id, { payload, resolve: "overwrite", status: "pending", error: null });
    await flushQueue();
    return;
  }

  await logConflict(item, "keep_server");
  await backing().remove(id);
  notify();
}
