import { Link } from "react-router-dom";
import { PageMeta } from "../components/PageMeta";
import { PublicLayout } from "../components/PublicLayout";
import { site } from "../config/site";
import { useSiteConfig } from "../hooks/useSiteConfig";

/**
 * Terms of use (`/terms`).
 *
 * Plain-language ground rules for the public website: what the published
 * figures are (and are not), how staff accounts may be used, and how to reach
 * the office. Deliberately short and factual — it describes how this website
 * actually works rather than importing model contract language the office has
 * not agreed to. The copy still needs the office's legal/administrative review
 * before launch, like the service and privacy copy.
 *
 * REVIEW REQUIRED before launch: sections on acceptable use, intellectual
 * property and availability are draft wording for the office's legal/admin
 * approval. They deliberately make no claim the system cannot support.
 */
export default function TermsPage() {
  const { contact } = useSiteConfig();

  return (
    <PublicLayout>
      <PageMeta
        title={`Terms of use | ${site.office} ${site.city}`}
        description={`Terms for using the ${site.office} public website, the transparency dashboard and staff services.`}
        path="/terms"
      />

      {/* Opaque public surface, like the privacy notice: the fixed hero would
          otherwise show through and put dark body copy on a dark image in
          light mode. The token flips in dark mode. */}
      <div className="relative z-10 bg-cvo-mist">
      <div className="mx-auto max-w-3xl px-4 pb-14 pt-28 sm:px-6 lg:pb-16 lg:pt-32">
        <div className="public-card p-6 sm:p-8">
          <p className="public-eyebrow">Terms of use</p>
          <h1 className="mt-3 font-display text-2xl font-bold text-slate-900 sm:text-3xl">
            Using this website
          </h1>
          <p className="mt-4 text-base text-slate-600">
            This website is published by the {site.office} of {site.city},{" "}
            {site.province}. By browsing it you accept the simple rules below.
            They cover the public website only — the office's records, programs
            and services remain governed by the office's own policies and by
            Philippine law.
          </p>
        </div>

        <div className="public-card mt-6 divide-y divide-[var(--hr-line)] px-6 sm:px-8">
          <section aria-label="The programme information published here" className="py-8">
            <h2 className="font-display text-base font-semibold text-slate-900">
              The programme information published here
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Figures on the transparency dashboard and the landing page are
              aggregate counts drawn from the office's own dispersal records.
              They are published to keep residents informed and are refreshed
              periodically, so they may lag behind the office's live records.
              They are informational and are not an official certification,
              entitlement or approval for any person. The office's records and
              issued documents remain the authoritative source.
            </p>
          </section>

          <section aria-label="Staff accounts" className="py-8">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Staff accounts
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Sign-in is for authorized {site.office} personnel only. Accounts
              are issued by the office administrator; there is no public
              registration. Do not share an account or its password, and do not
              attempt to access records you are not authorized to see. Activity
              in the staff system is recorded in an audit log.
            </p>
          </section>

          <section aria-label="Acceptable use" className="py-8">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Acceptable use
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Use the website and the contact form lawfully and respectfully.
              Do not attempt to disrupt the service, probe it for
              vulnerabilities without written permission, submit false or
              abusive messages, or scrape personal data. The office may restrict
              access where it has reasonable grounds to protect the service or
              the people it serves.
            </p>
          </section>

          <section aria-label="Content and intellectual property" className="py-8">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Content and intellectual property
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              The office's name, seal, text and published figures belong to the{" "}
              {site.office} and the City Government of {site.city}. You may read,
              quote and share them for non-commercial public information with
              attribution. Do not present them as your own or use them to imply
              an endorsement that the office has not given. The basemap is
              provided by OpenStreetMap contributors under its own licence.
            </p>
          </section>

          <section aria-label="External links" className="py-8">
            <h2 className="font-display text-base font-semibold text-slate-900">
              External links
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Some links lead to services run by other organizations — for
              example map directions. Those services have their own terms and
              privacy practices, and the office is not responsible for their
              content.
            </p>
          </section>

          <section aria-label="Availability and changes" className="py-8">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Availability and changes
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              The website is provided as available. The office may change,
              suspend or withdraw any part of it, including published figures,
              without notice — for maintenance, for accuracy, or because a
              program has changed. These terms may be updated; the current
              version is always on this page.
            </p>
          </section>

          <section aria-label="Privacy" className="py-8">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Privacy
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              How the website handles information, including the contact form,
              is explained in the{" "}
              <Link
                to="/privacy"
                className="font-medium text-cvo-teal underline-offset-2 hover:underline"
              >
                privacy notice
              </Link>
              .
            </p>
          </section>

          <section aria-label="Contact the office" className="py-8">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Questions about these terms
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Contact the {site.office} at{" "}
              <a
                href={`mailto:${contact.email}`}
                className="font-medium text-cvo-teal underline-offset-2 hover:underline"
              >
                {contact.email}
              </a>{" "}
              or {contact.phone}, or visit {contact.address}.
            </p>
          </section>
        </div>

        <p className="mt-6 text-center text-xs text-[var(--hr-muted)]">
          Last updated December 2026. This page covers the public website only.
        </p>
      </div>
      </div>
    </PublicLayout>
  );
}
