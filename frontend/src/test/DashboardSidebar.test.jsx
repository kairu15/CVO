import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { DashboardSidebar } from "../components/DashboardSidebar";
import { notificationsApi } from "../api/notificationsApi";
import { contactInboxApi } from "../api/contactInboxApi";
import { flatNav, ROLE_KEYS } from "../config/roles";

const ADMIN_PERMISSIONS = [
  "view_reports",
  "monitoring.view",
  "assign_technicians",
  "field_visits.view",
  "manage_users",
  "view_flight_path",
  "view_analytics",
  "manage_roles",
  "view_activity_logs",
  "manage_settings",
];

vi.mock("../api/notificationsApi", () => ({
  notificationsApi: { unreadCount: vi.fn() },
}));

vi.mock("../api/contactInboxApi", () => ({
  contactInboxApi: { counts: vi.fn() },
}));

vi.mock("../context/AuthContext", () => ({
  // The real context is module-private; the sidebar only renders the logout
  // dialog, which just needs a logout callback.
  useAuth: () => ({ user: { id: 1, role: "admin" }, logout: vi.fn() }),
}));

function renderSidebar({ path = "/dashboard/admin", permissions = ADMIN_PERMISSIONS } = {}) {
  // Fresh client per render: polling state must not leak between tests.
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });

  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <DashboardSidebar
          userRole="admin"
          activeRole="admin"
          permissions={permissions}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("DashboardSidebar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    contactInboxApi.counts.mockResolvedValue({ unread: 0 });
  });

  it("badges the Message Inbox with its own unread count", async () => {
    notificationsApi.unreadCount.mockResolvedValue({ data: { unread: 0 } });
    contactInboxApi.counts.mockResolvedValue({ unread: 4 });

    renderSidebar({
      permissions: [...ADMIN_PERMISSIONS, "manage_contact_messages"],
    });

    const badge = await screen.findByText("4");
    expect(screen.getByRole("link", { name: /Message Inbox/ })).toContainElement(badge);
    expect(contactInboxApi.counts).toHaveBeenCalled();
  });

  it("hides the Message Inbox when the account lacks its capability", async () => {
    renderSidebar({ permissions: ["monitoring.view"] });

    await screen.findByRole("link", { name: /Monitoring Records/ });
    expect(screen.queryByRole("link", { name: /Message Inbox/ })).not.toBeInTheDocument();
    expect(contactInboxApi.counts).not.toHaveBeenCalled();
  });

  it("badges the Notifications item with the live unread count", async () => {
    notificationsApi.unreadCount.mockResolvedValue({ data: { unread: 3 } });

    renderSidebar();

    const badge = await screen.findByText("3");
    expect(
      screen.getByRole("link", { name: /Notifications/ }),
    ).toContainElement(badge);
  });

  it("caps the badge at 9+", async () => {
    notificationsApi.unreadCount.mockResolvedValue({ data: { unread: 42 } });

    renderSidebar();

    expect(await screen.findByText("9+")).toBeInTheDocument();
    expect(screen.queryByText("42")).not.toBeInTheDocument();
  });

  it("shows no badge when there is nothing new", async () => {
    notificationsApi.unreadCount.mockResolvedValue({ data: { unread: 0 } });

    renderSidebar();

    await screen.findByRole("link", { name: /Notifications/ });
    expect(screen.queryByText(/unread/)).not.toBeInTheDocument();
  });

  it("hides the badge while the Notifications page is open", async () => {
    notificationsApi.unreadCount.mockResolvedValue({ data: { unread: 3 } });

    renderSidebar({ path: "/dashboard/admin/notifications" });

    // Once the count has loaded the item still reads exactly "Notifications":
    // the page itself shows the state, so no count pill is appended.
    await waitFor(() =>
      expect(
        screen.getByRole("link", { name: "Notifications" }),
      ).toBeInTheDocument(),
    );
    expect(screen.queryByText("3")).not.toBeInTheDocument();
  });

  it("renders group headers for the grouped bands", async () => {
    renderSidebar();

    await screen.findByRole("link", { name: /Notifications/ });

    expect(screen.getByText("Monitoring")).toBeInTheDocument();
    expect(screen.getByText("Program")).toBeInTheDocument();
    expect(screen.getByText("Administration")).toBeInTheDocument();
  });

  it("carries no Soon tags: every sidebar item is routed", async () => {
    renderSidebar();

    await screen.findByRole("link", { name: /Notifications/ });

    // The mechanism still exists for future unbuilt modules, but nothing
    // currently uses it.
    expect(screen.queryByText("Soon")).not.toBeInTheDocument();

    // The config agrees: every flattened item across every role has a route.
    for (const role of ROLE_KEYS) {
      for (const item of flatNav(role)) {
        expect(item.to, `${role} → ${item.label}`).toBeTruthy();
      }
    }
  });

  it("hides capabilities the account does not hold", async () => {
    renderSidebar({ permissions: ["monitoring.view"] });

    await screen.findByRole("link", { name: /Monitoring Records/ });
    expect(screen.queryByRole("link", { name: /Roles & Permissions/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /User Management/ })).not.toBeInTheDocument();
  });

  it("offers an admin tool to another role when that role holds its capability", async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <DashboardSidebar
            userRole="technician"
            activeRole="technician"
            permissions={["monitoring.view", "manage_roles"]}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByRole("link", { name: /Roles & Permissions/ }),
    ).toHaveAttribute("href", "/dashboard/admin/roles");
  });

  it("scopes each role's sidebar to its own modules", () => {
    // Grouping is labelling, not permissions: a technician's sidebar must
    // never name an admin module, and the admin items stay admin-only in the
    // config. (There is deliberately no `farmer` sidebar: beneficiaries are
    // records, not accounts.)
    const technicianLabels = flatNav("technician").map((item) => item.label);
    expect(technicianLabels).toEqual(
      expect.arrayContaining(["Monitoring Records", "Geo-Tagging Map", "Field Visits"]),
    );
    for (const forbidden of ["User Management", "Roles & Permissions", "System Settings", "Reports"]) {
      expect(technicianLabels).not.toContain(forbidden);
    }

    // The farmer role is fully gone from the config: flatNav answers empty.
    expect(flatNav("farmer")).toEqual([]);
  });
});
