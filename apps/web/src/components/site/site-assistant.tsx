"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  answerPoints,
  historyTurns,
  questionLimit,
  type ChatReply,
  type Turn,
} from "@/lib/site-chat";
import { StudioIcon } from "../studio-icon";
import styles from "./site-assistant.module.css";

const prompts: Record<string, string[]> = {
  "/": [
    "Which workspace should I use?",
    "How do I start a drive in Ann Arbor?",
  ],
  "/map": [
    "How do I compare walking and driving?",
    "How do I see building heights?",
  ],
  "/maps/realworld-simulation": [
    "How do I start my first route?",
    "How can I improve frame rate?",
  ],
  "/gaming-simulation": [
    "How do I play Free Roam in this tab?",
    "How do I recover my car or exit the game?",
  ],
  "/maps/gaming-simulation": [
    "How do I explore on foot?",
    "How do I change location?",
  ],
  "/maps/real-estate": [
    "How do I walk inside a building?",
    "Which details are estimated?",
  ],
  "/tools/geo-video": [
    "How can I try a sample recording?",
    "What should I check before exporting a video?",
  ],
  "/tools/geodata-engine": [
    "How do I validate a CSV?",
    "How do I compare map versions?",
  ],
  "/tools/mapdiff-ai": [
    "How do I try the model lab?",
    "How do I review proposed changes?",
  ],
  "/settings/user-guide": [
    "How do I find a button in the guide?",
    "Which simulation should I choose?",
  ],
  "/settings/developer-guide": [
    "Where can I find the user instructions?",
    "Why are some tools only available locally?",
  ],
  "/settings": [
    "Where can I see when my session ends?",
    "How do I find a workspace?",
  ],
};

function subscribeAccountSearch() {
  return () => {};
}

function accountSearch() {
  return window.location.search;
}

function accountSignupHref(next: string | null) {
  if (
    typeof next !== "string" ||
    !next.startsWith("/") ||
    next.startsWith("//") ||
    next.includes("\\") ||
    next === "/login" ||
    next.startsWith("/login/") ||
    next === "/signup" ||
    next.startsWith("/signup/")
  )
    return "/signup";
  return `/signup?next=${encodeURIComponent(next)}`;
}

function AccountHelp({ signupHref }: { signupHref: string }) {
  return (
    <>
      <h2>Need help signing in?</h2>
      <p>Sign in to chat about the site. Keep your password private.</p>
      <details>
        <summary>How do I get an account?</summary>
        Choose{" "}
        <Link href={signupHref} prefetch={false}>
          Create account
        </Link>{" "}
        and use 3–32 letters, numbers or underscores for your username. Choose a
        password of 8–200 characters. If registration is closed, ask your
        workspace administrator for access.
      </details>
      <details>
        <summary>Why can’t I sign in?</summary>
        Check your SherpAI username and use the password visibility button to
        check for typos. If you’ve tried too many times, wait before trying
        again. Contact your workspace administrator if you’re still stuck.
      </details>
    </>
  );
}

export function SiteAssistant({ workspace = false }: { workspace?: boolean }) {
  const path = usePathname();
  const account = path === "/login" || path === "/signup";
  const search = useSyncExternalStore(
    subscribeAccountSearch,
    accountSearch,
    () => "",
  );
  const signupHref = account
    ? accountSignupHref(new URLSearchParams(search).get("next"))
    : "/signup";
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState("");
  const [turns, setTurns] = useState<(Turn & ChatReply)[]>([]);
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");

  const latest = useRef<HTMLDivElement>(null);
  function showLatest(bottom: boolean) {
    if (!log.current) return;
    log.current.scrollTop = bottom
      ? log.current.scrollHeight
      : (latest.current?.offsetTop ?? 0) - 12;
  }

  useEffect(() => {
    showLatest(!!pending || !!error);
  }, [turns, pending, error]);

  function clear() {
    setDraft("");
    setTurns([]);
    setError("");
    input.current?.focus();
  }

  async function ask(value: string) {
    const question = value.trim();
    if (!question || pending) return;
    setError("");
    setPending(question);
    setDraft("");
    input.current?.focus();
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          page: path,
          question,
          history: turns
            .slice(-historyTurns)
            .map(({ question, answer }) => ({ question, answer })),
        }),
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) {
        setDraft(question);
        setError(
          response.status === 429
            ? "Please wait a minute before sending another question."
            : response.status === 401
              ? "Your session ended. Sign in again to continue."
              : "Chat is unavailable. Try again or open the user guide.",
        );
        return;
      }
      const reply: ChatReply = await response.json();
      setTurns((previous) => [...previous.slice(-29), { question, ...reply }]);
    } catch {
      setDraft(question);
      setError("No response received. Check your connection and try again.");
    } finally {
      setPending("");
    }
  }

  return (
    <>
      <button
        type="button"
        className={styles.trigger}
        data-workspace={workspace}
        aria-label="Ask SherpAI"
        title="Ask SherpAI"
        aria-haspopup="dialog"
        onClick={() => {
          dialog.current?.showModal();
          input.current?.focus();
          showLatest(!!pending || !!error);
        }}
      >
        <StudioIcon name="chat" />
        <span>Ask SherpAI</span>
      </button>
      <dialog
        ref={dialog}
        className={styles.panel}
        aria-label="Ask SherpAI"
        onKeyDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
      >
        <div className={styles.inner}>
          <div className={styles.bar}>
            <span className="sherp-mark" aria-hidden="true" />
            <strong>Ask SherpAI</strong>
            {(turns.length > 0 || error) && !pending && (
              <button type="button" onClick={clear}>
                Clear chat
              </button>
            )}
            <button
              type="button"
              aria-label="Close chat"
              onClick={() => dialog.current?.close()}
            >
              <StudioIcon name="close" />
            </button>
          </div>
          <div className={styles.scroll} ref={log}>
            {account ? (
              <AccountHelp signupHref={signupHref} />
            ) : (
              <>
                {!turns.length && !pending && !error && (
                  <>
                    <h2>What are you trying to do?</h2>
                    <p>I can find a tool or guide you through this page.</p>
                    {(
                      prompts[path] ?? [
                        "What can I do on this page?",
                        "Where can I find the user guide?",
                      ]
                    ).map((text) => (
                      <button
                        key={text}
                        className={styles.suggestion}
                        onClick={() => ask(text)}
                      >
                        {text}
                        <StudioIcon name="arrow" />
                      </button>
                    ))}
                  </>
                )}
                <div role="log" aria-label="Conversation">
                  {turns.map(({ question, answer, link }, index) => (
                    <div
                      key={index}
                      ref={index === turns.length - 1 ? latest : undefined}
                      className={styles.exchange}
                    >
                      <p className={styles.question}>{question}</p>
                      <ul>
                        {answerPoints(answer).map((point) => (
                          <li key={point}>{point}</li>
                        ))}
                      </ul>
                      {link && (
                        <a href={link.href}>
                          {link.label} <StudioIcon name="arrow" />
                        </a>
                      )}
                    </div>
                  ))}
                  {pending && (
                    <>
                      <p className={styles.question}>{pending}</p>
                      <p role="status">Checking the guide…</p>
                    </>
                  )}
                </div>
                {error && <p role="alert">{error}</p>}
              </>
            )}
          </div>
          {!account && (
            <form
              className={styles.composer}
              onSubmit={(event) => {
                event.preventDefault();
                void ask(draft);
              }}
            >
              <div>
                <textarea
                  ref={input}
                  rows={2}
                  placeholder="Ask about SherpAI…"
                  aria-label="Your question"
                  readOnly={!!pending}
                  value={draft}
                  maxLength={questionLimit}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (
                      event.key === "Enter" &&
                      !event.shiftKey &&
                      !event.nativeEvent.isComposing
                    ) {
                      event.preventDefault();
                      void ask(draft);
                    }
                  }}
                />
                <button
                  disabled={!!pending || !draft.trim()}
                  aria-label="Send question"
                >
                  <StudioIcon name="arrow" />
                </button>
              </div>
              <small>
                Chat goes to OpenAI. Leave out private data.{" "}
                <Link
                  href="/settings/user-guide"
                  prefetch={false}
                  onClick={() => dialog.current?.close()}
                >
                  User guide
                </Link>
              </small>
            </form>
          )}
        </div>
      </dialog>
    </>
  );
}
