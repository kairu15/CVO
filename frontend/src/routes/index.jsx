import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "../context/AuthContext";
import { GuestRoute, ProtectedRoute } from "../components/ProtectedRoute";
import { RoleRoute } from "../components/RoleRoute";
import { DashboardLayout } from "../components/DashboardLayout";
import { RouteProgress } from "../components/RouteProgress";
import { EmptyState } from "../components/EmptyState";
import { dashboardPathFor } from "../config/roles";
import { TourProvider } from "../tour/TourProvider";
import AuthPage from "../pages/AuthPage";
import LandingPage from "../pages/LandingPage";
import PrivacyPage from "../pages/PrivacyPage";
import TermsPage from "../pages/TermsPage";
import TransparencyPage from "../pages/TransparencyPage";
import NotFoundPage from "../pages/NotFoundPage";
import ForgotPasswordPage from "../pages/ForgotPasswordPage";
import ResetPasswordPage from "../pages/ResetPasswordPage";
import VerifyEmailPage from "../pages/VerifyEmailPage";

// Every authenticated screen is loaded on demand so the first paint does not
// ship the whole system: the reports (Recharts), the forms (MapLibre via the
// coordinate picker) and the admin configuration pages are the bulk of the
// bundle, and a signed-in user only ever opens a few of them. The shell —
// sidebar, header, Suspense fallback — lives in DashboardLayout, so a lazy
// page suspends inside the layout instead of blanking it.
const TechnicianDashboard = lazy(() => import("../pages/TechnicianDashboard"));
const AdminOverviewPage = lazy(() => import("../pages/AdminOverviewPage"));
const AnnouncementsPage = lazy(() => import("../pages/AnnouncementsPage"));
const PublicDocumentsPage = lazy(() => import("../pages/PublicDocumentsPage"));
const MonitoringPage = lazy(() => import("../pages/MonitoringPage"));
const TechnicianAssignmentsPage = lazy(() => import("../pages/TechnicianAssignmentsPage"));
const BeneficiariesPage = lazy(() => import("../pages/BeneficiariesPage"));
const ArchivePage = lazy(() => import("../pages/ArchivePage"));
const BackupPage = lazy(() => import("../pages/BackupPage"));
const UserManagementPage = lazy(() => import("../pages/UserManagementPage"));
const ReportsPage = lazy(() => import("../pages/ReportsPage"));
const BarangayDispersalPage = lazy(() => import("../pages/BarangayDispersalPage"));
const SystemSettingsPage = lazy(() => import("../pages/SystemSettingsPage"));
const RolesPermissionsPage = lazy(() => import("../pages/RolesPermissionsPage"));
const AuditLogPage = lazy(() => import("../pages/AuditLogPage"));
const HealthRecordsPage = lazy(() => import("../pages/HealthRecordsPage"));
const VaccinationSchedulePage = lazy(() => import("../pages/VaccinationSchedulePage"));
const CaseNotesPage = lazy(() => import("../pages/CaseNotesPage"));
const AnimalHealthPage = lazy(() => import("../pages/AnimalHealthPage"));
const FieldVisitsPage = lazy(() => import("../pages/FieldVisitsPage"));
const NotificationsPage = lazy(() => import("../pages/NotificationsPage"));
const ContactInboxPage = lazy(() => import("../pages/ContactInboxPage"));
const ProfilePage = lazy(() =>
  import("../pages/ProfilePage").then((m) => ({ default: m.ProfilePage })),
);

// The map bundle (MapLibre GL) is heavy — load it only when a map page opens.
const DispersalMapPage = lazy(() => import("../pages/DispersalMapPage"));
const BeneficiaryLineagePage = lazy(() => import("../pages/BeneficiaryLineagePage"));
const AnimalTagPage = lazy(() => import("../pages/AnimalTagPage"));

/**
 * `/dashboard` is a convenience entry point: it forwards each user to the
 * dashboard their role owns.
 */
function DashboardIndex() {
  const { user } = useAuth();
  const target = dashboardPathFor(user?.role);

  if (target) return <Navigate to={target} replace />;

  return (
    <div className="card">
      <EmptyState
        title="No dashboard assigned"
        description="Your account does not have a dashboard yet. Contact the CVO administrator to have a role assigned."
      />
    </div>
  );
}

export default function AppRoutes() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <TourProvider>
        {/* Top progress bar for route transitions; must live inside the router */}
        <RouteProgress />
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/transparency" element={<TransparencyPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/terms" element={<TermsPage />} />

          {/* Sign in. Accounts are issued by the CVO administrator — there is
              no public registration route (beneficiaries are records, not
              logins), so the panel is sign-in only. */}
          <Route
            path="/login"
            element={
              <GuestRoute>
                <AuthPage />
              </GuestRoute>
            }
          />

          {/* Password recovery — the email step, then the code/password page.
              Public, and guest-only like the auth panel: a signed-in user has
              no reason to be here. */}
          <Route
            path="/forgot-password"
            element={
              <GuestRoute>
                <ForgotPasswordPage />
              </GuestRoute>
            }
          />
          <Route
            path="/reset-password"
            element={
              <GuestRoute>
                <ResetPasswordPage />
              </GuestRoute>
            }
          />

          {/* The emailed staff-verification link. Deliberately NOT guest-only:
              someone may open it in a browser where another account is
              signed in, and the token still belongs to the new staff member.
              The server decides the outcome. */}
          <Route path="/verify-email" element={<VerifyEmailPage />} />

          {/* Authenticated shell shared by every role */}
          <Route
            element={
              <ProtectedRoute>
                <DashboardLayout />
              </ProtectedRoute>
            }
          >
            <Route path="/dashboard" element={<DashboardIndex />} />

            {/* My Profile — one page for every role, so deliberately no
                RoleRoute: it's the signed-in user's own data, scoped
                server-side to the caller. */}
            <Route path="/dashboard/profile" element={<ProfilePage />} />
            <Route
              path="/dashboard/admin"
              element={
                <RoleRoute dashboard="admin" permission="view_reports">
                  <AdminOverviewPage />
                </RoleRoute>
              }
            />
            <Route
              path="/dashboard/technician"
              element={
                <RoleRoute dashboard="technician">
                  <TechnicianDashboard />
                </RoleRoute>
              }
            />
            {/* Livestock monitoring — shared page, role-scoped data */}
            <Route
              path="/dashboard/admin/monitoring"
              element={
                <RoleRoute dashboard="admin" permission="monitoring.view">
                  <MonitoringPage roleKey="admin" />
                </RoleRoute>
              }
            />
            <Route
              path="/dashboard/technician/monitoring"
              element={
                <RoleRoute dashboard="technician" permission="monitoring.view">
                  <MonitoringPage roleKey="technician" />
                </RoleRoute>
              }
            />
            {/* Admin management screens */}
            <Route
              path="/dashboard/admin/technicians"
              element={
                <RoleRoute dashboard="admin" permission="manage_users">
                  <TechnicianAssignmentsPage />
                </RoleRoute>
              }
            />
            <Route
              path="/dashboard/admin/beneficiaries"
              element={
                <RoleRoute dashboard="admin" permission="assign_technicians">
                  <BeneficiariesPage />
                </RoleRoute>
              }
            />
            <Route
              path="/dashboard/admin/archive"
              element={
                <RoleRoute dashboard="admin" permission="beneficiaries.archive.view">
                  <ArchivePage />
                </RoleRoute>
              }
            />
            <Route
              path="/dashboard/admin/backups"
              element={
                <RoleRoute dashboard="admin" permission="backups.view">
                  <BackupPage />
                </RoleRoute>
              }
            />
            {/* Admin oversight of the field log — same page as the
                technician's, role-scoped server-side. Needed so an off-site
                verdict can be reviewed (and its fix adopted for an unpinned
                household) without asking a technician to do it. */}
            <Route
              path="/dashboard/admin/field-visits"
              element={
                <RoleRoute dashboard="admin" permission="field_visits.view">
                  <FieldVisitsPage roleKey="admin" />
                </RoleRoute>
              }
            />
            <Route
              path="/dashboard/admin/users"
              element={
                <RoleRoute dashboard="admin" permission="manage_users">
                  <UserManagementPage />
                </RoleRoute>
              }
            />

            {/* City-wide program report — aggregated, read-only */}
            <Route
              path="/dashboard/admin/reports"
              element={
                <RoleRoute dashboard="admin" permission="view_reports">
                  <ReportsPage roleKey="admin" />
                </RoleRoute>
              }
            />

            {/* Barangay dispersal analytics — the Reports tab's own page:
                city-wide for every staff role (the technician absorbed the
                old doctor role's oversight). */}
            <Route
              path="/dashboard/admin/reports/barangay-dispersal"
              element={
                <RoleRoute dashboard="admin" permission="view_analytics">
                  <BarangayDispersalPage roleKey="admin" />
                </RoleRoute>
              }
            />
            <Route
              path="/dashboard/technician/reports/barangay-dispersal"
              element={
                <RoleRoute dashboard="technician" permission="view_analytics">
                  <BarangayDispersalPage roleKey="technician" />
                </RoleRoute>
              }
            />

            {/* System settings — contact profile writable, config read-only */}
            <Route
              path="/dashboard/admin/settings"
              element={
                <RoleRoute dashboard="admin" permission="manage_settings">
                  <SystemSettingsPage roleKey="admin" />
                </RoleRoute>
              }
            />

            {/* Public site content — the announcements and transparency
                documents the public pages read. Server-side both ride
                permission:manage_settings. */}
            <Route
              path="/dashboard/admin/announcements"
              element={
                <RoleRoute dashboard="admin" permission="manage_settings">
                  <AnnouncementsPage />
                </RoleRoute>
              }
            />
            <Route
              path="/dashboard/admin/documents"
              element={
                <RoleRoute dashboard="admin" permission="manage_settings">
                  <PublicDocumentsPage />
                </RoleRoute>
              }
            />

            {/* Roles & Permissions — read-only matrix over the role system */}
            <Route
              path="/dashboard/admin/roles"
              element={
                <RoleRoute dashboard="admin" permission="manage_roles">
                  <RolesPermissionsPage roleKey="admin" />
                </RoleRoute>
              }
            />

            {/* Audit Trail — append-only record of every change, export and
                sign-in; read-only for admins holding view_activity_logs. */}
            <Route
              path="/dashboard/admin/audit"
              element={
                <RoleRoute dashboard="admin" permission="view_activity_logs">
                  <AuditLogPage />
                </RoleRoute>
              }
            />

            {/* Clinical health records — technician-authored */}
            <Route
              path="/dashboard/technician/health-records"
              element={
                <RoleRoute dashboard="technician" permission="health_records.view">
                  <HealthRecordsPage roleKey="technician" />
                </RoleRoute>
              }
            />

            {/* Vaccination schedule — derived, read-only */}
            <Route
              path="/dashboard/technician/vaccination-schedule"
              element={
                <RoleRoute dashboard="technician">
                  <VaccinationSchedulePage roleKey="technician" />
                </RoleRoute>
              }
            />

            {/* Case notes — freeform, technician-authored */}
            <Route
              path="/dashboard/technician/case-notes"
              element={
                <RoleRoute dashboard="technician" permission="case_notes.view">
                  <CaseNotesPage roleKey="technician" />
                </RoleRoute>
              }
            />

            {/* Animal health rollup — derived, read-only */}
            <Route
              path="/dashboard/technician/animal-health"
              element={
                <RoleRoute dashboard="technician">
                  <AnimalHealthPage roleKey="technician" />
                </RoleRoute>
              }
            />

            {/* Technician field visits — the trip, with an optional GPS fix */}
            <Route
              path="/dashboard/technician/field-visits"
              element={
                <RoleRoute dashboard="technician" permission="field_visits.view">
                  <FieldVisitsPage roleKey="technician" />
                </RoleRoute>
              }
            />

            {/* Contact Message Inbox — one shared page, gated by the
                manage_contact_messages capability on both the route and the
                server. Admins hold it by default; they can grant it to a
                designated technician from Roles & Permissions. */}
            <Route
              path="/dashboard/admin/contact-messages"
              element={
                <RoleRoute dashboard="admin" permission="manage_contact_messages">
                  <ContactInboxPage />
                </RoleRoute>
              }
            />
            <Route
              path="/dashboard/technician/contact-messages"
              element={
                <RoleRoute dashboard="technician" permission="manage_contact_messages">
                  <ContactInboxPage />
                </RoleRoute>
              }
            />

            {/* Notifications — one shared page for every role; the feed is
                role-scoped server-side, so each dashboard sees its own. */}
            <Route
              path="/dashboard/admin/notifications"
              element={
                <RoleRoute dashboard="admin">
                  <NotificationsPage roleKey="admin" />
                </RoleRoute>
              }
            />
            <Route
              path="/dashboard/technician/notifications"
              element={
                <RoleRoute dashboard="technician">
                  <NotificationsPage roleKey="technician" />
                </RoleRoute>
              }
            />

            {/* Dispersal map — geo-tagged beneficiaries per role */}
            <Route
              path="/dashboard/admin/map"
              element={
                <RoleRoute dashboard="admin" permission="view_flight_path">
                  <Suspense fallback={<MapFallback />}>
                    <DispersalMapPage roleKey="admin" />
                  </Suspense>
                </RoleRoute>
              }
            />
            <Route
              path="/dashboard/technician/map"
              element={
                <RoleRoute dashboard="technician" permission="view_flight_path">
                  <Suspense fallback={<MapFallback />}>
                    <DispersalMapPage roleKey="technician" />
                  </Suspense>
                </RoleRoute>
              }
            />

            {/* Printable ear-tag card for one beneficiary */}
            <Route
              path="/dashboard/:role/beneficiaries/:id/tag"
              element={<AnimalTagPage />}
            />

            {/* Re-dispersal lineage for one beneficiary */}
            <Route
              path="/dashboard/:role/beneficiaries/:id/lineage"
              element={<BeneficiaryLineagePage />}
            />
          </Route>

          {/* Unknown paths get a real 404, not a silent redirect home. */}
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
        </TourProvider>
      </BrowserRouter>
    </AuthProvider>
  );
}

/** Placeholder while the lazy map chunk loads. */
function MapFallback() {
  return (
    <div className="card grid h-72 place-items-center">
      <p className="text-sm text-slate-500">Loading map…</p>
    </div>
  );
}
