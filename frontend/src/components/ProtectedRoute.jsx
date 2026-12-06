import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { dashboardPathFor } from "../config/roles";
import { LoadingSpinner } from "./LoadingSpinner";

/**
 * Renders children only for authenticated users; otherwise redirects
 * to /login, remembering where the user was headed.
 */
export function ProtectedRoute({ children }) {
  const { isAuthenticated, loading } = useAuth();
  const location = useLocation();

  if (loading) return <LoadingSpinner />;

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return children;
}

/**
 * Guest-only page (login). An authenticated user is sent straight
 * to their own dashboard instead of being shown the auth panel again.
 */
export function GuestRoute({ children }) {
  const { user, isAuthenticated, loading } = useAuth();

  // The guest-only screens (sign-in, password recovery) carry their own dark
  // backdrop; a bare white spinner on first load looked like a blank page for
  // the second or so the session probe takes. Say what is happening instead.
  if (loading) return <SessionLoading />;

  if (isAuthenticated) {
    return <Navigate to={dashboardPathFor(user?.role) ?? "/dashboard"} replace />;
  }

  return children;
}

/** Full-screen session check for the guest-only screens. */
function SessionLoading() {
  return (
    <div
      className="grid min-h-screen place-items-center bg-cvo-navy px-6 text-white"
      role="status"
      aria-live="polite"
    >
      <p className="flex items-center gap-3 text-sm font-medium">
        <span
          aria-hidden="true"
          className="h-5 w-5 animate-spin rounded-full border-2 border-white/30 border-t-white"
        />
        Checking your session…
      </p>
    </div>
  );
}
