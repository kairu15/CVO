import { useCallback, useEffect, useState } from "react";
import { Select } from "./Select";
import { emailSettingsApi } from "../api/emailSettingsApi";
import { getErrorMessage, getFieldErrors } from "../api/client";
import { Icon } from "./Icons";
import { InlineAlert } from "./InlineAlert";
import { SkeletonList } from "./Skeleton";

const EMPTY = {
  office_email: "",
  smtp_host: "",
  smtp_port: 587,
  smtp_encryption: "tls",
  smtp_username: "",
  smtp_password: "",
  smtp_from_name: "City Veterinary Office",
  smtp_enabled: true,
};

function Field({ id, label, hint, error, children }) {
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-semibold text-slate-600">
        {label}
      </label>
      {children}
      <span className="mt-1 block text-[11px] text-slate-500">{error ?? hint}</span>
    </div>
  );
}

/**
 * Admin → Settings → Email Configuration.
 *
 * The form owns its own API load/save so a settings-fetch failure elsewhere
 * cannot hide the SMTP controls. Passwords are write-only: the server returns
 * `has_password`, and a blank password field means "keep the saved one".
 */
export function EmailConfigurationSection({ onSaved }) {
  const [form, setForm] = useState(EMPTY);
  const [hasPassword, setHasPassword] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [requiresRealAccount, setRequiresRealAccount] = useState(false);
  const [placeholderFields, setPlaceholderFields] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});

  const apply = useCallback((data) => {
    setForm({
      office_email: data.office_email ?? "",
      smtp_host: data.smtp_host ?? "",
      smtp_port: data.smtp_port ?? 587,
      smtp_encryption: data.smtp_encryption ?? "tls",
      smtp_username: data.smtp_username ?? "",
      smtp_password: "",
      smtp_from_name: data.smtp_from_name ?? "City Veterinary Office",
      smtp_enabled: Boolean(data.smtp_enabled),
    });
    setHasPassword(Boolean(data.has_password));
    setConfigured(Boolean(data.configured));
    setRequiresRealAccount(Boolean(data.requires_real_account));
    setPlaceholderFields(Array.isArray(data.placeholder_fields) ? data.placeholder_fields : []);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      apply(await emailSettingsApi.get());
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [apply]);

  useEffect(() => {
    load();
  }, [load]);

  function set(key, value) {
    setForm((prev) => ({ ...prev, [key]: value }));
    setFieldErrors((prev) => ({ ...prev, [key]: undefined }));
  }

  function payload() {
    const values = {
      office_email: form.office_email.trim(),
      smtp_host: form.smtp_host.trim(),
      smtp_port: Number(form.smtp_port),
      smtp_encryption: form.smtp_encryption,
      smtp_username: form.smtp_username.trim() || null,
      smtp_from_name: form.smtp_from_name.trim() || null,
      smtp_enabled: Boolean(form.smtp_enabled),
    };

    if (form.smtp_password !== "") values.smtp_password = form.smtp_password;
    return values;
  }

  async function save(event) {
    event.preventDefault();
    setBusy("save");
    setError(null);
    setNotice(null);
    setFieldErrors({});

    try {
      const saved = await emailSettingsApi.save({ ...payload(), verify: true });
      apply(saved.data);
      setNotice(saved.message ?? "Email configuration saved and verified.");
      onSaved?.();
    } catch (err) {
      const fields = getFieldErrors(err);
      if (fields) {
        setFieldErrors(fields);
        setError("Some email fields need attention before this can be saved.");
      } else {
        setError(getErrorMessage(err));
      }
    } finally {
      setBusy(null);
    }
  }

  async function test() {
    setBusy("test");
    setError(null);
    setNotice(null);
    setFieldErrors({});

    try {
      const result = await emailSettingsApi.test(payload());
      setNotice(result.message ?? "Test email sent.");
    } catch (err) {
      const fields = getFieldErrors(err);
      if (fields) {
        setFieldErrors(fields);
        setError("The test email could not be sent. Check the SMTP details below.");
      } else {
        setError(getErrorMessage(err));
      }
    } finally {
      setBusy(null);
    }
  }

  if (loading) {
    return (
      <section id="settings-email" className="card scroll-mt-24 p-6">
        <SkeletonList rows={4} />
      </section>
    );
  }

  const officePlaceholder = placeholderFields.includes("office_email");
  const usernamePlaceholder = placeholderFields.includes("smtp_username");

  return (
    <section id="settings-email" className="card scroll-mt-24 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-sm font-semibold tracking-wide text-slate-700 uppercase">
            Email configuration
          </h3>
          <p className="mt-1.5 max-w-2xl text-xs text-slate-500">
            The office mailbox used for public contact notifications, visitor
            acknowledgments and staff replies. Gmail works with an app password;
            any standard SMTP provider works with the same fields.
          </p>
        </div>
        <span
          className={`rounded-pill px-3 py-1 text-[11px] font-semibold ${
            configured
              ? "bg-brand-50 text-brand-800 dark:bg-brand-100 dark:text-brand-800"
              : "bg-amber-50 text-amber-800 dark:bg-amber-100 dark:text-amber-800"
          }`}
        >
          {requiresRealAccount
            ? "Real account required"
            : configured
              ? "Configured"
              : "Needs configuration"}
        </span>
      </div>

      {requiresRealAccount && (
        <div className="mt-4">
          <InlineAlert
            tone="warning"
            message="Use a real CVO Gmail account. The current Email Configuration still contains an example or sample account, so contact notifications cannot reach the office. Replace the official office email and SMTP username with the real account, enter its Google app password, then save and send a test email."
          />
        </div>
      )}
      {error && (
        <div className="mt-4">
          <InlineAlert tone="error" message={error} onDismiss={() => setError(null)} />
        </div>
      )}
      {notice && (
        <div className="mt-4">
          <InlineAlert
            tone="success"
            message={notice}
            onDismiss={() => setNotice(null)}
            autoDismiss={7000}
          />
        </div>
      )}

      <form onSubmit={save} className="mt-5 space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id="email-office-address"
            label="Official office email"
            hint={
              officePlaceholder
                ? "This is an example address, not a real mailbox. Replace it with the CVO's official Gmail address."
                : "Receives contact notifications and appears as the From address."
            }
            error={fieldErrors.office_email}
          >
            <input
              id="email-office-address"
              type="email"
              required
              autoComplete="email"
              className={`field mt-1.5 ${fieldErrors.office_email ? "field-invalid" : ""}`}
              value={form.office_email}
              onChange={(event) => set("office_email", event.target.value)}
              placeholder="Enter office email address"
            />
          </Field>

          <Field
            id="email-from-name"
            label="Sender name"
            hint="Shown to recipients beside the office address."
            error={fieldErrors.smtp_from_name}
          >
            <input
              id="email-from-name"
              type="text"
              maxLength={150}
              className="field mt-1.5"
              value={form.smtp_from_name}
              onChange={(event) => set("smtp_from_name", event.target.value)}
              placeholder="Enter office name"
            />
          </Field>
        </div>

        <div className="rounded-xl border border-slate-200 p-4">
          <div className="flex items-center gap-2">
            <Icon name="mail" className="h-4 w-4 text-brand-700" />
            <p className="text-xs font-semibold text-slate-700">SMTP server</p>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field id="email-smtp-host" label="Host" error={fieldErrors.smtp_host}>
              <input
                id="email-smtp-host"
                type="text"
                required
                className={`field mt-1.5 ${fieldErrors.smtp_host ? "field-invalid" : ""}`}
                value={form.smtp_host}
                onChange={(event) => set("smtp_host", event.target.value)}
                placeholder="Enter SMTP host"
                autoComplete="off"
              />
            </Field>

            <Field id="email-smtp-port" label="Port" error={fieldErrors.smtp_port}>
              <input
                id="email-smtp-port"
                type="number"
                required
                min={1}
                max={65535}
                className={`field mt-1.5 ${fieldErrors.smtp_port ? "field-invalid" : ""}`}
                value={form.smtp_port}
                onChange={(event) => set("smtp_port", event.target.value)}
              />
            </Field>

            <Field
              id="email-smtp-encryption"
              label="Encryption"
              hint="587 = TLS, 465 = SSL."
              error={fieldErrors.smtp_encryption}
            >
              <Select
                id="email-smtp-encryption"
                className="field mt-1.5"
                value={form.smtp_encryption}
                onChange={(event) => set("smtp_encryption", event.target.value)}
              >
                <option value="tls">STARTTLS (TLS)</option>
                <option value="ssl">SSL / implicit TLS</option>
                <option value="none">None (internal relay)</option>
              </Select>
            </Field>

            <Field
              id="email-smtp-username"
              label="Username"
              hint={
                usernamePlaceholder
                  ? "This is a sample fallback, not a real Gmail account. Replace it with the official address."
                  : "Often the full email address."
              }
              error={fieldErrors.smtp_username}
            >
              <input
                id="email-smtp-username"
                type="text"
                autoComplete="username"
                className="field mt-1.5"
                value={form.smtp_username}
                onChange={(event) => set("smtp_username", event.target.value)}
                placeholder="Enter SMTP username"
              />
            </Field>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field
              id="email-smtp-password"
              label="Password / app password"
              hint={
                hasPassword
                  ? "A password is saved. Leave blank to keep it."
                  : "No password saved yet. Gmail requires a Google app password."
              }
              error={fieldErrors.smtp_password}
            >
              <input
                id="email-smtp-password"
                type="password"
                autoComplete="new-password"
                className={`field mt-1.5 ${fieldErrors.smtp_password ? "field-invalid" : ""}`}
                value={form.smtp_password}
                onChange={(event) => set("smtp_password", event.target.value)}
                placeholder={hasPassword ? "Enter a new app password" : "Enter app password"}
              />
            </Field>

            <label className="flex items-start gap-3 rounded-xl border border-slate-200 px-4 py-3 text-xs text-slate-600">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-700 focus:ring-brand-600"
                checked={form.smtp_enabled}
                onChange={(event) => set("smtp_enabled", event.target.checked)}
              />
              <span>
                <span className="block font-semibold text-slate-700">Enable email delivery</span>
                When off, messages are still saved in the inbox and failures are
                shown with a retry option.
              </span>
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-xl text-[11px] text-slate-500">
            Saving performs a real SMTP handshake. “Send test email” performs a
            real delivery to the office address — it is not a simulated success.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={test}
              disabled={busy !== null}
              className="btn-secondary inline-flex items-center gap-2 rounded-pill px-4 py-2 text-sm font-semibold disabled:opacity-60"
            >
              <Icon name="mail" className="h-4 w-4" />
              {busy === "test" ? "Sending…" : "Send test email"}
            </button>
            <button
              type="submit"
              disabled={busy !== null}
              className="btn-primary inline-flex items-center gap-2 rounded-pill px-4 py-2 text-sm font-semibold disabled:opacity-60"
            >
              {busy === "save" ? "Verifying & saving…" : "Save email settings"}
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}