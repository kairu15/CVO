import { searchHistoryApi } from "../api/searchHistoryApi";

/**
 * The signed-in user's search history, shared by every search bar.
 *
 * One module-level copy instead of one fetch per field: the API returns every
 * context at once, so navigating between pages reuses the same data, and a
 * term saved in one bar appears immediately in that bar's dropdown.
 *
 * The copy is keyed to the account it was loaded for. A different sign-in
 * replaces it (never shows the previous person's terms), and logout clears
 * it — see resetSearchHistory, called from AuthContext's clearSession.
 *
 * Mutations are optimistic and revert on failure, so a dead connection
 * cannot leave the dropdown claiming a term was saved when it was not.
 */

const MAX_TERMS = 8;

/** How stale a loaded copy may get before the next focus refetches. */
const STALE_AFTER_MS = 120_000;

let state = {
  status: "idle", // "idle" | "loading" | "ready" | "error"
  contexts: {},
  userId: null,
  loadedAt: 0,
};

const listeners = new Set();
let inFlight = null;

export function getSearchHistoryState() {
  return state;
}

export function subscribeSearchHistory(listener) {
  listeners.add(listener);

  return () => listeners.delete(listener);
}

function publish(next) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

/** Forget the copy — the session ended or changed accounts. */
export function resetSearchHistory() {
  inFlight = null;
  publish({ status: "idle", contexts: {}, userId: null, loadedAt: 0 });
}

/**
 * Point the store at the signed-in account. AuthProvider calls this whenever
 * the session user changes: a new account loads its own history, and signing
 * out forgets the previous person's terms. Keeping the session read here
 * (rather than in the hook) means a search field renders outside an
 * AuthProvider — a public page or a component test — keeps working, with
 * history simply inert.
 */
export function setSearchHistoryUser(userId) {
  if (userId === null || userId === undefined) {
    resetSearchHistory();
    return;
  }

  if (state.userId === userId) return;

  publish({ status: "idle", contexts: {}, userId, loadedAt: 0 });
  loadSearchHistory(userId);
}

/** Load the account's history once per session / staleness window. */
export function loadSearchHistory(userId) {
  if (userId !== state.userId) {
    publish({ status: "idle", contexts: {}, userId, loadedAt: 0 });
  }

  const fresh = Date.now() - state.loadedAt < STALE_AFTER_MS;

  if (inFlight) return inFlight;
  if (state.status === "ready" && fresh) return Promise.resolve();

  publish({ status: "loading" });

  inFlight = searchHistoryApi
    .all()
    .then((contexts) => publish({ status: "ready", contexts, loadedAt: Date.now() }))
    .catch(() => publish({ status: "error" }))
    .finally(() => {
      inFlight = null;
    });

  return inFlight;
}

/** Same rules as the API: trimmed, collapsed whitespace, no blank terms. */
function normalize(term) {
  return String(term ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

function withContext(contexts, context, terms) {
  const next = {};

  if (terms.length > 0) next[context] = terms;

  for (const [key, value] of Object.entries(contexts)) {
    if (key !== context) next[key] = value;
  }

  return next;
}

function withoutContext(contexts, context) {
  const next = { ...contexts };
  delete next[context];

  return next;
}

export async function rememberSearchTerm(userId, context, term) {
  const cleaned = normalize(term);

  if (!cleaned || state.userId !== userId) return;

  const previous = state.contexts;
  const needle = cleaned.toLowerCase();
  const terms = [
    cleaned,
    ...(previous[context] ?? []).filter((existing) => existing.toLowerCase() !== needle),
  ].slice(0, MAX_TERMS);

  publish({ contexts: withContext(previous, context, terms) });

  try {
    const stored = await searchHistoryApi.remember(context, cleaned);
    publish({ contexts: withContext(state.contexts, context, stored) });
  } catch {
    publish({ contexts: previous });
  }
}

export async function forgetSearchTerm(userId, context, term) {
  const cleaned = normalize(term);

  if (!cleaned || state.userId !== userId) return;

  const previous = state.contexts;
  const terms = (previous[context] ?? []).filter(
    (existing) => existing.toLowerCase() !== cleaned.toLowerCase(),
  );

  publish({ contexts: withContext(previous, context, terms) });

  try {
    const stored = await searchHistoryApi.forget(context, cleaned);
    publish({ contexts: withContext(state.contexts, context, stored) });
  } catch {
    publish({ contexts: previous });
  }
}

export async function clearSearchHistory(userId, context) {
  if (state.userId !== userId) return;

  const previous = state.contexts;

  publish({ contexts: withoutContext(previous, context) });

  try {
    await searchHistoryApi.clear(context);
  } catch {
    publish({ contexts: previous });
  }
}

export async function clearAllSearchHistory(userId) {
  if (state.userId !== userId) return;

  const previous = state.contexts;

  publish({ contexts: {} });

  try {
    await searchHistoryApi.clear(null);
  } catch {
    publish({ contexts: previous });
  }
}
