import { useRef } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TourProvider, useTour } from "../tour/TourProvider";

const auth = vi.hoisted(() => ({ role: "admin" }));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 1, role: auth.role, permissions: ["beneficiaries.view"] },
  }),
}));

vi.mock("../tour/tourRoutes", () => {
  const entry = {
    id: "test",
    path: "/test",
    nameKey: "tour.beneficiaries.name",
    load: async () => ({
      default: {
        steps: [
          {
            id: "one",
            target: "#target-one",
            titleKey: "tour.beneficiaries.overview.title",
            bodyKey: "tour.beneficiaries.overview.body",
          },
          {
            id: "missing",
            target: "#not-there",
            titleKey: "tour.beneficiaries.add.title",
            bodyKey: "tour.beneficiaries.add.body",
          },
          {
            id: "three",
            target: "#target-three",
            titleKey: "tour.beneficiaries.list.title",
            bodyKey: "tour.beneficiaries.list.body",
          },
        ],
      },
    }),
  };

  return {
    tourById: (id) => (id === "test" ? entry : null),
    tourForPath: (path) => (path === "/test" ? entry : null),
  };
});

function Harness() {
  const { start } = useTour();
  const help = useRef(null);

  return (
    <div>
      <div id="target-one" style={{ width: 100, height: 40 }} />
      <div id="target-three" style={{ width: 100, height: 40 }} />
      <button
        ref={help}
        type="button"
        data-tour="tour-help"
        onClick={() => start("test", help.current)}
      >
        Help
      </button>
    </div>
  );
}

function renderTour() {
  return render(
    <MemoryRouter initialEntries={["/test"]}>
      <TourProvider>
        <Harness />
      </TourProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  auth.role = "admin";
  // Mark the tour seen so the first-visit prompt never races these assertions.
  localStorage.setItem(
    "cvo.tour.v1:1:test",
    JSON.stringify({ done: true, dismissed: true }),
  );

  Object.defineProperty(HTMLElement.prototype, "getBoundingClientRect", {
    configurable: true,
    value() {
      if (this.classList?.contains("tour-card")) {
        return {
          x: 400, y: 400, left: 400, top: 400, right: 772, bottom: 640,
          width: 372, height: 240, toJSON() {},
        };
      }
      return {
        x: 100, y: 100, left: 100, top: 100, right: 200, bottom: 140,
        width: 100, height: 40, toJSON() {},
      };
    },
  });

  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = vi.fn();
});

describe("TourProvider", () => {
  it("starts, advances, goes back and ends with Escape, returning focus", async () => {
    const user = userEvent.setup();
    renderTour();

    const help = screen.getByRole("button", { name: "Help" });
    await user.click(help);

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("Every household in one directory")).toBeInTheDocument();

    await user.keyboard("{ArrowRight}");
    expect(
      await screen.findByText("Review and act on a row", {}, { timeout: 4000 }),
    ).toBeInTheDocument();

    await user.keyboard("{ArrowLeft}");
    expect(
      await screen.findByText("Every household in one directory", {}, { timeout: 4000 }),
    ).toBeInTheDocument();

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(help).toHaveFocus();
  });

  it("skips a step whose target is missing and continues to the next one", async () => {
    const user = userEvent.setup();
    renderTour();

    await user.click(screen.getByRole("button", { name: "Help" }));
    await screen.findByRole("dialog");

    await user.click(screen.getByRole("button", { name: /^Next/ }));

    // Step two is skipped; step three appears without a crash.
    expect(
      await screen.findByText("Review and act on a row", {}, { timeout: 3000 }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Register a new beneficiary")).not.toBeInTheDocument();
  });

  it("persists completion per user and tour", async () => {
    const user = userEvent.setup();
    renderTour();

    await user.click(screen.getByRole("button", { name: "Help" }));
    await screen.findByRole("dialog");
    await user.click(screen.getByRole("button", { name: /^Next/ }));
    await screen.findByText("Review and act on a row", {}, { timeout: 3000 });
    await user.click(screen.getByRole("button", { name: /^Done/ }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(JSON.parse(localStorage.getItem("cvo.tour.v1:1:test"))).toMatchObject({
      done: true,
    });
  });

  it("offers the first-visit prompt once and respects Don't show again", async () => {
    localStorage.clear();
    const user = userEvent.setup();
    const first = renderTour();

    await user.click(
      await screen.findByRole("button", { name: "Don't show again" }, { timeout: 3000 }),
    );
    expect(screen.queryByText("Take a quick tour?")).not.toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem("cvo.tour.v1:1:test"))).toMatchObject({
      dismissed: true,
    });

    first.unmount();
    renderTour();
    await new Promise((resolve) => setTimeout(resolve, 1300));
    expect(screen.queryByText("Take a quick tour?")).not.toBeInTheDocument();
  });
});
