import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { navLinks, site } from "../config/site";
import { useThemeOptional } from "../context/ThemeContext";
import { TourButton } from "../tour/TourButton";
import { Brand } from "./Brand";
import { Icon } from "./Icons";

/**
 * The public site's floating bubble navigation.
 *
 * The bar is one real SVG surface per breakpoint: a rounded rectangle whose
 * top edge is cut by a smooth notch. The notch is an actual path, not a
 * pseudo-element or a blurred circle, and its x is measured from the active
 * link's centre. The bubble and the notch move together, but the notch follows
 * with a short ease so the two feel connected rather than glued.
 *
 * Desktop gets one floating bar; phones get a slim top pill (brand, help,
 * theme, sign in) and a bottom dock with the same five destinations.
 */

const TRANSPARENCY = {
  key: "transparency",
  label: "Transparency",
  href: "/transparency",
  icon: "eye",
  labelKey: "common.nav.transparency",
};

const NAV_ITEMS = [...navLinks, TRANSPARENCY];
const BUBBLE_SIZE = 58;
const BUBBLE_RISE = 22;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/** A rounded rectangle with a circular concave seat for the bubble. */
function notchPath(width, height, cx, variant = "bar") {
  const corner = Math.min(28, height / 2);
  // The seat follows the bubble's outer circle exactly. Cutting a wider or
  // shallower U left the page showing through between the bar and the ring.
  // Match the orb's outer edge (27px dock / 29px bar) so no page shows
  // through between the seat and its white border.
  const bubbleRadius = variant === "dock" ? 27.5 : 29.5;
  const bubbleCenterY = 7;
  const mouthHalf = Math.sqrt(
    bubbleRadius * bubbleRadius - bubbleCenterY * bubbleCenterY,
  );
  const inset = Math.ceil(mouthHalf) + corner + 4;
  const x = clamp(cx, inset, Math.max(inset, width - inset));
  const left = x - mouthHalf;
  const right = x + mouthHalf;

  return [
    `M ${corner} 0`,
    `H ${left}`,
    `A ${bubbleRadius} ${bubbleRadius} 0 1 0 ${right} 0`,
    `H ${width - corner}`,
    `Q ${width} 0 ${width} ${corner}`,
    `V ${height - corner}`,
    `Q ${width} ${height} ${width - corner} ${height}`,
    `H ${corner}`,
    `Q 0 ${height} 0 ${height - corner}`,
    `V ${corner}`,
    `Q 0 0 ${corner} 0`,
    "Z",
  ].join(" ");
}

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(
    () =>
      typeof window !== "undefined" &&
      Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches),
  );

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return undefined;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = (event) => setReduced(event.matches);
    media.addEventListener?.("change", onChange);
    return () => media.removeEventListener?.("change", onChange);
  }, []);

  return reduced;
}

function ThemeButton() {
  const { t } = useTranslation();
  const theme = useThemeOptional();
  if (!theme) return null;

  const dark = theme.theme === "dark";
  return (
    <button
      type="button"
      onClick={theme.toggleTheme}
      aria-label={t(dark ? "common.theme.toLight" : "common.theme.toDark")}
      title={t(dark ? "common.theme.toLight" : "common.theme.toDark")}
      className="public-nav__icon-button"
    >
      <Icon name={dark ? "sun" : "moon"} className="h-[18px] w-[18px]" />
    </button>
  );
}

/**
 * One bar surface. `leading` and `trailing` are only used by the desktop bar;
 * the phone dock is just the five items.
 */
function BubbleBar({
  variant = "bar",
  activeKey,
  onChoose,
  leading = null,
  trailing = null,
  scrolled = false,
  compact = false,
}) {
  const { t, i18n } = useTranslation();
  const rootRef = useRef(null);
  const itemRefs = useRef([]);
  const notchRef = useRef(0);
  const [geometry, setGeometry] = useState({
    width: 0,
    height: 0,
    centers: [],
    bubbleX: null,
  });
  const [notchX, setNotchX] = useState(0);
  const [positioned, setPositioned] = useState(false);
  const reduced = usePrefersReducedMotion();
  const activeIndex = NAV_ITEMS.findIndex((item) => item.key === activeKey);

  // Measure lands before paint; enable travel only afterwards so the bubble
  // is already under its item on first view instead of flying in from x=0.
  useEffect(() => {
    let frame = 0;
    let fallback = 0;
    let done = false;
    const enable = () => {
      if (done) return;
      done = true;
      const settle = () => {
        frame = window.requestAnimationFrame(() => setPositioned(true));
      };
      if (typeof window.requestAnimationFrame === "function") settle();
      else setPositioned(true);
    };
    // Wait for webfonts and their second geometry pass; otherwise the orb
    // animates from the fallback-font position on the first page view.
    Promise.resolve(document.fonts?.ready).then(enable).catch(enable);
    fallback = window.setTimeout(enable, 1500);
    return () => {
      window.clearTimeout(fallback);
      if (typeof window.cancelAnimationFrame === "function") {
        window.cancelAnimationFrame(frame);
      }
    };
  }, []);
  const measure = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;

    const rootRect = root.getBoundingClientRect();
    const centers = NAV_ITEMS.map((_, index) => {
      const element = itemRefs.current[index];
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return rect.left - rootRect.left + rect.width / 2;
    });
    const bubbleX = centers[activeIndex] ?? rootRect.width / 2;

    setGeometry((current) => {
      const unchanged =
        Math.abs(current.width - rootRect.width) < 0.5 &&
        Math.abs(current.height - rootRect.height) < 0.5 &&
        Math.abs((current.bubbleX ?? -1) - bubbleX) < 0.5 &&
        current.centers.length === centers.length &&
        current.centers.every((value, index) => Math.abs((value ?? -1) - (centers[index] ?? -1)) < 0.5);

      if (unchanged) return current;
      return {
        width: rootRect.width,
        height: rootRect.height,
        centers,
        bubbleX,
      };
    });
  }, [activeIndex]);

  useLayoutEffect(() => {
    measure();

    const root = rootRef.current;
    if (!root) return undefined;

    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(root);
    itemRefs.current.forEach((item) => item && observer?.observe(item));

    window.addEventListener("resize", measure);
    document.fonts?.ready?.then(measure).catch(() => {});
    // A width can stay the same while padding/font metrics move every item
    // (ResizeObserver does not report position-only changes). Re-measure a
    // few times after mount so the seat never keeps a stale centre.
    const settleTimers = [0, 180, 600, 1400].map((ms) =>
      window.setTimeout(measure, ms),
    );

    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
      settleTimers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [measure, i18n.language, compact]);

  // The notch chases the bubble. requestAnimationFrame updates only the path
  // state (no layout reads/writes per frame); reduced motion jumps.
  useEffect(() => {
    const target = geometry.bubbleX;
    if (target === null) return undefined;

    if (notchRef.current === 0 || reduced) {
      notchRef.current = target;
      setNotchX(target);
      return undefined;
    }

    const from = notchRef.current;
    const started = performance.now();
    let frame = 0;

    const tick = (now) => {
      const progress = Math.min(1, (now - started) / 380);
      const eased = 1 - Math.pow(1 - progress, 3);
      const value = from + (target - from) * eased;
      notchRef.current = value;
      setNotchX(value);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [geometry.bubbleX, reduced]);

  function handleKeyDown(event) {
    const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keys.includes(event.key)) return;

    const current = itemRefs.current.indexOf(
      document.activeElement?.closest?.("[data-nav-key]"),
    );
    if (current < 0) return;

    event.preventDefault();
    let next = current;
    if (event.key === "ArrowLeft") next = (current - 1 + NAV_ITEMS.length) % NAV_ITEMS.length;
    if (event.key === "ArrowRight") next = (current + 1) % NAV_ITEMS.length;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = NAV_ITEMS.length - 1;
    itemRefs.current[next]?.focus();
  }

  const width = Math.round(geometry.width);
  const height = Math.round(geometry.height);
  const bubbleX = geometry.bubbleX ?? width / 2;

  return (
    <div
      ref={rootRef}
      className={`public-bubble-bar public-bubble-bar--${variant} ${
        scrolled ? "is-scrolled" : ""
      } ${compact ? "is-compact" : ""} ${positioned ? "is-positioned" : ""}`}
      data-public-bar={variant}
      data-active-key={activeKey}
      data-bubble-x={Math.round(bubbleX)}
    >
      {width > 0 && (
        <svg
          className="public-bubble-bar__surface"
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          aria-hidden="true"
          focusable="false"
        >
          <path
            d={notchPath(width, height, notchX || bubbleX, variant)}
            fill="var(--public-bar-bg)"
            stroke="var(--public-bar-border)"
            strokeWidth="1"
          />
        </svg>
      )}

      {leading && <div className="public-bubble-bar__leading">{leading}</div>}

      <nav
        aria-label="Primary"
        className="public-bubble-bar__nav"
        onKeyDown={handleKeyDown}
      >
        <ul className="public-bubble-bar__list">
          {NAV_ITEMS.map((item, index) => {
            const active = item.key === activeKey;
            const label = t(item.labelKey, { defaultValue: item.label });
            return (
              <li
                key={item.key}
                className="public-bubble-bar__item-wrap"
                style={{ "--i": index }}
              >
                <Link
                  ref={(element) => {
                    itemRefs.current[index] = element;
                  }}
                  to={
                    item.href.startsWith("/#")
                      ? { pathname: "/", hash: item.href.slice(1) }
                      : item.href
                  }
                  aria-label={label}
                  aria-current={
                    active ? (item.key === "transparency" ? "page" : "true") : undefined
                  }
                  data-nav-key={item.key}
                  data-active={active ? "true" : "false"}
                  onClick={() => onChoose?.(item)}
                  className={`public-bubble-bar__item ${active ? "is-active" : ""}`}
                >
                  <span className="public-bubble-bar__icon" aria-hidden="true">
                    <Icon name={item.icon} className="h-[19px] w-[19px]" />
                  </span>
                  <span className="public-bubble-bar__label">{label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {trailing && <div className="public-bubble-bar__trailing">{trailing}</div>}

      <span
        className="public-bubble-bar__orb"
        style={{ "--bubble-x": `${bubbleX}px` }}
        aria-hidden="true"
      >
        <Icon name={NAV_ITEMS[Math.max(0, activeIndex)]?.icon ?? "home"} className="h-[21px] w-[21px]" />
      </span>

    </div>
  );
}

function DesktopActions() {
  const { t } = useTranslation();
  return (
    <>
      <TourButton />
      <ThemeButton />
      <Link
        to="/login"
        data-tour="public-signin"
        className="public-nav__signin"
      >
        {t("common.signIn")}
      </Link>
    </>
  );
}

function MobileActions() {
  const { t } = useTranslation();
  return (
    <>
      <TourButton />
      <ThemeButton />
      <Link
        to="/login"
        data-tour="public-signin"
        className="public-nav__signin public-nav__signin--mobile"
      >
        {t("common.signIn")}
      </Link>
    </>
  );
}

export function PublicTopBar({ activeSection = null }) {
  const { pathname, hash } = useLocation();
  const { t } = useTranslation();
  const [scrolled, setScrolled] = useState(false);
  const [compact, setCompact] = useState(false);
  const [chosen, setChosen] = useState(null);
  const lockTimer = useRef(null);
  const reduced = usePrefersReducedMotion();

  const external =
    pathname === "/transparency"
      ? "transparency"
      : pathname === "/"
        ? activeSection ?? "home"
        : null;
  const activeKey = chosen ?? external ?? "home";

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 8);
      // A plain threshold is deterministic even when the page jumps (anchor
      // links, restored scroll); direction-based hysteresis left the bar
      // expanded after a jump deep into the page.
      setCompact(y > 120);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Hold the clicked item until the observer (or the route) catches up. A
  // fixed timeout would let the bubble snap back mid-scroll before the
  // section observer has committed the destination.
  useEffect(() => {
    if (chosen && external === chosen) setChosen(null);
  }, [chosen, external]);

  useEffect(
    () => () => {
      if (lockTimer.current) window.clearTimeout(lockTimer.current);
    },
    [],
  );

  const choose = useCallback(
    (item) => {
      setChosen(item.key);
      if (lockTimer.current) window.clearTimeout(lockTimer.current);
      lockTimer.current = window.setTimeout(() => setChosen(null), 3000);

      // Re-choosing the current hash does not produce a location change, so
      // make that one scroll explicitly. Other clicks navigate and the
      // PublicLayout hash effect scrolls with the right nav offset.
      if (item.href.startsWith("/#") && pathname === "/" && hash === item.href.slice(1)) {
        const element = document.getElementById(item.href.slice(2));
        element?.scrollIntoView({
          behavior: reduced ? "auto" : "smooth",
          block: "start",
        });
      }
    },
    [hash, pathname, reduced],
  );

  return (
    <header
      className="public-topbar"
      data-tour="public-header"
    >
      <div className="public-topbar__mobile md:hidden">
        <Link to="/" className="public-topbar__seal" aria-label={site.shortName}>
          <picture>
            <source
              type="image/webp"
              srcSet="/logo-80.webp 80w, /logo-160.webp 160w"
              sizes="34px"
            />
            <img src="/logo.png" alt="" width={34} height={34} decoding="async" />
          </picture>
          <span className="public-topbar__mobile-brand">CVO Geo-Tagging</span>
        </Link>
        <div className="public-topbar__mobile-actions">
          <MobileActions />
        </div>
      </div>

      <div className="public-topbar__desktop hidden md:block">
        <BubbleBar
          variant="bar"
          activeKey={activeKey}
          onChoose={choose}
          scrolled={scrolled}
          compact={compact}
          leading={
            <Link
              to="/"
              aria-label={site.shortName}
              className="public-bubble-bar__brand"
            >
              <Brand subtitle={`${site.city}, ${site.province}`} />
            </Link>
          }
          trailing={<DesktopActions />}
        />
      </div>

      <div className="public-topbar__dock md:hidden" data-public-dock>
        <BubbleBar
          variant="dock"
          activeKey={activeKey}
          onChoose={choose}
          scrolled={scrolled}
          compact={false}
        />
      </div>
    </header>
  );
}
