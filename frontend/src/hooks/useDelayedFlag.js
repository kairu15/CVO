import { useEffect, useState } from "react";

/**
 * True only after `active` has stayed true for `delay` ms.
 *
 * The session probe usually finishes in a few milliseconds. Showing a loader
 * for that long looks like a flash, so the loader waits 300 ms first.
 */
export function useDelayedFlag(active, delay = 300) {
  const [elapsed, setElapsed] = useState(false);

  useEffect(() => {
    if (!active) {
      setElapsed(false);
      return undefined;
    }

    const timer = window.setTimeout(() => setElapsed(true), delay);
    return () => window.clearTimeout(timer);
  }, [active, delay]);

  return Boolean(active && elapsed);
}
