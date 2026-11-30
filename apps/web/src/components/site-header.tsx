"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";
import { ThemeToggle } from "./theme-toggle";

export function Wordmark() {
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
  return (
    <header className="site-header">
      <div className="wrap header-inner">
        <Wordmark />
        {home ? null : (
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
        <ThemeToggle />
      </div>
    </header>
  );
}
