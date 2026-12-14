import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Icon } from "../components/Icons";
import { PageMeta } from "../components/PageMeta";
import { site } from "../config/site";
import { ForgotPasswordForm } from "./auth/ForgotPasswordForm";
import { LiquidPanel } from "./auth/LiquidPanel";
import { LoginForm } from "./auth/LoginForm";
import { useLiquidTransition, usePrefersReducedMotion } from "./auth/useLiquidTransition";
import "./auth/auth.css";

// Same animated backdrop as the landing page. Lazy: the ogl chunk is only
// fetched here, after the card has painted.
const PatternWaves = lazy(() =>
  import("../components/effects/PatternWaves"),
);

/**
 * Staff sign-in as one card with two sides.
 *
 * Login is on the right (the off-white panel sits on the left); password
 * recovery is on the left (the panel sits on the right). The panel slides
 * across with a liquid edge, and the forms cross-fade around it.
 *
 * The authentication itself is unchanged: `LoginForm` calls the same
 * `useAuth().login`, and `ForgotPasswordForm` calls the same
 * `authApi.forgotPassword`. No route, token or API behaviour moves.
 */

/** Where the off-white panel settles for each view. */
const PANEL_SIDE = {
  login: { horizontal: "left", vertical: "top" },
  forgot: { horizontal: "right", vertical: "bottom" },
};

/** The form sits on the opposite side of the panel. */
const FORM_SIDE = {
  login: { horizontal: "right", vertical: "bottom" },
  forgot: { horizontal: "left", vertical: "top" },
};

/** True under the 860px breakpoint, where the card stacks top/bottom. */
function useStackedLayout() {
  const query = "(max-width: 860px)";
  const [stacked, setStacked] = useState(
    () => typeof window !== "undefined" && window.matchMedia(query).matches,
  );

  useEffect(() => {
    const media = window.matchMedia(query);
    const onChange = () => setStacked(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  return stacked;
}

export default function AuthPage() {
  const { t } = useTranslation();
  const stacked = useStackedLayout();
  const reduced = usePrefersReducedMotion();

  const [view, setView] = useState("login");
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const cardRef = useRef(null);
  const panelRef = useRef(null);
  const target = useRef("login");

  const anchorFor = useCallback(
    (name) => {
      const sides = PANEL_SIDE[name] ?? PANEL_SIDE.login;
      return stacked ? sides.vertical : sides.horizontal;
    },
    [stacked],
  );

  const { start, frosted } = useLiquidTransition(panelRef, {
    vertical: stacked,
    side: anchorFor(view),
    onSwap: () => {
      // The panel covers the card at this point, so swapping the forms here
      // means neither form is ever visible under the moving edge.
      setView(target.current);
      window.setTimeout(() => {
        cardRef.current?.querySelector(".liquid-forms__slot input")?.focus({
          preventScroll: true,
        });
      }, 80);
    },
    onDone: () => {
      setBusy(false);
      setLeaving(false);
    },
  });

  const moveTo = useCallback(
    (next) => {
      // One move at a time: a second click during the transition is ignored,
      // so two states can never overlap.
      if (busy || next === view) return;

      setBusy(true);
      setLeaving(true);
      target.current = next;

      // Let the current form fade and slide away before the panel travels.
      window.setTimeout(
        () => {
          setLeaving(false);
          start(anchorFor(view), anchorFor(next));
        },
        reduced ? 0 : 190,
      );
    },
    [anchorFor, busy, reduced, start, view],
  );

  const formSide = stacked ? FORM_SIDE[view].vertical : FORM_SIDE[view].horizontal;

  return (
    <div className="liquid-auth">
      <div className="liquid-auth__bg" aria-hidden="true">
        <Suspense fallback={null}>
          <PatternWaves
            preset="silk"
            color="#7cb99a"
            backgroundColor="transparent"
            fade="edges"
            fadeSize={0.6}
            spacing={9}
            speed={0.3}
            scale={1.1}
            opacity={0.5}
            interactive={false}
          />
        </Suspense>
      </div>

      <PageMeta
        title={`Staff sign in | ${site.office} ${site.city}`}
        description={`Sign in to the ${site.office} livestock and poultry dispersal tracking system.`}
        path="/login"
        noindex
      />

      <div className="liquid-card" ref={cardRef}>
        <LiquidPanel
          ref={panelRef}
          side={anchorFor(view)}
          busy={busy}
          frosted={frosted}
        />

        <div
          className="liquid-forms"
          data-busy={busy ? "true" : undefined}
          aria-busy={busy || undefined}
        >
          <div className="liquid-forms__slot" data-side={formSide}>
            {view === "login" ? (
              <LoginForm
                key="login"
                busy={busy}
                leaving={leaving}
                onForgot={() => moveTo("forgot")}
              />
            ) : (
              <ForgotPasswordForm
                key="forgot"
                busy={busy}
                leaving={leaving}
                onBack={() => moveTo("login")}
              />
            )}
          </div>
        </div>

        {/* Always reachable, on either side of the card and on the panel. */}
        <Link to="/" className="liquid-back">
          <Icon name="arrow-left" className="h-3.5 w-3.5" />
          {t("common.backToHome")}
        </Link>
      </div>

      {/* Development aid only. The flag becomes false in a production build,
          so the minifier drops this branch and the hint never ships. */}
      {import.meta.env.DEV && (
        <p className="liquid-auth__dev">
          Seeded staff accounts: admin, technician — use the password from
          backend/.env or the seed command.
        </p>
      )}
    </div>
  );
}
