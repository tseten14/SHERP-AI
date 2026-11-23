"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { inquiryLimits, type InquiryResult } from "@/lib/inquiry-schema";

export function PilotForm({ testMode }: { testMode: boolean }) {
  const attempt = useRef<{ id: string; body: string; created: number } | null>(
    null,
  );
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [accepted, setAccepted] = useState<InquiryResult | null>(null);
  const status = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<InquiryResult | null>(null);

  useEffect(() => {
    if (accepted) status.current?.focus();
  }, [accepted]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current || accepted) return;
    const form = event.currentTarget;
    const body = JSON.stringify(Object.fromEntries(new FormData(form)));
    if (attempt.current?.body !== body)
      attempt.current = { id: crypto.randomUUID(), body, created: Date.now() };
    if (Date.now() - attempt.current.created >= 23 * 60 * 60 * 1000) {
      setError({
        message:
          "The retry window has closed. Refresh the page before creating a new inquiry.",
      });
      return;
    }
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/inquiries", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": attempt.current.id,
        },
        body,
        signal: AbortSignal.timeout(18_000),
      });
      const result: InquiryResult = await response.json();
      if (response.status === 202) {
        setAccepted(result);
        form.reset();
        attempt.current = null;
      } else {
        setError(result);
      }
    } catch {
      setError({
        message:
          "We could not confirm acceptance. Check your connection and try again using the same form.",
      });
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <>
      {testMode && (
        <p className="data-label">Local test mode · no email is sent</p>
      )}
      <div
        ref={status}
        tabIndex={accepted ? -1 : undefined}
        className={accepted || pending ? "form-message" : "sr-live"}
        role="status"
      >
        {accepted ? (
          <>
            {accepted.message}
            <br />
            Request reference {accepted.requestId}
          </>
        ) : pending ? (
          "Submitting inquiry…"
        ) : null}
      </div>
      {!accepted && (
        <form
          className="contact-form"
          method="post"
          action="/api/inquiries"
          onSubmit={submit}
        >
          <label>
            Your name
            <input
              name="name"
              autoComplete="name"
              maxLength={inquiryLimits.name}
              required
            />
          </label>
          <label>
            Reply email
            <input
              name="email"
              type="email"
              autoComplete="email"
              maxLength={inquiryLimits.email}
              required
            />
          </label>
          <label>
            What are you trying to map, measure or decide?
            <small>
              Include your organization, study area or timeline if they help
              explain the project. Keep sensitive information out of this form.
            </small>
            <textarea
              name="context"
              rows={5}
              maxLength={inquiryLimits.context}
              required
            />
          </label>
          <div className="honeypot" aria-hidden="true">
            <label>
              Leave blank
              <input name="website" tabIndex={-1} autoComplete="off" />
            </label>
          </div>
          <div className={error ? "form-message" : "sr-live"} role="alert">
            {error && (
              <>
                {error.message}
                {error.requestId && (
                  <>
                    <br />
                    Request reference {error.requestId}
                  </>
                )}
              </>
            )}
          </div>
          <button className="button primary" type="submit" disabled={pending}>
            {error ? "Retry inquiry" : "Send pilot inquiry"}
          </button>
        </form>
      )}
    </>
  );
}
