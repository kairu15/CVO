import { SessionLoader } from "./SessionLoader";

/**
 * Full-page loading state for route guards.
 *
 * Uses the same branded card as the session check so a guarded page never
 * flashes a bare spinner on a blank background.
 */
export function LoadingSpinner({ message = "Preparing your workspace" }) {
  return <SessionLoader message={message} />;
}

/** Compact spinner for use inside a submit button. */
export function ButtonSpinner({ className = "border-white/40 border-t-white" }) {
  return (
    <span
      className={`h-4 w-4 animate-spin rounded-full border-2 ${className}`}
      aria-hidden="true"
    />
  );
}
