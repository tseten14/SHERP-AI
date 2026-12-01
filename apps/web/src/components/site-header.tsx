"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";
import { ThemeToggle } from "./theme-toggle";

function Wordmark() {
  return (
    <Link className="wordmark" href="/" aria-label="SherpAI home">
      <span className="sherp-mark" aria-hidden="true" />
      Sherp<span className="wordmark-ai">AI</span>
    </Link>
  );
}

export function SiteHeader() {
  const path = usePathname();
  const home = path === "/";
  const login = path === "/login" || path === "/signup";
  return (
    <header className="site-header">
      <div className="wrap header-inner">
        <Wordmark />
        {home || login ? null : (
          <nav aria-label="Studio">
            {[
              ["/work", "Work"],
              ["/insights", "Insights"],
              ["/about", "Studio"],
            ].map(([href, name]) => (
              <Link
                key={href}
                href={href}
                aria-current={
                  path === href || path.startsWith(href + "/")
                    ? "page"
                    : undefined
                }
              >
                {name}
              </Link>
            ))}
          </nav>
        )}
        {login ? null : (
          <div className="header-actions">
            <Link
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
            <ThemeToggle />
          </div>
        )}
      </div>
    </header>
  );
}
