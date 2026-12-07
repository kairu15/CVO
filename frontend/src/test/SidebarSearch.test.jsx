import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SidebarSearch } from "../components/SidebarSearch";
import { visibleNav } from "../config/roles";
import { searchHistoryApi } from "../api/searchHistoryApi";
import { resetSearchHistory, setSearchHistoryUser } from "../lib/searchHistoryStore";

vi.mock("../api/searchHistoryApi", () => ({
  searchHistoryApi: {
    all: vi.fn(),
    remember: vi.fn(),
    forget: vi.fn(),
    clear: vi.fn(),
  },
}));

function renderSearch({ role = "admin", permissions = null } = {}) {
  return render(
    <MemoryRouter initialEntries={["/start"]}>
      <Routes>
        <Route
          path="/start"
          element={<SidebarSearch bands={visibleNav(role, permissions)} />}
        />
        <Route path="/dashboard/admin/monitoring" element={<p>Monitoring page</p>} />
        <Route path="/dashboard/admin/audit" element={<p>Audit page</p>} />
        <Route path="/dashboard/admin/users" element={<p>Users page</p>} />
        <Route path="/dashboard/technician/health-records" element={<p>Health page</p>} />
        <Route path="/dashboard/profile" element={<p>Profile page</p>} />
        <Route path="*" element={<p>Other page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

function field() {
  return screen.getByRole("combobox", { name: /search navigation/i });
}

beforeEach(() => {
  vi.clearAllMocks();
  resetSearchHistory();

  // jsdom has no layout; treat the rendered input as visible so the Ctrl/Cmd+K
  // handler behaves as it does in a browser.
  Element.prototype.getClientRects = () => [{ width: 1, height: 1 }];

  searchHistoryApi.all.mockResolvedValue({});
  searchHistoryApi.remember.mockImplementation(async (_context, term) => [term]);
  searchHistoryApi.forget.mockResolvedValue([]);
  searchHistoryApi.clear.mockResolvedValue(undefined);
});

afterEach(() => {
  resetSearchHistory();
});

describe("SidebarSearch", () => {
  it("matches admin page labels and shows the result icons", async () => {
    const user = userEvent.setup();
    renderSearch();

    await user.type(field(), "monitor");

    expect(await screen.findByRole("button", { name: /monitoring records/i })).toBeInTheDocument();
    expect(screen.queryByText("Health Records")).not.toBeInTheDocument();
  });

  it("finds the profile page even though it lives in the account menu", async () => {
    const user = userEvent.setup();
    renderSearch();

    await user.type(field(), "profile");
    await user.click(await screen.findByRole("button", { name: "Profile" }));

    expect(await screen.findByText("Profile page")).toBeInTheDocument();
  });

  it("only searches the permissions the account holds", async () => {
    const user = userEvent.setup();
    renderSearch({ permissions: ["view_flight_path"] });

    await user.type(field(), "user");

    expect(await screen.findByText("No results found")).toBeInTheDocument();
    expect(screen.queryByText("User Management")).not.toBeInTheDocument();
  });

  it("does not leak administrator pages into a technician's results", async () => {
    const user = userEvent.setup();
    renderSearch({
      role: "technician",
      // A realistic technician capability set: no `manage_users`, so the
      // admin cross-role tools (User Management) stay out of results.
      permissions: [
        "monitoring.view",
        "health_records.view",
        "case_notes.view",
        "manage_contact_messages",
        "view_flight_path",
        "field_visits.view",
        "view_analytics",
        "manage_dispersal",
        "manage_redispersal",
      ],
    });

    await user.type(field(), "health");

    expect(await screen.findByRole("button", { name: "Health Records" })).toBeInTheDocument();

    await user.clear(field());
    await user.type(field(), "users");

    expect(await screen.findByText("No results found")).toBeInTheDocument();
  });

  it("matches keywords and opens the selected page", async () => {
    searchHistoryApi.all.mockResolvedValue({});
    setSearchHistoryUser(7);

    const user = userEvent.setup();
    renderSearch();

    await user.type(field(), "accounts");

    const option = await screen.findByRole("button", { name: "User Management" });
    expect(option).toBeInTheDocument();

    await user.click(option);

    expect(await screen.findByText("Users page")).toBeInTheDocument();
    expect(searchHistoryApi.remember).toHaveBeenCalledWith("navigation", "accounts");
  });

  it("focuses with Ctrl+K and opens the first result with Enter", async () => {
    const user = userEvent.setup();
    renderSearch();

    await user.keyboard("{Control>}k{/Control}");
    expect(field()).toHaveFocus();

    await user.keyboard("audit");
    await user.keyboard("{Enter}");

    expect(await screen.findByText("Audit page")).toBeInTheDocument();
  });

  it("shows recent navigation searches when focused and empty, and reuses one", async () => {
    searchHistoryApi.all.mockResolvedValue({ navigation: ["monitor records"] });
    setSearchHistoryUser(7);

    const user = userEvent.setup();
    renderSearch();

    await user.click(field());

    expect(await screen.findByText("Recent navigation searches")).toBeInTheDocument();
    const term = await screen.findByText("monitor records");

    await user.click(term);

    await waitFor(() => expect(field()).toHaveValue("monitor records"));
    expect(await screen.findByRole("button", { name: "Monitoring Records" })).toBeInTheDocument();
  });

  it("removes an individual history entry without navigating", async () => {
    searchHistoryApi.all.mockResolvedValue({ navigation: ["monitor records"] });
    setSearchHistoryUser(7);

    const user = userEvent.setup();
    renderSearch();

    await user.click(field());
    await screen.findByText("monitor records");

    await user.click(
      screen.getByRole("button", { name: /remove “monitor records” from search history/i }),
    );

    await waitFor(() =>
      expect(searchHistoryApi.forget).toHaveBeenCalledWith("navigation", "monitor records"),
    );
    expect(screen.queryByText("Monitoring page")).not.toBeInTheDocument();
  });

  it("Escape closes the results and clears focus", async () => {
    const user = userEvent.setup();
    renderSearch();

    await user.type(field(), "audit");
    await screen.findByRole("button", { name: "Audit Trail" });

    await user.keyboard("{Escape}");

    expect(field()).not.toHaveFocus();
    expect(screen.queryByRole("button", { name: "Audit Trail" })).not.toBeInTheDocument();
  });
});
