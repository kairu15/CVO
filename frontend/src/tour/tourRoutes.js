/**
 * The single route → tour registry.
 *
 * Each entry owns one page's copy and one lazy import. Nothing here imports a
 * tour module eagerly, so the tour engine and its text stay out of the initial
 * bundle until the reader actually starts a tour.
 */
export const TOUR_ROUTES = [
  { id: "landing", path: "/", nameKey: "tour.landing.name", load: () => import("./tours/landing") },
  { id: "transparency", path: "/transparency", nameKey: "tour.transparency.name", load: () => import("./tours/transparency") },
  { id: "adminOverview", path: "/dashboard/admin", nameKey: "tour.adminOverview.name", load: () => import("./tours/adminOverview") },
  { id: "technicianDashboard", path: "/dashboard/technician", nameKey: "tour.technicianDashboard.name", load: () => import("./tours/technicianDashboard") },
  { id: "adminMonitoring", path: "/dashboard/admin/monitoring", nameKey: "tour.monitoring.name", load: () => import("./tours/monitoring") },
  { id: "technicianMonitoring", path: "/dashboard/technician/monitoring", nameKey: "tour.monitoring.name", load: () => import("./tours/monitoring") },
  { id: "technicianAssignments", path: "/dashboard/admin/technicians", nameKey: "tour.technicianAssignments.name", load: () => import("./tours/technicianAssignments") },
  { id: "beneficiaries", path: "/dashboard/admin/beneficiaries", nameKey: "tour.beneficiaries.name", load: () => import("./tours/beneficiaries") },
  { id: "archive", path: "/dashboard/admin/archive", nameKey: "tour.archive.name", load: () => import("./tours/archive") },
  { id: "backups", path: "/dashboard/admin/backups", nameKey: "tour.backups.name", load: () => import("./tours/backups") },
  { id: "adminFieldVisits", path: "/dashboard/admin/field-visits", nameKey: "tour.fieldVisits.name", load: () => import("./tours/fieldVisits") },
  { id: "technicianFieldVisits", path: "/dashboard/technician/field-visits", nameKey: "tour.fieldVisits.name", load: () => import("./tours/fieldVisits") },
  { id: "users", path: "/dashboard/admin/users", nameKey: "tour.users.name", load: () => import("./tours/users") },
  { id: "reports", path: "/dashboard/admin/reports", nameKey: "tour.reports.name", load: () => import("./tours/reports") },
  { id: "adminBarangayDispersal", path: "/dashboard/admin/reports/barangay-dispersal", nameKey: "tour.barangayDispersal.name", load: () => import("./tours/barangayDispersal") },
  { id: "technicianBarangayDispersal", path: "/dashboard/technician/reports/barangay-dispersal", nameKey: "tour.barangayDispersal.name", load: () => import("./tours/barangayDispersal") },
  { id: "settings", path: "/dashboard/admin/settings", nameKey: "tour.settings.name", load: () => import("./tours/settings") },
  { id: "announcements", path: "/dashboard/admin/announcements", nameKey: "tour.announcements.name", load: () => import("./tours/announcements") },
  { id: "documents", path: "/dashboard/admin/documents", nameKey: "tour.documents.name", load: () => import("./tours/documents") },
  { id: "roles", path: "/dashboard/admin/roles", nameKey: "tour.roles.name", load: () => import("./tours/roles") },
  { id: "audit", path: "/dashboard/admin/audit", nameKey: "tour.audit.name", load: () => import("./tours/audit") },
  { id: "healthRecords", path: "/dashboard/technician/health-records", nameKey: "tour.healthRecords.name", load: () => import("./tours/healthRecords") },
  { id: "vaccinationSchedule", path: "/dashboard/technician/vaccination-schedule", nameKey: "tour.vaccinationSchedule.name", load: () => import("./tours/vaccinationSchedule") },
  { id: "caseNotes", path: "/dashboard/technician/case-notes", nameKey: "tour.caseNotes.name", load: () => import("./tours/caseNotes") },
  { id: "animalHealth", path: "/dashboard/technician/animal-health", nameKey: "tour.animalHealth.name", load: () => import("./tours/animalHealth") },
  { id: "adminNotifications", path: "/dashboard/admin/notifications", nameKey: "tour.notifications.name", load: () => import("./tours/notifications") },
  { id: "technicianNotifications", path: "/dashboard/technician/notifications", nameKey: "tour.notifications.name", load: () => import("./tours/notifications") },
  { id: "adminMap", path: "/dashboard/admin/map", nameKey: "tour.map.name", load: () => import("./tours/map") },
  { id: "technicianMap", path: "/dashboard/technician/map", nameKey: "tour.map.name", load: () => import("./tours/map") },
  { id: "profile", path: "/dashboard/profile", nameKey: "tour.profile.name", load: () => import("./tours/profile") },
];

const DYNAMIC_ROUTES = [
  {
    id: "lineage",
    pattern: /^\/dashboard\/(?:admin|technician)\/beneficiaries\/\d+\/lineage\/?$/,
    nameKey: "tour.lineage.name",
    load: () => import("./tours/lineage"),
  },
  {
    id: "animalTag",
    pattern: /^\/dashboard\/(?:admin|technician)\/beneficiaries\/\d+\/tag\/?$/,
    nameKey: "tour.animalTag.name",
    load: () => import("./tours/animalTag"),
  },
];

/** The tour entry for a pathname (query/hash ignored), or null. */
export function tourForPath(pathname) {
  const clean = pathname.replace(/\/+$/, "") || "/";
  const exact = TOUR_ROUTES.find((entry) => entry.path === clean);
  if (exact) return exact;
  return DYNAMIC_ROUTES.find((entry) => entry.pattern.test(clean)) ?? null;
}

/** Find a registry entry by id (used when a prompt is already showing). */
export function tourById(id) {
  return TOUR_ROUTES.find((entry) => entry.id === id)
    ?? DYNAMIC_ROUTES.find((entry) => entry.id === id)
    ?? null;
}
