import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { dashboardPathFor } from "../config/roles";
import { SessionLoader } from "./SessionLoader";

/**
 * Renders children only for authenticated users; otherwise redirects
 * to /login, remembering where the user was headed.
 */
export function ProtectedRoute({ children }) {
  const { isAuthenticated, loading } = useAuth();
  const location = useLocation();

  if (loading) return <SessionLoader />;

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
  if (loading) return <SessionLoader />;

  if (isAuthenticated) {
    return <Navigate to={dashboardPathFor(user?.role) ?? "/dashboard"} replace />;
  }

  return children;
}
