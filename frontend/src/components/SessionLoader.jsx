import { useDelayedFlag } from "../hooks/useDelayedFlag";
import "./SessionLoader.css";

/**
 * Full-screen "session check" card.
 *
 * Shown only when restoring the session takes longer than a moment; the
 * anti-flicker delay keeps a fast check from flashing a loader. It is purely
 * presentational — auth state and routing stay in AuthContext/ProtectedRoute.
 */
export function SessionLoader({
  message = "Verifying your session",
  checking = true,
}) {
  const visible = useDelayedFlag(checking, 300);

  if (!visible) return null;

  return (
    <div className="session-loader" role="status" aria-live="polite">
      <div className="session-loader__card">
        <div className="session-loader__ring" aria-hidden="true">
          <img className="session-loader__logo" src="/logo.png" alt="" />
        </div>

        <p className="session-loader__title">
          {message}
          <span className="session-loader__dots" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
        </p>

        <p className="session-loader__text">Please wait a moment</p>

        <div className="session-loader__bar" aria-hidden="true">
          <span />
        </div>
      </div>
    </div>
  );
}

export default SessionLoader;
