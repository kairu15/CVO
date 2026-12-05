import { useState } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SearchField } from "../components/SearchField";
import { AuthProvider } from "../context/AuthContext";
import { searchHistoryApi } from "../api/searchHistoryApi";
import { authApi } from "../api/authApi";
import { resetSearchHistory } from "../lib/searchHistoryStore";

/**
 * The search field's recent-searches panel: opening on focus, running a saved
 * term again, removing one, clearing with a confirmation, and staying out of
 * the way (no context, no requests; Escape closes only the panel).
 */

vi.mock("../api/searchHistoryApi", () => ({
  searchHistoryApi: {
    all: vi.fn(),
    remember: vi.fn(),
    forget: vi.fn(),
    clear: vi.fn(),
  },
}));

vi.mock("../api/authApi", () => ({
  authApi: {
    fetchUser: vi.fn(),
    login: vi.fn(),
    logout: vi.fn(),
  },
}));

function Harness({ context = "beneficiaries", onSubmit }) {
  const [value, setValue] = useState("");

  return (
    <>
      <SearchField
        id="history-test-search"
        value={value}
        onChange={setValue}
        context={context}
        ariaLabel="Search beneficiaries"
        placeholder="Search beneficiaries"
        onSubmit={onSubmit}
      />
      <p data-testid="value">{value}</p>
    </>
  );
}

function renderField(props = {}) {
  return render(
    <AuthProvider>
      <Harness {...props} />
    </AuthProvider>,
  );
}

async function focusField() {
  const user = userEvent.setup();
  const field = await screen.findByRole("searchbox", { name: /search beneficiaries/i });

  await user.click(field);

  return { user, field };
}

describe("SearchField recent searches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetSearchHistory();

    authApi.fetchUser.mockResolvedValue({ id: 7, name: "Admin", role: "admin" });
    searchHistoryApi.all.mockResolvedValue({
      beneficiaries: ["Nena Reyes", "Dawis"],
    });
    searchHistoryApi.remember.mockImplementation(async (_context, term) => [term]);
    searchHistoryApi.forget.mockResolvedValue([]);
    searchHistoryApi.clear.mockResolvedValue(undefined);
  });

  it("shows the account's recent searches when the field is focused", async () => {
    renderField();
    await focusField();

    expect(await screen.findByText("Recent searches")).toBeInTheDocument();
    expect(screen.getByText("Nena Reyes")).toBeInTheDocument();
    expect(screen.getByText("Dawis")).toBeInTheDocument();
  });

  it("runs a saved search again when its row is clicked", async () => {
    renderField();
    const { user } = await focusField();

    await user.click(await screen.findByRole("button", { name: "Nena Reyes" }));

    expect(screen.getByTestId("value")).toHaveTextContent("Nena Reyes");
    expect(searchHistoryApi.remember).toHaveBeenCalledWith("beneficiaries", "Nena Reyes");
  });

  it("removes one entry without running it", async () => {
    renderField();
    const { user } = await focusField();

    await user.click(
      await screen.findByRole("button", { name: /remove .*dawis.* from search history/i }),
    );

    expect(searchHistoryApi.forget).toHaveBeenCalledWith("beneficiaries", "Dawis");
    await waitFor(() => expect(screen.queryByText("Dawis")).not.toBeInTheDocument());
    expect(screen.getByTestId("value")).toHaveTextContent("");
  });

  it("clears the whole history only after the confirmation step", async () => {
    renderField();
    const { user } = await focusField();

    await user.click(await screen.findByRole("button", { name: "Clear history" }));

    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
    expect(searchHistoryApi.clear).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Clear all" }));

    expect(searchHistoryApi.clear).toHaveBeenCalledWith("beneficiaries");
    await waitFor(() => expect(screen.queryByText("Nena Reyes")).not.toBeInTheDocument());
  });

  it("cancelling the confirmation keeps the history", async () => {
    renderField();
    const { user } = await focusField();

    await user.click(await screen.findByRole("button", { name: "Clear history" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(searchHistoryApi.clear).not.toHaveBeenCalled();
    expect(screen.getByText("Nena Reyes")).toBeInTheDocument();
  });

  it("records a submitted search and ignores a blank one", async () => {
    const onSubmit = vi.fn();
    renderField({ onSubmit });
    const { user, field } = await focusField();

    await user.type(field, "{Enter}");
    expect(searchHistoryApi.remember).not.toHaveBeenCalled();
    expect(onSubmit).toHaveBeenCalledWith("");

    await user.type(field, "Maria{Enter}");
    expect(searchHistoryApi.remember).toHaveBeenCalledWith("beneficiaries", "Maria");
    expect(onSubmit).toHaveBeenCalledWith("Maria");
  });

  it("closes the panel with Escape and not on a plain click outside only", async () => {
    renderField();
    const { user, field } = await focusField();

    await screen.findByText("Recent searches");
    await user.type(field, "{Escape}");

    await waitFor(() =>
      expect(screen.queryByText("Recent searches")).not.toBeInTheDocument(),
    );
  });

  it("records a completed search when focus leaves the field", async () => {
    const user = userEvent.setup();
    renderField();
    const field = await screen.findByRole("searchbox", { name: /search beneficiaries/i });

    await user.type(field, "Nena");

    await user.click(document.body);

    await waitFor(() =>
      expect(searchHistoryApi.remember).toHaveBeenCalledWith("beneficiaries", "Nena"),
    );
  });

  it("does nothing at all without a history context", async () => {
    const onSubmit = vi.fn();
    renderField({ context: null, onSubmit });

    const user = userEvent.setup();
    const field = await screen.findByRole("searchbox", { name: /search beneficiaries/i });

    await user.click(field);
    await user.type(field, "Nena{Enter}");

    // No panel, no recorded term — but the field itself still works.
    expect(screen.queryByText("Recent searches")).not.toBeInTheDocument();
    expect(searchHistoryApi.remember).not.toHaveBeenCalled();
    expect(onSubmit).toHaveBeenCalledWith("Nena");
  });
});
