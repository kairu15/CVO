/**
 * Role definitions — the single place that decides what each role sees.
 *
 * Keys must match `App\Models\User::ROLES` on the Laravel side; the role
 * returned by `GET /api/v1/user` is used directly to look up an entry here.
 *
 * The sidebar is GROUPED: `nav` is a list of `{ group, items }` bands, where
 * `group: null` renders without a header (Overview leads, Notifications close
 * every sidebar). Groups are LABELS, not permissions — the items themselves
 * are unchanged per role. Give an item a `to` value once its route exists and
 * the sidebar will start linking to it; items without one still render with a
 * "Soon" tag.
 *
 * There is deliberately no `farmer` role: beneficiaries are program records the
 * administrator maintains (see the Beneficiaries screen), never login accounts.
 * There is deliberately no separate `doctor` role either: the technician covers
 * the field work AND the clinical record-keeping (health records, case notes,
 * vaccination schedule, animal health monitoring).
 */

export const ROLE_KEYS = ["admin", "technician"];

/**
 * Roles an administrator creates — mirrors `User::STAFF_ROLES` on the server.
 *
 * Every account in the system is one of these two; there is no
 * self-registration path, and the admin "create account" form offers exactly
 * this list.
 */
export const STAFF_ROLE_KEYS = ["admin", "technician"];

/**
 * Roles allowed into *every* dashboard, not just their own.
 *
 * The CVO administrator oversees both workspaces, so it is the "all
 * access" account — a single login can review the clinical and field views
 * without signing in and out. This is what makes the seeded `admin` account
 * all access after seeding.
 *
 * NOTE: this only guards routing in the SPA. The same rules are enforced
 * server-side per endpoint (the role_permissions matrix + Policies) — a
 * client-side check is not authorization.
 */
export const ALL_ACCESS_ROLES = ["admin"];

export const roles = {
  admin: {
    key: "admin",
    label: "Administrator",
    shortLabel: "Admin",
    dashboardLabel: "Admin Dashboard",
    path: "/dashboard/admin",
    blurb: "Owns accounts, permissions and city-wide program reporting.",
    icon: "shield",
    nav: [
      {
        group: null,
        items: [
          { label: "Overview", icon: "grid", to: "/dashboard/admin", permission: "view_reports" },
        ],
      },
      {
        group: "Monitoring",
        items: [
          { label: "Monitoring Records", icon: "clipboard-check", to: "/dashboard/admin/monitoring", permission: "monitoring.view" },
          { label: "Beneficiaries", icon: "clipboard", to: "/dashboard/admin/beneficiaries", permission: "assign_technicians", crossRole: true },
          { label: "Field Visits", icon: "route", to: "/dashboard/admin/field-visits", permission: "field_visits.view" },
          { label: "Technicians", icon: "map-pin", to: "/dashboard/admin/technicians", permission: "manage_users", crossRole: true },
        ],
      },
      {
        group: "Communication",
        items: [
          { label: "Message Inbox", icon: "mail", to: "/dashboard/admin/contact-messages", permission: "manage_contact_messages", badge: "contactMessages" },
        ],
      },
      {
        group: "Program",
        items: [
          { label: "Dispersal Map", icon: "map", to: "/dashboard/admin/map", permission: "view_flight_path" },
          { label: "Barangay Dispersal", icon: "chart", to: "/dashboard/admin/reports/barangay-dispersal", permission: "view_analytics" },
        ],
      },
      {
        group: "Administration",
        items: [
          { label: "User Management", icon: "users", to: "/dashboard/admin/users", permission: "manage_users", crossRole: true },
          { label: "Roles & Permissions", icon: "shield", to: "/dashboard/admin/roles", permission: "manage_roles", crossRole: true },
          { label: "Archive", icon: "archive", to: "/dashboard/admin/archive", permission: "beneficiaries.archive.view", crossRole: true },
          { label: "Backup & Recovery", icon: "shield", to: "/dashboard/admin/backups", permission: "backups.view", crossRole: true },
          { label: "Audit Trail", icon: "activity", to: "/dashboard/admin/audit", permission: "view_activity_logs", crossRole: true },
          { label: "Reports", icon: "chart", to: "/dashboard/admin/reports", permission: "view_reports", crossRole: true },
          { label: "Announcements", icon: "bell", to: "/dashboard/admin/announcements", permission: "manage_settings", crossRole: true },
          { label: "Public Documents", icon: "file-text", to: "/dashboard/admin/documents", permission: "manage_settings", crossRole: true },
          { label: "System Settings", icon: "sliders", to: "/dashboard/admin/settings", permission: "manage_settings", crossRole: true },
        ],
      },
      {
        group: null,
        items: [
          { label: "Notifications", icon: "bell", to: "/dashboard/admin/notifications", badge: "notifications" },
        ],
      },
    ],
  },
  technician: {
    key: "technician",
    label: "Field Technician",
    shortLabel: "Technician",
    dashboardLabel: "Technician Dashboard",
    path: "/dashboard/technician",
    blurb:
      "Tags animals in the field, records dispersal movements, and keeps the health records, vaccination schedule and case notes.",
    icon: "map-pin",
    nav: [
      { group: null, items: [{ label: "Overview", icon: "grid", to: "/dashboard/technician" }] },
      {
        group: "Monitoring",
        items: [
          { label: "Monitoring Records", icon: "clipboard-check", to: "/dashboard/technician/monitoring", permission: "monitoring.view" },
          { label: "Health Records", icon: "medical-cross", to: "/dashboard/technician/health-records", permission: "health_records.view" },
          { label: "Vaccination Schedule", icon: "calendar", to: "/dashboard/technician/vaccination-schedule" },
          { label: "Case Notes", icon: "file-text", to: "/dashboard/technician/case-notes", permission: "case_notes.view" },
          { label: "Animal Health Monitoring", icon: "activity", to: "/dashboard/technician/animal-health" },
        ],
      },
      {
        group: "Communication",
        items: [
          { label: "Message Inbox", icon: "mail", to: "/dashboard/technician/contact-messages", permission: "manage_contact_messages", badge: "contactMessages" },
        ],
      },
      {
        group: "Program",
        items: [
          { label: "Geo-Tagging Map", icon: "map", to: "/dashboard/technician/map", permission: "view_flight_path" },
          { label: "Field Visits", icon: "route", to: "/dashboard/technician/field-visits", permission: "field_visits.view" },
          { label: "Dispersal Records", icon: "truck", to: "/dashboard/technician/map", permission: "view_flight_path" },
          { label: "Re-Dispersal Tracking", icon: "refresh", to: "/dashboard/technician/map", permission: "view_flight_path" },
          { label: "Barangay Dispersal", icon: "chart", to: "/dashboard/technician/reports/barangay-dispersal", permission: "view_analytics" },
        ],
      },
      {
        group: null,
        items: [
          { label: "Notifications", icon: "bell", to: "/dashboard/technician/notifications", badge: "notifications" },
        ],
      },
    ],
  },
};

/**
 * Every sidebar item for a role, flattened (groups removed, order kept) —
 * for the callers that want the plain item list (module cards, the landing
 * page's feature lists) rather than the grouped rendering.
 *
 * @returns {list<object>}
 */
export function flatNav(roleKey) {
  return (roles[roleKey]?.nav ?? []).flatMap((band) => band.items);
}

/**
 * The sidebar bands a signed-in account may actually use.
 *
 * A nav item is visible only when its declared capability is present. Nav
 * filtering is a usability layer: every endpoint still enforces the same
 * capability server-side. Admin tools marked `crossRole` also appear for a
 * non-admin role that has been granted the capability, so a technician who
 * holds `manage_roles` can reach the matrix rather than satisfying the
 * lockout guard invisibly.
 *
 * @param {string} roleKey
 * @param {list<string>} permissions
 * @returns {list<{group: string|null, items: list<object>}>}
 */
export function visibleNav(roleKey, permissions) {
  // An older cached identity has no capability list. Show the role's normal
  // navigation rather than an empty sidebar; the server remains authoritative.
  const known = Array.isArray(permissions);
  const can = (permission) => !permission || !known || permissions.includes(permission);
  const own = (roles[roleKey]?.nav ?? [])
    .map((band) => ({
      ...band,
      items: band.items.filter((item) => can(item.permission)),
    }))
    .filter((band) => band.items.length > 0);

  if (roleKey === "admin") return own;

  const ownPaths = new Set(own.flatMap((band) => band.items.map((item) => item.to)));
  const cross = (roles.admin?.nav ?? [])
    .flatMap((band) => band.items)
    .filter(
      (item) =>
        item.crossRole &&
        item.to &&
        !ownPaths.has(item.to) &&
        can(item.permission),
    );

  if (cross.length > 0) {
    own.push({ group: "Administration", items: cross });
  }

  return own;
}

/** Roles shown on the public landing page, in display order. */
export const publicRoles = ROLE_KEYS.map((key) => roles[key]);

/** Look up a role, falling back to `null` so callers can render an error state. */
export function getRole(role) {
  return roles[role] ?? null;
}

/** Where a given role should land after login. */
export function dashboardPathFor(role) {
  return roles[role]?.path ?? null;
}

/** Display label for a role, safe for unknown values. */
export function roleLabel(role) {
  return roles[role]?.label ?? "Unassigned role";
}

/** True when this user is signed in with an all access role. */
export function hasAllAccess(role) {
  return ALL_ACCESS_ROLES.includes(role);
}

/** Can this user open the given role's dashboard? */
export function canAccessDashboard(userRole, dashboardRole) {
  return userRole === dashboardRole || hasAllAccess(userRole);
}

/**
 * Every dashboard this user may open, in display order.
 *
 * More than one entry means the sidebar should offer a switcher.
 */
export function dashboardsFor(userRole) {
  if (hasAllAccess(userRole)) return ROLE_KEYS;
  return roles[userRole] ? [userRole] : [];
}

/**
 * Which dashboard a pathname belongs to, or null for anything unrecognised.
 * Used so the shell describes the dashboard being viewed rather than the
 * user's own role — they differ for all access accounts.
 */
export function roleFromPath(pathname) {
  const match = /^\/dashboard\/([^/]+)/.exec(pathname);
  return match && roles[match[1]] ? match[1] : null;
}
