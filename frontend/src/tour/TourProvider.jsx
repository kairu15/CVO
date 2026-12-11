import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { tourById, tourForPath } from "./tourRoutes";
import { TourOverlay } from "./TourOverlay";
import { TourPrompt } from "./TourPrompt";

const TourContext = createContext(null);
const VERSION = "v1";
const PREFIX = `cvo.tour.${VERSION}`;
const PROMPT_DELAY_MS = 1100;

function keyFor(userId, tourId) {
  return `${PREFIX}:${userId}:${tourId}`;
}

function readProgress(userId, tourId) {
  try {
    const raw = localStorage.getItem(keyFor(userId, tourId));
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function promptedKey(userId) {
  return `${PREFIX}:${userId}:prompted`;
}

/** The prompt is offered once per person, not once per page. */
function hasPrompted(userId) {
  try {
    return localStorage.getItem(promptedKey(userId)) === "1";
  } catch {
    return false;
  }
}

function markPrompted(userId) {
  try {
    localStorage.setItem(promptedKey(userId), "1");
  } catch {
    // Private mode: the offer simply appears again next visit.
  }
}

function writeProgress(userId, tourId, patch) {
  try {
    localStorage.setItem(
      keyFor(userId, tourId),
      JSON.stringify({ ...readProgress(userId, tourId), ...patch }),
    );
  } catch {
    // Private mode or a blocked storage API: the tour still works this visit.
  }
}

function stepAllowed(step, user) {
  if (step.roles && !step.roles.includes(user?.role)) return false;
  if (step.requires) {
    const permissions = user?.permissions;
    if (Array.isArray(permissions) && !permissions.includes(step.requires)) return false;
  }
  return true;
}

function normalizeSteps(module) {
  const steps = module?.default?.steps ?? module?.steps ?? module?.default ?? [];
  return Array.isArray(steps) ? steps : [];
}

export function TourProvider({ children }) {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const entry = useMemo(() => tourForPath(pathname), [pathname]);
  const userId = user?.id ?? "guest";
  const [tour, setTour] = useState(null);
  const [promptId, setPromptId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState(0);
  const triggerRef = useRef(null);
  const promptSeenRef = useRef(new Set());
  const closeWithoutFocusRef = useRef(false);
  const activeRef = useRef(false);
  const entryRef = useRef(entry);
  entryRef.current = entry;
  activeRef.current = Boolean(tour);

  const isComplete = useCallback(
    (tourId) => Boolean(readProgress(userId, tourId).done),
    [userId],
  );

  const start = useCallback(
    async (tourId = entry?.id, trigger = null) => {
      const selected = tourById(tourId) ?? entry;
      if (!selected || tour) return false;

      setLoading(true);
      setPromptId(null);
      try {
        const module = await selected.load();
        const steps = normalizeSteps(module).filter((step) => stepAllowed(step, user));
        if (steps.length === 0) return false;
        triggerRef.current = trigger ?? document.activeElement;
        closeWithoutFocusRef.current = false;
        setTour({ entry: selected, steps, index: 0 });
        return true;
      } catch (error) {
        if (import.meta.env.DEV) {
          console.warn(`[tour] Could not load ${selected.id}`, error);
        }
        return false;
      } finally {
        setLoading(false);
      }
    },
    [entry, tour, user],
  );

  const finish = useCallback(
    (completed = true) => {
      if (!tour) return;
      const id = tour.entry.id;
      if (completed) writeProgress(userId, id, { done: true, dismissed: true });
      else writeProgress(userId, id, { dismissed: true });
      setRevision((value) => value + 1);
      setPromptId(null);
      setTour(null);
    },
    [tour, userId],
  );

  const end = useCallback(
    ({ markDismissed = true } = {}) => {
      if (!tour) return;
      const id = tour.entry.id;
      if (markDismissed) writeProgress(userId, id, { dismissed: true });
      setRevision((value) => value + 1);
      setPromptId(null);
      setTour(null);
    },
    [tour, userId],
  );

  const next = useCallback(() => {
    if (!tour) return;
    const current = tour.steps[tour.index];
    try {
      current?.after?.();
    } catch (error) {
      if (import.meta.env.DEV) console.warn("[tour] after() failed", error);
    }
    if (tour.index + 1 >= tour.steps.length) {
      finish(true);
      return;
    }
    setTour({ ...tour, index: tour.index + 1 });
  }, [finish, tour]);

  const previous = useCallback(() => {
    if (!tour || tour.index === 0) return;
    const current = tour.steps[tour.index];
    try {
      current?.after?.();
    } catch (error) {
      if (import.meta.env.DEV) console.warn("[tour] after() failed", error);
    }
    setTour({ ...tour, index: tour.index - 1 });
  }, [tour]);

  const startPrompt = useCallback(() => {
    const id = promptId;
    setPromptId(null);
    if (id) {
      const help = document.querySelector('[data-tour="tour-help"]');
      start(id, help ?? document.activeElement);
    }
  }, [promptId, start]);

  const notNow = useCallback(() => {
    if (promptId) promptSeenRef.current.add(promptId);
    setPromptId(null);
  }, [promptId]);

  const dontShow = useCallback(() => {
    if (promptId) writeProgress(userId, promptId, { dismissed: true });
    setPromptId(null);
    setRevision((value) => value + 1);
  }, [promptId, userId]);

  const resetAll = useCallback(() => {
    try {
      const prefix = `${PREFIX}:${userId}:`;
      for (let index = localStorage.length - 1; index >= 0; index -= 1) {
        const key = localStorage.key(index);
        if (key?.startsWith(prefix)) localStorage.removeItem(key);
      }
    } catch {
      // Storage unavailable — nothing to clear.
    }
    promptSeenRef.current.clear();
    setPromptId(null);
    setRevision((value) => value + 1);
  }, [userId]);

  // Route changes must end a tour cleanly and never leave a stale overlay.
  useEffect(() => {
    if (tour) {
      closeWithoutFocusRef.current = true;
      setTour(null);
      setPromptId(null);
    }
    // The hook deliberately reacts only to a new pathname.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // Offer, never auto-start, on the first visit to a page.
  useEffect(() => {
    if (!entry || tour || loading) return undefined;

    const progress = readProgress(userId, entry.id);
    if (progress.done || progress.dismissed) return undefined;
    if (hasPrompted(userId)) return undefined;
    if (promptSeenRef.current.has(entry.id)) return undefined;
    if (document.visibilityState === "hidden") return undefined;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      // Claim the one offer as soon as it is shown, so moving to another
      // page cannot trigger a second prompt.
      markPrompted(userId);
      setPromptId(entry.id);
    }, PROMPT_DELAY_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // `revision` lets "Don't show again" and Reset rerender this decision.
  }, [entry, loading, revision, tour, userId]);

  // Return focus to the control that opened the tour.
  useEffect(() => {
    if (tour) return undefined;
    const trigger = triggerRef.current;
    if (!trigger) return undefined;

    if (closeWithoutFocusRef.current) {
      closeWithoutFocusRef.current = false;
      triggerRef.current = null;
      return undefined;
    }

    const timer = window.setTimeout(() => {
      try {
        trigger.focus?.();
      } catch {
        // The opener may have been removed by navigation.
      }
      triggerRef.current = null;
    }, 0);
    return () => window.clearTimeout(timer);
  }, [tour]);

  const value = useMemo(
    () => ({
      entry,
      tour,
      promptId,
      loading,
      start,
      finish,
      end,
      next,
      previous,
      notNow,
      dontShow,
      startPrompt,
      resetAll,
      isComplete,
    }),
    [
      entry,
      tour,
      promptId,
      loading,
      start,
      finish,
      end,
      next,
      previous,
      notNow,
      dontShow,
      startPrompt,
      resetAll,
      isComplete,
    ],
  );

  return (
    <TourContext.Provider value={value}>
      {children}
      <TourOverlay />
      <TourPrompt />
    </TourContext.Provider>
  );
}

export function useTour() {
  const context = useContext(TourContext);
  if (!context) throw new Error("useTour must be used inside TourProvider");
  return context;
}

/**
 * Shared chrome (the help button, the profile reset control) is rendered by
 * pages that can also be mounted on their own in tests and stories. Those
 * pieces stay inert without a provider instead of taking the whole page down;
 * the tighter useTour() above remains the rule for the engine itself.
 */
export function useOptionalTour() {
  return useContext(TourContext);
}
