import { useRef } from "react";
import { useOfflineQueue } from "../context/OfflineQueueContext";
import { exportPending, importPending } from "../lib/offlineQueue";

/**
 * The list of queued offline submissions and their state.
 *
 * Shared by the header's sync badge and the offline banner so the state
 * vocabulary and the actions live in exactly one place. Each row shows what it
 * is, when/why it is stuck, and only the actions that make sense for its
 * state — a conflict needs a decision, a failure needs a retry, a synced row
 * needs nothing (it clears itself).
 */
const STATUS_LABEL = {
  pending: "Waiting to sync",
  syncing: "Syncing…",
  synced: "Synced",
  error: "Needs attention",
  conflict: "Conflict",
};

const ACTION =
  "rounded-pill bg-white px-2.5 py-0.5 font-semibold ring-1 transition disabled:opacity-50";

export function SyncQueueList({ className = "", emptyText = "Nothing waiting to sync." }) {
  const { online, syncing, items, retry, remove, resolveConflict } = useOfflineQueue();
  const fileInput = useRef(null);

  if (items.length === 0) {
    return <li className={`text-[11px] text-slate-500 ${className}`}>{emptyText}</li>;
  }

  async function exportItems() {
    const passphrase = window.prompt("Choose a passphrase for this pending-data file (at least 8 characters). Keep it separate from the server backup passphrase.");
    if (!passphrase) return;
    try {
      const blob = await exportPending(passphrase);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `cvo-pending-${new Date().toISOString().slice(0, 10)}.cvoqueue`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      window.alert(error.message);
    }
  }

  async function importItems(file) {
    if (!file) return;
    const passphrase = window.prompt("Enter the passphrase for this pending-data file.");
    if (!passphrase) return;
    try {
      const result = await importPending(file, passphrase);
      window.alert(`Imported ${result.imported} pending item(s); skipped ${result.skipped}.`);
    } catch (error) {
      window.alert(error.message);
    }
  }

  return (
    <>
      <li className={`flex flex-wrap items-center gap-2 pb-1 ${className}`}>
        <button type="button" onClick={exportItems} className={`${ACTION} text-brand-800 ring-brand-200 hover:bg-brand-50`}>
          Export pending data
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".cvoqueue,application/json"
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            importItems(file);
          }}
        />
        <button type="button" onClick={() => fileInput.current?.click()} className={`${ACTION} text-slate-700 ring-slate-200 hover:bg-slate-100`}>
          Import pending data
        </button>
        <span className="text-[10px] text-slate-400">Encrypted locally; nothing is uploaded.</span>
      </li>
      {items.map((item) => (
        <li key={item.id} className={`flex flex-wrap items-start gap-x-3 gap-y-1 ${className}`}>
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold text-slate-800">{item.label ?? item.kind}</p>
            <p className="text-[11px] text-slate-500">
              {STATUS_LABEL[item.status] ?? item.status}
              {item.error ? ` — ${item.error}` : ""}
            </p>

            {item.status === "conflict" && (
              <p className="mt-1 text-[11px] text-amber-800">
                This record was updated by someone else since you went offline —
                your changes will overwrite theirs.
              </p>
            )}
          </div>

          {item.status === "conflict" && (
            <>
              <button
                type="button"
                onClick={() => resolveConflict(item.id, "overwrite")}
                disabled={!online || syncing}
                className={`${ACTION} text-amber-900 ring-amber-300 hover:bg-amber-50`}
              >
                Overwrite
              </button>
              <button
                type="button"
                onClick={() => resolveConflict(item.id, "keep_server")}
                className={`${ACTION} text-slate-700 ring-slate-200 hover:bg-slate-100`}
              >
                Keep theirs
              </button>
            </>
          )}

          {item.status === "error" && (
            <button
              type="button"
              onClick={() => retry(item.id)}
              disabled={!online || syncing}
              className={`${ACTION} text-brand-800 ring-brand-200 hover:bg-brand-50`}
            >
              Retry
            </button>
          )}

          {item.status !== "synced" && item.status !== "syncing" && (
            <button
              type="button"
              onClick={() => remove(item.id)}
              className={`${ACTION} text-red-700 ring-red-200 hover:bg-red-50`}
            >
              Discard
            </button>
          )}
        </li>
      ))}
    </>
  );
}
