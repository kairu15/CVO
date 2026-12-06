import { Link } from "react-router-dom";
import { Icon } from "../components/Icons";
import { PageMeta } from "../components/PageMeta";
import { PublicLayout } from "../components/PublicLayout";
import { site } from "../config/site";

/**
 * 404 — an unknown path.
 *
 * The router previously redirected every unknown URL to the landing page,
 * which hid broken links and made a mistyped address look like a working one.
 * This page says what happened, keeps the public chrome (navigation and
 * footer), and gives two useful ways forward.
 */
export default function NotFoundPage() {
  return (
    <PublicLayout>
      <PageMeta
        title={`Page not found | ${site.shortName}`}
        description="The page you were looking for does not exist."
        path="/404"
        noindex
      />

      <section className="relative bg-cvo-mist/85">
        <div className="mx-auto flex min-h-[70vh] max-w-3xl flex-col items-center justify-center px-4 py-28 text-center sm:px-6">
          <p className="font-display text-6xl font-bold tracking-tight text-cvo-teal sm:text-7xl">
            404
          </p>
          <h1 className="mt-4 font-display text-2xl font-bold text-slate-900 sm:text-3xl">
            This page could not be found
          </h1>
          <p className="mt-3 max-w-md text-base leading-relaxed text-slate-600">
            The address may be mistyped, or the page may have moved. The
            programme figures and the office's services are still a click away.
          </p>

          <div className="mt-8 flex flex-col items-center gap-3 sm:flex-row">
            <Link to="/" className="public-btn-primary">
              Back to the home page
              <Icon name="arrow-right" className="h-4 w-4" />
            </Link>
            <Link
              to={{ pathname: "/", hash: "#services" }}
              className="public-btn-secondary"
            >
              Explore the office's services
            </Link>
          </div>

          <p className="mt-6 text-sm text-slate-500">
            Looking for the published figures? The{" "}
            <Link
              to="/transparency"
              className="font-medium text-cvo-teal underline-offset-2 hover:underline"
            >
              transparency dashboard
            </Link>{" "}
            has them.
          </p>

          <p className="mt-3 text-sm text-slate-500">
            Looking for something specific?{" "}
            <Link
              to={{ pathname: "/", hash: "#contact" }}
              className="font-medium text-cvo-teal underline-offset-2 hover:underline"
            >
              Contact the {site.office}
            </Link>
            .
          </p>
        </div>
      </section>
    </PublicLayout>
  );
}
