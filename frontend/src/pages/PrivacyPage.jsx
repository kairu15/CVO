import { Link } from "react-router-dom";
import { PageMeta } from "../components/PageMeta";
import { PublicLayout } from "../components/PublicLayout";
import { site } from "../config/site";
import { useSiteConfig } from "../hooks/useSiteConfig";

/**
 * Privacy notice (`/privacy`).
 *
 * Static, session-free copy about how the public website handles information:
 * the public pages collect nothing, the dispersal records the office keeps are
 * staff-only, and the transparency dashboard publishes aggregate counts only.
 * Contact details come from `useSiteConfig` so the notice quotes the office
 * numbers actually in force, falling back to config/site.js like everywhere
 * else. A government site that processes beneficiary data needs this statement
 * under the Data Privacy Act of 2012 (RA 10173); keeping it one short editorial
 * page keeps it readable and maintainable.
 *
 * REVIEW REQUIRED before launch: the retention/deletion wording and the
 * XSRF-cookie explanation must be confirmed by the office's data protection
 * officer / legal counsel. This page describes the code's actual behaviour
 * (contact_messages table, staff-only inbox, hashed IP, no automated purge)
 * and deliberately does not promise a retention period the system does not
 * enforce.
 */
export default function PrivacyPage() {
  const { contact } = useSiteConfig();

  return (
    <PublicLayout>
      <PageMeta
        title={`Privacy notice | ${site.office} ${site.city}`}
        description={`How the ${site.office} public website handles information, including the contact form and published programme figures.`}
        path="/privacy"
      />

      {/* Opaque public surface: the page sits over the fixed hero backdrop, so
          without it dark ink landed on a dark image in light mode. `cvo-mist`
          flips with the theme and the slate tokens invert with it. */}
      <div className="relative z-10 bg-cvo-mist">
      <div className="mx-auto max-w-3xl px-4 pb-14 pt-28 sm:px-6 lg:pb-16 lg:pt-32">
        <div className="public-card p-6 sm:p-8">
          <p className="public-eyebrow">Privacy notice</p>
          <h1 className="mt-3 font-display text-2xl font-bold text-slate-900 sm:text-3xl">
            How this website handles information
          </h1>
          <p className="mt-4 text-base text-slate-600">
            The {site.office} publishes this website so residents can see the
            office's services and the state of its dispersal program. Personal
            data the office keeps in the course of its work is protected under
            the Data Privacy Act of 2012 (Republic Act No. 10173).
          </p>
        </div>

        <div className="public-card mt-6 divide-y divide-[var(--hr-line)] px-6 sm:px-8">
          <section aria-label="What the public pages collect" className="py-8">
            <h2 className="font-display text-base font-semibold text-slate-900">
              What the public pages collect
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              These pages set no advertising or analytics tracking cookies. The
              only place the public site asks for personal information is the{" "}
              <Link
                to={{ pathname: "/", hash: "#contact" }}
                className="font-medium text-cvo-teal underline-offset-2 hover:underline"
              >
                contact form
              </Link>
              .
            </p>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              The form asks for your name, email address and message, and
              optionally a phone number and subject line. They are collected so
              the office can understand and answer your inquiry: your email is
              used to acknowledge the message and to reply, your phone number
              only when a call is the practical way to respond, and the subject
              and message to route the inquiry to the right staff. Required
              fields are marked on the form; do not include sensitive personal
              details you do not need to share.
            </p>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Submitted messages are stored in the office's contact inbox and
              are visible only to authorized staff who hold the office's
              contact-message permission. The office is also emailed a
              notification, and the address you provide receives an automatic
              acknowledgment. Messages are not published, and there is no
              public page that lists them. Alongside each message the system
              stores a keyed hash of the sender's IP address for duplicate
              submission and abuse prevention; the raw address is not kept in
              the message record.
            </p>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              The system does not automatically delete contact messages. The
              office keeps them for as long as it needs them to handle the
              inquiry and to keep its correspondence record. You may ask the
              office to correct or delete a message you sent by using the
              contact details below; the office will act on the request in line
              with its records policy, and will explain if a record must be
              kept for an official purpose.
            </p>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              The web server also keeps standard technical logs — the ordinary
              record any website's server keeps — used for security and
              availability, not to profile visitors.
            </p>
          </section>

          <section aria-label="Cookies" className="py-8">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Cookies
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              The public site uses no marketing, advertising or analytics
              cookies, which is why it shows no cookie-consent banner. It does
              set one functional cookie: <code>XSRF-TOKEN</code>, created by the
              application framework (Laravel Sanctum) to protect forms —
              including the contact form — against cross-site request forgery.
              The cookie is not used to identify or track you across sites, and
              it carries no personal information. Staff who sign in also
              receive the session cookie that keeps them signed in; that cookie
              is removed when they sign out.
            </p>
          </section>

          <section aria-label="What the office's records hold" className="py-8">
            <h2 className="font-display text-base font-semibold text-slate-900">
              What the office's records hold
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              The dispersal system holds beneficiary, household and animal
              records that the office maintains to run the livestock and
              poultry program. These records are visible only to authorized{" "}
              {site.office} staff, who sign in with office-issued accounts —
              there is no public login and no public registration. Beneficiaries
              are program records the office maintains, not website accounts.
            </p>
          </section>

          <section aria-label="What the transparency dashboard shows" className="py-8">
            <h2 className="font-display text-base font-semibold text-slate-900">
              What the transparency dashboard shows
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Only aggregate counts, at barangay or city level — how many
              animals were dispersed, across how many barangays, and how many
              were re-dispersed. No farmer, household or animal is identifiable
              from anything published there. The published figures are counts
              the office's own reports already read.
            </p>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              See the{" "}
              <Link
                to="/transparency"
                className="font-medium text-cvo-teal underline-offset-2 hover:underline"
              >
                transparency dashboard
              </Link>{" "}
              for the published figures themselves.
            </p>
          </section>

          <section aria-label="Your rights and how to reach the office" className="py-8">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Your rights and how to reach the office
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Under RA 10173 you may ask what data about you the office holds,
              request a correction, or raise a concern. To do so — or to ask
              anything about this notice — contact the {site.office} at{" "}
              <a
                href={`mailto:${contact.email}`}
                className="font-medium text-cvo-teal underline-offset-2 hover:underline"
              >
                {contact.email}
              </a>{" "}
              or{" "}
              <a
                href={`tel:${String(contact.phone).replace(/[^+\d]/g, "")}`}
                className="font-medium text-cvo-teal underline-offset-2 hover:underline"
              >
                {contact.phone}
              </a>
              , or visit the office at {contact.address}.
            </p>
          </section>
        </div>

        <p className="mt-6 text-center text-xs text-[var(--hr-muted)]">
          This notice covers the public website only. Last reviewed{" "}
          {new Date().getFullYear()}.
        </p>
      </div>
      </div>
    </PublicLayout>
  );
}
