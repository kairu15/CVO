import { useCallback, useSyncExternalStore } from "react";
import {
  clearAllSearchHistory,
  clearSearchHistory,
  forgetSearchTerm,
  getSearchHistoryState,
  rememberSearchTerm,
  subscribeSearchHistory,
} from "../lib/searchHistoryStore";

/**
 * The current search bar's recent terms.
 *
 * `context` is the bar's stable name. With no context — or no signed-in
 * user — nothing is loaded and nothing is recorded, which is what keeps the
 * public pages free of a history panel and keeps history account-scoped.
 *
 * The session is read from the shared store, which AuthProvider points at
 * the current account; this hook itself never needs the provider, so a search
 * field rendered on a public page or in a component test still works.
 *
 * @param {string|null} context
 */
export function useSearchHistory(context) {
  const state = useSyncExternalStore(subscribeSearchHistory, getSearchHistoryState);
  const userId = state.userId;

  const active = Boolean(userId && context);

  const remember = useCallback(
    (term) => {
      if (active) rememberSearchTerm(userId, context, term);
    },
    [active, userId, context],
  );

  const forget = useCallback(
    (term) => {
      if (active) forgetSearchTerm(userId, context, term);
    },
    [active, userId, context],
  );

  const clear = useCallback(() => {
    if (active) clearSearchHistory(userId, context);
  }, [active, userId, context]);

  const clearAll = useCallback(() => {
    if (userId) clearAllSearchHistory(userId);
  }, [userId]);

  return {
    enabled: active,
    terms: active ? state.contexts[context] ?? [] : [],
    status: state.status,
    remember,
    forget,
    clear,
    clearAll,
  };
}
