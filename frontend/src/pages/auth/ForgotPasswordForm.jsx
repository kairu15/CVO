import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { authApi } from "../../api/authApi";
import { getErrorMessage, getFieldErrors } from "../../api/client";
import { ButtonSpinner } from "../../components/LoadingSpinner";
import { Icon } from "../../components/Icons";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * The card's recovery side.
 *
 * Uses the existing `authApi.forgotPassword` (POST /api/v1/forgot-password,
 * the same call the recovery dialog makes). The response is deliberately
 * uniform, so a success message never says whether the address exists.
 *
 * @param {object} props
 * @param {boolean} [props.busy] true while the liquid panel is moving
 * @param {boolean} [props.leaving] true while this form fades out
 * @param {() => void} [props.onBack] switches to the login side
 */
export function ForgotPasswordForm({ busy = false, leaving = false, onBack, idPrefix = "auth-forgot" }) {
  const { t } = useTranslation();

  const [email, setEmail] = useState("");
  const [error, setError] = useState(null);
  const [formError, setFormError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState(null);

  async function handleSubmit(event) {
    event.preventDefault();

    const target = email.trim();

    setFormError(null);

    if (!target) {
      setError(t("forgotPassword.errors.emailRequired"));
      return;
    }

    if (!EMAIL_PATTERN.test(target)) {
      setError(t("forgotPassword.errors.emailInvalid"));
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      await authApi.forgotPassword(target);
      setSentTo(target);
    } catch (requestError) {
      const fields = getFieldErrors(requestError);
      if (fields?.email) setError(fields.email);
      else setFormError(getErrorMessage(requestError));
    } finally {
      setSubmitting(false);
    }
  }

  const locked = busy || submitting;

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="liquid-form"
      data-leaving={leaving ? "true" : undefined}
      aria-busy={submitting}
    >
      <h1 className="liquid-form__title">Forgot password</h1>
      <p className="liquid-form__sub">{t("forgotPassword.subtitle")}</p>

      {sentTo ? (
        <>
          <p className="liquid-alert liquid-alert--success" role="status">
            {t("login.resetSent")}
          </p>
          <Link
            to={`/reset-password?email=${encodeURIComponent(sentTo)}`}
            className="liquid-submit"
            aria-disabled={locked || undefined}
            tabIndex={locked ? -1 : undefined}
          >
            Enter your reset code
            <Icon name="arrow-right" className="h-4 w-4" />
          </Link>
        </>
      ) : (
        <>
          <div className="liquid-field">
            <label className="liquid-label" htmlFor={`${idPrefix}-email`}>
              {t("forgotPassword.emailLabel")}
            </label>
            <input
              id={`${idPrefix}-email`}
              name="email"
              type="email"
              className="liquid-input"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              placeholder={t("forgotPassword.emailPlaceholder")}
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                setError(null);
                setFormError(null);
              }}
              aria-invalid={error ? "true" : undefined}
              aria-describedby={error ? `${idPrefix}-email-error` : `${idPrefix}-email-hint`}
            />
            {error ? (
              <p id={`${idPrefix}-email-error`} className="liquid-error">
                {error}
              </p>
            ) : (
              <p id={`${idPrefix}-email-hint`} className="liquid-note">
                {t("forgotPassword.emailHint")}
              </p>
            )}
          </div>

          {formError && (
            <p className="liquid-alert" role="alert">
              {formError}
            </p>
          )}

          <button type="submit" className="liquid-submit" disabled={locked} aria-busy={submitting}>
            {submitting ? (
              <>
                <ButtonSpinner className="border-[rgba(16,59,39,0.3)] border-t-[#103b27]" />
                {t("forgotPassword.submitting")}
              </>
            ) : (
              <>
                {t("forgotPassword.submit")}
                <Icon name="mail" className="h-4 w-4" />
              </>
            )}
          </button>
        </>
      )}

      <div className="liquid-links">
        <button type="button" className="liquid-link" onClick={onBack} disabled={locked}>
          {t("forgotPassword.backToLogin")}
        </button>
      </div>

      <p className="liquid-form__foot">{t("forgotPassword.noEmailNote")}</p>
    </form>
  );
}

export default ForgotPasswordForm;
