"use client";

import { useRef, useState } from "react";

export function SignupPasswords() {
  const first = useRef<HTMLInputElement>(null);
  const second = useRef<HTMLInputElement>(null);
  const [show, setShow] = useState(false);
  const [mismatch, setMismatch] = useState(false);

  function validate() {
    const invalid = !!second.current?.value && second.current.value !== first.current?.value;
    second.current?.setCustomValidity(invalid ? "The passwords do not match." : "");
    setMismatch(invalid);
  }

  return (
    <>
      <div className="account-field">
        <label htmlFor="signup-password">Password</label>
        <div className="account-password">
          <input id="signup-password" ref={first} name="password"
            type={show ? "text" : "password"} autoComplete="new-password"
            aria-describedby="signup-password-hint" required minLength={8} maxLength={200}
            onInput={validate} />
          <button type="button" className="account-password-toggle"
            aria-controls="signup-password signup-confirm"
            aria-label={show ? "Hide passwords" : "Show passwords"}
            onClick={() => setShow(!show)}>{show ? "Hide" : "Show"}</button>
        </div>
        <p id="signup-password-hint" className="account-hint">8–200 characters.</p>
      </div>
      <div className="account-field">
        <label htmlFor="signup-confirm">Confirm password</label>
        <input id="signup-confirm" ref={second} name="confirm" type={show ? "text" : "password"}
          autoComplete="new-password" required minLength={8} maxLength={200}
          aria-invalid={mismatch || undefined} aria-describedby={mismatch ? "password-mismatch" : undefined}
          onInput={validate} />
        {mismatch && <small id="password-mismatch" className="account-hint">Passwords do not match yet.</small>}
      </div>
    </>
  );
}
