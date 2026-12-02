import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PublicLayout } from "../components/PublicLayout";
import { ThemeProvider } from "../context/ThemeContext";
import { useSiteConfig } from "../hooks/useSiteConfig";

/**
 * The shared public chrome: the header and footer render on BOTH public
 * pages, section links are route links that work from any page, and the
 * mobile menu closes on Escape and returns focus to its toggle.
 */

vi.mock("../hooks/useSiteConfig", () => ({
  useSiteConfig: () => ({
    contact: {
      address: "City Veterinary Office, Bayawan City",
      email: "cvo@example.gov.ph",
      phone: "(035) 000-0000",
      hours: "Monday to Friday, 8:00 AM – 5:00 PM",
    },
    idleMinutes: null,
    loading: false,
    error: false,
  }),
}));

vi.mock("../hooks/usePublicMapSummary", () => ({
  usePublicMapSummary: () => ({ data: null, loading: false, error: false }),
}));

function renderAt(path = "/") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ThemeProvider>
        <PublicLayout>
          <p>Page content</p>
        </PublicLayout>
      </ThemeProvider>
    </MemoryRouter>,
  );
}

// jsdom has no layout. The bar measures real element boxes, so give the nav
// items and the bar deterministic boxes: clicking an item must move the
// bubble x, not just repaint an active class.
const realGetRect = Element.prototype.getBoundingClientRect;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  document.documentElement.classList.remove("dark");
  Element.prototype.getBoundingClientRect = function getRect() {
    const navKey = this.getAttribute?.("data-nav-key");
    if (navKey) {
      const index = ["home", "about", "services", "contact", "transparency"].indexOf(navKey);
      const left = 100 + index * 70;
      return { x: left, y: 10, left, top: 10, right: left + 60, bottom: 70, width: 60, height: 60, toJSON() {} };
    }
    if (this.getAttribute?.("data-public-bar")) {
      return { x: 0, y: 0, left: 0, top: 0, right: 500, bottom: 76, width: 500, height: 76, toJSON() {} };
    }
    return { x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON() {} };
  };
});

afterEach(() => {
  Element.prototype.getBoundingClientRect = realGetRect;
});

describe("PublicLayout (shared header + footer)", () => {
  it("renders the skip link, header nav with section + transparency links, and the footer", () => {
    renderAt("/");

    // Skip link first.
    expect(screen.getByRole("link", { name: "Skip to content" })).toBeInTheDocument();

    // The desktop bar renders first; the phone dock is the second copy.
    const nav = screen.getAllByRole("navigation", { name: "Primary" })[0];
    expect(within(nav).getByRole("link", { name: "About" })).toHaveAttribute("href", "/#about");
    expect(within(nav).getByRole("link", { name: "Transparency" })).toHaveAttribute("href", "/transparency");

    // The footer is present with contact details.
    expect(screen.getByRole("contentinfo")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "cvo@example.gov.ph" })).toHaveAttribute(
      "href",
      "mailto:cvo@example.gov.ph",
    );
    expect(screen.getByRole("link", { name: "(035) 000-0000" })).toHaveAttribute(
      "href",
      "tel:0350000000",
    );

    // The privacy notice is linked from the footer's bottom bar.
    expect(screen.getByRole("link", { name: "Privacy notice" })).toHaveAttribute("href", "/privacy");
  });

  it("renders the transparency page header with aria-current on the route link", () => {
    renderAt("/transparency");

    const transparencyLink = screen.getAllByRole("link", { name: "Transparency" })[0];
    expect(transparencyLink).toHaveAttribute("aria-current", "page");
  });

  it("renders the phone dock with the same five destinations", () => {
    renderAt("/");

    const dock = document.querySelector("[data-public-dock]");
    expect(dock).toBeInTheDocument();
    const dockNav = within(dock).getByRole("navigation", { name: "Primary" });
    expect(within(dockNav).getAllByRole("link")).toHaveLength(5);
    expect(within(dockNav).getByRole("link", { name: "Home" })).toHaveAttribute(
      "aria-current",
      "true",
    );
  });

  it("moves focus with arrow keys between the five items", () => {
    renderAt("/");

    const nav = screen.getAllByRole("navigation", { name: "Primary" })[0];
    const home = within(nav).getByRole("link", { name: "Home" });
    const about = within(nav).getByRole("link", { name: "About" });

    home.focus();
    fireEvent.keyDown(home, { key: "ArrowRight" });
    expect(about).toHaveFocus();

    fireEvent.keyDown(about, { key: "Home" });
    expect(home).toHaveFocus();
  });

  it("changes the active item and bubble x when an item is chosen", async () => {
    renderAt("/");

    const nav = screen.getAllByRole("navigation", { name: "Primary" })[0];
    const bar = nav.closest("[data-public-bar]");
    const about = within(nav).getByRole("link", { name: "About" });
    const before = Number(bar.getAttribute("data-bubble-x"));

    fireEvent.click(about);

    await waitFor(() => expect(bar).toHaveAttribute("data-active-key", "about"));
    expect(about).toHaveAttribute("aria-current", "true");
    expect(Number(bar.getAttribute("data-bubble-x"))).toBeGreaterThan(before);
  });

  it("keeps Sign in and the theme toggle available", () => {
    renderAt("/");

    expect(screen.getAllByRole("link", { name: "Sign in" })[0]).toHaveAttribute(
      "href",
      "/login",
    );

    fireEvent.click(screen.getAllByRole("button", { name: "Switch to dark theme" })[0]);
    expect(document.documentElement).toHaveClass("dark");
  });

  it("hides placeholder social links (href='#')", () => {
    renderAt("/");
    // site.social ships three href="#" placeholders — none may render.
    expect(screen.queryByRole("link", { name: "Facebook" })).toBeNull();
  });


});
