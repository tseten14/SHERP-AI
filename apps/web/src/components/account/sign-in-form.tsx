"use client";

import { useRef, useState, type FormEvent } from "react";

const errorMessages: Record<string, string> = {
  "1": "The username or password is incorrect.",
  unavailable: "Sign-in is temporarily unavailable. Try again.",
  rejected: "Open SherpAI and submit the sign-in form again.",
  invalid: "Enter your username and password.",
  throttled: "Too many sign-in attempts. Wait before trying again.",
  google: "Gmail sign-in did not finish. Try again.",
  "google-setup":
    "Gmail sign-in is not turned on for this site yet. Use your username and password.",
};

export function SignInForm({
  next,
  initialError,
  google = false,
}: {
  next: string;
  initialError?: string;
  google?: boolean;
}) {
  const [error, setError] = useState(initialError);
  const [visible, setVisible] = useState(false);
  const [pending, setPending] = useState(false);
  const [caps, setCaps] = useState(false);
  const password = useRef<HTMLInputElement>(null);
  const submitting = useRef(false);
  const invalid = error === "1";
  const message =
    error && Object.hasOwn(errorMessages, error) ? errorMessages[error] : "";

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setPending(true);
    setError(undefined);
    const form = new FormData(event.currentTarget);

    try {
      const response = await fetch("/api/login", {
        method: "POST",
        signal: AbortSignal.timeout(15_000),
        headers: { Accept: "application/json" },
        body: form,
      });
      const result: { next?: string; error?: string } = await response.json();
      if (response.ok && result.next) {
        window.location.assign(result.next);
        return;
      }
      const code = result.error;
      setError(
        code && Object.hasOwn(errorMessages, code) ? code : "unavailable",
      );
      if (result.error === "1" && password.current) {
        password.current.value = "";
        setVisible(false);
        password.current.focus();
      }
    } catch {
      setError("unavailable");
    }
    submitting.current = false;
    setPending(false);
  }

  return (
    <form
      className="account-form"
      aria-busy={pending}
      method="post"
      action="/api/login"
      onSubmit={signIn}
    >
      <input type="hidden" name="next" value={next} />
      {message && (
        <p id="sign-in-error" className="gate-error" role="alert">
          {message}
        </p>
      )}
      <div className="account-field">
        <label htmlFor="sign-in-username">Username or Gmail</label>
        <input
          id="sign-in-username"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? "sign-in-error" : undefined}
        />
      </div>
      <div className="account-field">
        <label htmlFor="sign-in-password">Password</label>
        <div className="account-password">
          <input
            ref={password}
            onKeyUp={event => setCaps(event.getModifierState("CapsLock"))}
            onBlur={() => setCaps(false)}
            id="sign-in-password"
            name="password"
            type={visible ? "text" : "password"}
            autoComplete="current-password"
            autoCapitalize="none"
            spellCheck={false}
            required
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? "sign-in-error" : undefined}
          />
          <button
            className="account-password-toggle"
            type="button"
            aria-label={visible ? "Hide password" : "Show password"}
            aria-controls="sign-in-password"
            onClick={() => setVisible(!visible)}
          >
            {visible ? "Hide" : "Show"}
          </button>
        </div>
        {caps && <small role="status">Caps Lock is on.</small>}
      </div>
      <button className="account-submit" type="submit" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </button>
      {google && (
        <a
          className="account-submit account-google"
          href={`/api/login/google?next=${encodeURIComponent(next)}`}
        >
          Continue with Gmail
        </a>
      )}
    </form>
  );
}
