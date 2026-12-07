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
      className="public-on-dark relative z-10 bg-cvo-navy/95 pb-[calc(5.5rem+env(safe-area-inset-bottom))] text-white/70 md:pb-0"
      aria-label="Contact"
    >
      <div className="mx-auto grid max-w-6xl grid-cols-2 gap-x-6 gap-y-8 px-4 py-10 sm:gap-x-8 sm:px-6 sm:py-12 md:grid-cols-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,0.7fr)_minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-10 lg:py-14">
        <div className="col-span-2 min-w-0 lg:col-span-1">
          <Brand subtitle={site.office} onBrand />
          <p className="mt-3 max-w-sm text-[0.8125rem] leading-5 text-white/65 sm:text-sm sm:leading-relaxed">
            {site.tagline}
          </p>
          <p className="mt-3 max-w-sm text-[0.8125rem] leading-5 text-white/65 sm:text-sm sm:leading-relaxed">
            Public figures for {site.city} are on the{" "}
            <Link
              to="/transparency"
              className="font-medium text-cvo-glint underline-offset-2 hover:text-white hover:underline"
            >
              transparency dashboard
            </Link>{" "}
            — aggregate counts only, never personal records.
          </p>
        </div>

        <div className="min-w-0">
          <h2 className="font-display text-xs font-semibold tracking-[0.16em] text-white uppercase">
            Quick links
          </h2>
          <ul className="mt-1 text-sm lg:mt-4 lg:space-y-2.5">
            {navLinks.map((link) => (
              <li key={link.href}>
                <Link
                  to={{ pathname: "/", hash: link.href.slice(1) }}
                  className="flex min-h-11 items-center text-white/65 underline-offset-2 hover:text-white hover:underline lg:inline lg:min-h-0"
                >
                  {link.label}
                </Link>
              </li>
            ))}
            <li>
              <Link
                to="/transparency"
                className="flex min-h-11 items-center text-white/65 underline-offset-2 hover:text-white hover:underline lg:inline lg:min-h-0"
              >
                Transparency dashboard
              </Link>
            </li>
            <li>
              <Link
                to="/login"
                className="flex min-h-11 items-center text-white/65 underline-offset-2 hover:text-white hover:underline lg:inline lg:min-h-0"
              >
                Sign in
              </Link>
            </li>
          </ul>
        </div>

        <div className="min-w-0">
          <h2 className="font-display text-xs font-semibold tracking-[0.16em] text-white uppercase">
            Program
          </h2>
          <ul className="mt-1 text-sm lg:mt-4 lg:space-y-2.5">
            <li>
              <Link
                to={{ pathname: "/", hash: "#services" }}
                className="flex min-h-11 items-center text-white/65 underline-offset-2 hover:text-white hover:underline lg:inline lg:min-h-0"
              >
                Dispersal program
              </Link>
            </li>
            <li>
              <Link
                to={{ pathname: "/", hash: "#services" }}
                className="flex min-h-11 items-center text-white/65 underline-offset-2 hover:text-white hover:underline lg:inline lg:min-h-0"
              >
                Field monitoring
              </Link>
            </li>
            <li>
              <Link
                to={{ pathname: "/", hash: "#about" }}
                className="flex min-h-11 items-center text-white/65 underline-offset-2 hover:text-white hover:underline lg:inline lg:min-h-0"
              >
                About the office
              </Link>
            </li>
          </ul>

          {/* Social icons render ONLY when the link is a real destination —
              shipped placeholders (href="#") stay hidden. */}
          <div className="mt-3 flex gap-2.5 lg:mt-5 lg:gap-2">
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

        <div className="col-span-2 min-w-0 md:col-span-4 lg:col-span-1">
          <h2 className="font-display text-xs font-semibold tracking-[0.16em] text-white uppercase">
            Contact the office
          </h2>
          <ul className="mt-1 text-sm text-white/65 md:grid md:grid-cols-3 md:gap-x-6 md:gap-y-1 lg:mt-4 lg:block lg:space-y-3">
            {contact.address ? (
              <li className="md:col-span-3">
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(contact.address)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="group flex min-h-11 items-start gap-3 underline-offset-2 hover:text-white lg:min-h-0"
                >
                  <Icon name="map-pin" className="mt-0.5 h-5 w-5 shrink-0 text-cvo-glint" />
                  <span className="min-w-0">
                    {contact.address}
                    <span className="mt-0.5 block text-xs font-medium text-cvo-glint underline-offset-2 group-hover:text-white group-hover:underline lg:mt-0 lg:ml-1 lg:inline">
                      Get directions
                    </span>
                  </span>
                </a>
              </li>
            ) : null}
            <li>
              <a
                href={`mailto:${contact.email}`}
                className="flex min-h-11 items-center gap-3 underline-offset-2 hover:text-white hover:underline lg:min-h-0"
              >
                <Icon name="mail" className="h-5 w-5 shrink-0 text-cvo-glint" />
                <span className="min-w-0 break-words">{contact.email}</span>
              </a>
            </li>
            <li>
              <a
                href={`tel:${String(contact.phone).replace(/[^+\d]/g, "")}`}
                className="flex min-h-11 items-center gap-3 underline-offset-2 hover:text-white hover:underline lg:min-h-0"
              >
                <Icon name="phone" className="h-5 w-5 shrink-0 text-cvo-glint" />
                <span className="min-w-0">{contact.phone}</span>
              </a>
            </li>
            <li className="flex min-h-11 items-center gap-3 lg:min-h-0">
              <Icon name="clock" className="h-5 w-5 shrink-0 text-cvo-glint" />
              <span className="min-w-0">{contact.hours}</span>
            </li>
          </ul>
        </div>
      </div>

      <div className="border-t border-white/10">
        <div className="mx-auto max-w-6xl px-4 py-4 text-center text-xs text-white/70 sm:px-6 sm:py-5">
          <div className="flex flex-col items-center gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-2 sm:text-left">
            <p>
              © {new Date().getFullYear()} {site.office}, {site.city},{" "}
              {site.province}. All rights reserved.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0 sm:justify-end sm:gap-x-3">
            <Link
              to="/privacy"
              className="inline-flex min-h-11 items-center underline-offset-2 hover:text-white hover:underline lg:min-h-0"
            >
              Privacy notice
            </Link>
            <span aria-hidden="true" className="hidden lg:inline">·</span>
            <Link
              to="/terms"
              className="inline-flex min-h-11 items-center underline-offset-2 hover:text-white hover:underline lg:min-h-0"
            >
              Terms of use
            </Link>
            <span aria-hidden="true" className="hidden lg:inline">·</span>
              <p>Government of the Philippines · City Government of {site.city}</p>
            </div>
          </div>
          <p className="mt-2 text-center text-xs text-white/55">
            Developed by: Kylle Ian D. Acibron
          </p>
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