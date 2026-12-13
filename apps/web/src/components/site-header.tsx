"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";
import { ThemeToggle } from "./theme-toggle";

function Wordmark() {
  return (
    <Link prefetch={false} className="wordmark" href="/" aria-label="SherpAI home">
      <span className="sherp-mark" aria-hidden="true" />
      Sherp<span className="wordmark-ai">AI</span>
    </Link>
  );
}

export function SiteHeader() {
  const path = usePathname();
  const login = path === "/login" || path === "/signup";
  return (
    <header className="site-header">
      <div className="wrap header-inner">
        <Wordmark />
        {login ? null : (
          <nav aria-label="Primary">
            <Link prefetch={false} href="/" aria-current={path === "/" ? "page" : undefined}>Studio</Link>
            <Link prefetch={false}
              href="/work"
              aria-current={
                path === "/work" || path.startsWith("/work/")
                  ? "page"
                  : undefined
              }
            >
              Work
            </Link>
            <Link prefetch={false} href="/platform" aria-current={path === "/platform" ? "page" : undefined}>Review demo</Link>
            <Link prefetch={false} href="/approach" aria-current={path === "/approach" ? "page" : undefined}>Approach</Link>
          </nav>
        )}
        <div className="header-actions">
          {!login && (
            <>
              <Link prefetch={false}
                href="/settings"
                className="header-settings"
                aria-current={path === "/settings" ? "page" : undefined}
              >
                Settings
              </Link>
              <form action="/api/logout" method="post">
                <button className="sign-out" type="submit">
                  Sign out
                </button>
              </form>
            </>
          )}
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
