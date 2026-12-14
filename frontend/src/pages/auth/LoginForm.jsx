import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import { getErrorMessage, getFieldErrors } from "../../api/client";
import { site } from "../../config/site";
import { takeSessionNotice } from "../../lib/sessionNotice";
import {
  readRememberedIdentifier,
  rememberIdentifier,
} from "../../lib/rememberedLogin";
import { ButtonSpinner } from "../../components/LoadingSpinner";
import { Icon } from "../../components/Icons";

/** Notice code → translation key, shown once above the form. */
const NOTICE_KEYS = {
  expired: "session.expired",
  inactivity: "session.inactivity",
};

/**
 * The card's login side. The request, remember-me, session notice, field
 * errors and post-login redirect are the same as the previous sign-in form;
 * only the markup and styling are new.
 *
 * @param {object} props
 * @param {boolean} [props.busy] true while the liquid panel is moving
 * @param {boolean} [props.leaving] true while this form fades out
 * @param {() => void} [props.onForgot] switches to the recovery side
 * @param {string} [props.idPrefix] namespace for element ids
 */
export function LoginForm({ busy = false, leaving = false, onForgot, idPrefix = "auth-login" }) {
  const { t } = useTranslation();
  const { login } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [form, setForm] = useState(() => {
    const remembered = readRememberedIdentifier();
    return {
      identifier: location.state?.prefill ?? remembered,
      password: "",
      remember: Boolean(remembered),
    };
  });

  const [notice] = useState(() => takeSessionNotice());
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [focusRequest, setFocusRequest] = useState(0);
  const formRef = useRef(null);

  // Land keyboard focus on the first field that needs attention.
  useEffect(() => {
    if (focusRequest === 0) return;
    formRef.current?.querySelector('[aria-invalid="true"]')?.focus();
  }, [focusRequest]);

  function update(field) {
    return (event) => {
      const { value } = event.target;
      setForm((prev) => ({ ...prev, [field]: value }));
      setErrors((prev) => ({ ...prev, [field]: undefined }));
      setFormError(null);
    };
  }

  function validate() {
    const next = {};
    if (!form.identifier.trim()) next.identifier = t("login.errors.identifier");
    if (!form.password) next.password = t("login.errors.password");
    return next;
  }

  function trackCapsLock(event) {
    if (typeof event.getModifierState === "function") {
      setCapsLock(event.getModifierState("CapsLock"));
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();

    setFormError(null);

    const invalid = validate();
    if (Object.keys(invalid).length > 0) {
      setErrors(invalid);
      setFocusRequest((count) => count + 1);
      return;
    }

    setSubmitting(true);
    try {
      await login(form.identifier.trim(), form.password, form.remember);
      rememberIdentifier(form.remember ? form.identifier.trim() : "");
      toast.success(t("login.success"));
      navigate(location.state?.from?.pathname ?? "/dashboard", { replace: true });
    } catch (error) {
      const fields = getFieldErrors(error);
      if (fields) {
        setErrors(fields);
        setFocusRequest((count) => count + 1);
      } else {
        setFormError(getErrorMessage(error));
      }
    } finally {
      setSubmitting(false);
    }
  }

  const locked = busy || submitting;

  return (
    <form
      ref={formRef}
      onSubmit={handleSubmit}
      noValidate
      className="liquid-form"
      data-leaving={leaving ? "true" : undefined}
      aria-busy={submitting}
    >
      <h1 className="liquid-form__title">Login</h1>
      <p className="liquid-form__sub">{t("login.subtitle", { office: site.office })}</p>

      {notice && NOTICE_KEYS[notice] && (
        <p className="liquid-alert liquid-alert--info" role="status">
          {t(NOTICE_KEYS[notice])}
        </p>
      )}

      <div className="liquid-field">
        <label className="liquid-label" htmlFor={`${idPrefix}-identifier`}>
          {t("login.identifierLabel")}
        </label>
        <input
          id={`${idPrefix}-identifier`}
          name="identifier"
          type="text"
          className="liquid-input"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          placeholder={t("login.identifierPlaceholder")}
          value={form.identifier}
          onChange={update("identifier")}
          aria-invalid={errors.identifier ? "true" : undefined}
          aria-describedby={errors.identifier ? `${idPrefix}-identifier-error` : undefined}
        />
        {errors.identifier && (
          <p id={`${idPrefix}-identifier-error`} className="liquid-error">
            {errors.identifier}
          </p>
        )}
      </div>

      <div className="liquid-field">
        <label className="liquid-label" htmlFor={`${idPrefix}-password`}>
          {t("login.passwordLabel")}
        </label>
        <div className="liquid-input-wrap">
          <input
            id={`${idPrefix}-password`}
            name="password"
            type={showPassword ? "text" : "password"}
            className="liquid-input liquid-input--password"
            autoComplete="current-password"
            placeholder={t("login.passwordPlaceholder")}
            value={form.password}
            onChange={update("password")}
            onKeyDown={trackCapsLock}
            onKeyUp={trackCapsLock}
            onBlur={() => setCapsLock(false)}
            aria-invalid={errors.password ? "true" : undefined}
            aria-describedby={errors.password ? `${idPrefix}-password-error` : undefined}
          />
          <button
            type="button"
            className="liquid-eye"
            onClick={() => setShowPassword((shown) => !shown)}
            aria-label={showPassword ? t("login.hidePassword") : t("login.showPassword")}
            aria-pressed={showPassword}
          >
            <Icon name={showPassword ? "eye-off" : "eye"} className="h-4 w-4" />
          </button>
        </div>
        {errors.password && (
          <p id={`${idPrefix}-password-error`} className="liquid-error">
            {errors.password}
          </p>
        )}
        {capsLock && !errors.password && (
          <p className="liquid-note" role="status">
            {t("login.capsLock")}
          </p>
        )}
      </div>

      <label className="liquid-check" htmlFor={`${idPrefix}-remember`}>
        <input
          id={`${idPrefix}-remember`}
          type="checkbox"
          checked={form.remember}
          onChange={(event) =>
            setForm((prev) => ({ ...prev, remember: event.target.checked }))
          }
        />
        {t("login.remember")}
      </label>

      {formError && (
        <p className="liquid-alert" role="alert">
          {formError}
        </p>
      )}

      <button type="submit" className="liquid-submit" disabled={locked} aria-busy={submitting}>
        {submitting ? (
          <>
            <ButtonSpinner className="border-[rgba(16,59,39,0.3)] border-t-[#103b27]" />
            {t("login.submitting")}
          </>
        ) : (
          <>
            Login
            <Icon name="arrow-right" className="h-4 w-4" />
          </>
        )}
      </button>

      <div className="liquid-links">
        <button
          type="button"
          className="liquid-link"
          onClick={onForgot}
          disabled={locked}
        >
          {t("login.forgot")}
        </button>
      </div>

      <p className="liquid-form__foot">
        Need access? Contact the CVO administrator. Activity is recorded in the audit log.
      </p>
    </form>
  );
}

export default LoginForm;
