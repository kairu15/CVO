import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { Brand } from "./Brand";
import { HeroBackdrop } from "./effects/HeroBackdrop";
import { Icon } from "./Icons";
import { isRealLink, navLinks, site } from "../config/site";
import { useSiteConfig } from "../hooks/useSiteConfig";
import { PublicTopBar } from "./PublicTopBar";

/**
 * The shared public chrome: skip link, floating bubble navigation,
 * `<main id="main">` and footer — one copy for the landing page and the
 * transparency page, so they cannot drift.
 *
 * Section links are ROUTE links (`/#about`), so they work from any public
 * route; `useScrollToHash` scrolls to the section on arrival and the sections
 * carry the nav offset in `scroll-margin-top`.
 *
 * "Transparency" is a route link carrying `aria-current="page"` there, and the
 * landing page's IntersectionObserver drives the section highlight.
 */
export function PublicLayout({ children, activeSection = null }) {
  return (
    <div className="relative isolate min-h-screen bg-cvo-mist">
      {/* One WebGL scene for the whole public site: fixed behind the content,
          so Home, About, Services, Contact and Transparency share a single
          continuous background (one context, not one per section). */}
      <HeroBackdrop fixed />

      {/* Skip link: first focusable element on every public page. */}
      <a
        href="#main"
        className="sr-only focus-visible:not-sr-only focus-visible:absolute focus-visible:left-4 focus-visible:top-4 focus-visible:z-[80] focus-visible:rounded-pill focus-visible:bg-cvo-teal focus-visible:px-4 focus-visible:py-2 focus-visible:text-sm focus-visible:font-semibold focus-visible:text-white"
      >
        Skip to content
      </a>

      <PublicTopBar activeSection={activeSection} />

      <main id="main" tabIndex={-1} className="relative z-10" data-tour="public-main">
        {children}
      </main>

      <PublicFooter />
    </div>
  );
}

/**
 * The shared public footer — the canonical quick-contact block. The nav's
 * "Contact" link targets the landing page's contact section (contact details,
 * map and form), which sits directly above this footer there.
 */
export function PublicFooter() {
  const { contact } = useSiteConfig();

  return (
    <footer
      data-tour="public-footer"
      className="public-on-dark relative z-10 bg-cvo-navy/95 pb-24 text-white/70 md:pb-0"
      aria-label="Contact"
    >
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,0.7fr)_minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <div>
          <Brand subtitle={site.office} onBrand />
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-white/65">
            {site.tagline}
          </p>
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-white/65">
            Public figures for {site.city} are always available on the{" "}
            <Link
              to="/transparency"
              className="font-medium text-cvo-glint underline-offset-2 hover:text-white hover:underline"
            >
              transparency dashboard
            </Link>{" "}
            — aggregate counts only, never personal records.
          </p>
        </div>

        <div>
          <h2 className="font-display text-xs font-semibold tracking-[0.16em] text-white uppercase">
            Quick links
          </h2>
          <ul className="mt-4 space-y-2.5 text-sm">
            {navLinks.map((link) => (
              <li key={link.href}>
                <Link
                  to={{ pathname: "/", hash: link.href.slice(1) }}
                  className="text-white/65 underline-offset-2 hover:text-white hover:underline"
                >
                  {link.label}
                </Link>
              </li>
            ))}
            <li>
              <Link
                to="/transparency"
                className="text-white/65 underline-offset-2 hover:text-white hover:underline"
              >
                Transparency dashboard
              </Link>
            </li>
            <li>
              <Link
                to="/login"
                className="text-white/65 underline-offset-2 hover:text-white hover:underline"
              >
                Sign in
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <h2 className="font-display text-xs font-semibold tracking-[0.16em] text-white uppercase">
            Program
          </h2>
          <ul className="mt-4 space-y-2.5 text-sm">
            <li>
              <Link
                to={{ pathname: "/", hash: "#services" }}
                className="text-white/65 underline-offset-2 hover:text-white hover:underline"
              >
                Dispersal program
              </Link>
            </li>
            <li>
              <Link
                to={{ pathname: "/", hash: "#services" }}
                className="text-white/65 underline-offset-2 hover:text-white hover:underline"
              >
                Field monitoring
              </Link>
            </li>
            <li>
              <Link
                to={{ pathname: "/", hash: "#about" }}
                className="text-white/65 underline-offset-2 hover:text-white hover:underline"
              >
                About the office
              </Link>
            </li>
          </ul>

          {/* Social icons render ONLY when the link is a real destination —
              shipped placeholders (href="#") stay hidden. */}
          <div className="mt-5 flex gap-2">
            {site.social
              .filter((channel) => isRealLink(channel.href))
              .map((channel) => (
                <a
                  key={channel.label}
                  href={channel.href}
                  aria-label={channel.label}
                  className="grid h-11 w-11 place-items-center rounded-xl border border-white/15 text-white/70 transition hover:border-cvo-glint/50 hover:bg-white/10 hover:text-white"
                >
                  <Icon name={channel.icon} className="h-4 w-4" />
                </a>
              ))}
          </div>
        </div>

        <div>
          <h2 className="font-display text-xs font-semibold tracking-[0.16em] text-white uppercase">
            Contact the office
          </h2>
          <ul className="mt-4 space-y-3 text-sm text-white/65">
            <li className="flex gap-3">
              <Icon name="map-pin" className="h-5 w-5 shrink-0 text-cvo-glint" />
              <span>
                {contact.address}
                {contact.address && (
                  <>
                    {" · "}
                    <a
                      href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(contact.address)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-cvo-glint underline-offset-2 hover:text-white hover:underline"
                    >
                      Get directions
                    </a>
                  </>
                )}
              </span>
            </li>
            <li className="flex gap-3">
              <Icon name="mail" className="h-5 w-5 shrink-0 text-cvo-glint" />
              <a
                href={`mailto:${contact.email}`}
                className="underline-offset-2 hover:text-white hover:underline"
              >
                {contact.email}
              </a>
            </li>
            <li className="flex gap-3">
              <Icon name="phone" className="h-5 w-5 shrink-0 text-cvo-glint" />
              <a
                href={`tel:${String(contact.phone).replace(/[^+\d]/g, "")}`}
                className="underline-offset-2 hover:text-white hover:underline"
              >
                {contact.phone}
              </a>
            </li>
            <li className="flex gap-3">
              <Icon name="clock" className="h-5 w-5 shrink-0 text-cvo-glint" />
              <span>{contact.hours}</span>
            </li>
          </ul>
        </div>
      </div>

      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-5 text-xs text-white/50 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>
            © {new Date().getFullYear()} {site.office}, {site.city},{" "}
            {site.province}. All rights reserved.
          </p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Link
              to="/privacy"
              className="underline-offset-2 hover:text-white hover:underline"
            >
              Privacy notice
            </Link>
            <span aria-hidden="true">·</span>
            <p>Government of the Philippines · City Government of {site.city}</p>
          </div>
        </div>
      </div>
    </footer>
  );
}

/**
 * Scrolls to `location.hash` whenever it changes (arriving at `/#about` from
 * another route, or choosing a section link). Honors prefers-reduced-motion.
 * Call this from inside the Router tree.
 */
export function useScrollToHash() {
  const { hash } = useLocation();

  useEffect(() => {
    if (!hash) return;

    const id = hash.replace(/^#/, "");
    const element = document.getElementById(id);
    if (!element) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    element.scrollIntoView({
      behavior: reduced ? "auto" : "smooth",
      block: "start",
    });
  }, [hash]);
}