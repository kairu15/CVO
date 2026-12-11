import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Modal } from "./Modal";
import { Icon } from "./Icons";
import { InlineAlert } from "./InlineAlert";
import { ButtonSpinner } from "./LoadingSpinner";
import { TextField } from "./TextField";
import { authApi } from "../api/authApi";
import { getErrorMessage, getFieldErrors } from "../api/client";

/**
 * Password recovery as a centered window on the sign-in page.
 *
 * The request, validation and success route are the same as the standalone
 * recovery page; only the presentation moved, so a staff member never leaves
 * the login screen to start a reset. The /forgot-password route stays in place
 * for links from the reset screen and for direct visits.
 */
export function ForgotPasswordDialog({ open, onClose }) {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [error, setError] = useState(null);
  const [formError, setFormError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  function close() {
    if (submitting) return;
    setEmail("");
    setError(null);
    setFormError(null);
    onClose();
  }

  async function handleSubmit(event) {
    event.preventDefault();

    const target = email.trim();

    if (!target) {
      setError(t("forgotPassword.errors.emailRequired"));
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target)) {
      setError(t("forgotPassword.errors.emailInvalid"));
      return;
    }

    setSubmitting(true);
    setError(null);
    setFormError(null);

    try {
      await authApi.forgotPassword(target);
      onClose();
      navigate(`/reset-password?email=${encodeURIComponent(target)}`, {
        state: { resetSent: true },
      });
    } catch (requestError) {
      const fields = getFieldErrors(requestError);

      if (fields?.email) setError(fields.email);
      else setFormError(getErrorMessage(requestError));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title={t("forgotPassword.title")}
      closeDisabled={submitting}
      trapFocus
      contentClassName="max-w-md"
    >
      <p className="mt-1 text-sm leading-relaxed text-slate-500">
        {t("forgotPassword.subtitle")}
      </p>

      {formError && (
        <div className="mt-4" aria-live="assertive">
          <InlineAlert tone="error" message={formError} />
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="mt-5">
        <TextField
          id="forgot-email"
          label={t("forgotPassword.emailLabel")}
          type="email"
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
          error={error}
          hint={t("forgotPassword.emailHint")}
          autoFocus
        />

        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={close}
            disabled={submitting}
            className="btn-secondary px-4 py-2.5"
          >
            {t("common.cancel", "Cancel")}
          </button>
          <button
            type="submit"
            disabled={submitting}
            aria-busy={submitting}
            className="btn-primary px-4 py-2.5"
          >
            {submitting ? (
              <>
                <ButtonSpinner />
                {t("forgotPassword.submitting")}
              </>
            ) : (
              <>
                <Icon name="mail" className="h-4 w-4" />
                {t("forgotPassword.submit")}
              </>
            )}
          </button>
        </div>
      </form>

      <p className="mt-4 text-center text-xs text-slate-400">
        {t("forgotPassword.noEmailNote")}
      </p>
    </Modal>
  );
}

export default ForgotPasswordDialog;
