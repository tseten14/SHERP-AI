"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";
import { StudioIcon } from "../studio-icon";
import { SiteAssistant } from "./site-assistant";
import { FullscreenToggle } from "./fullscreen-toggle";
import { ThemeToggle } from "../theme-toggle";

function Wordmark() {
  return (
    <Link prefetch={false} className="wordmark" href="/" aria-label="SherpAI home">
      <span className="sherp-mark" aria-hidden="true" />
      <span className="wordmark-name">Sherp<span className="wordmark-ai">AI</span></span>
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
        <div className="header-actions">
          <SiteAssistant />
          {!login && (
            <>
              <Link prefetch={false}
                href="/settings"
                className="header-settings"
                aria-label="Settings" title="Settings"
                aria-current={path === "/settings" ? "page" : undefined}
              >
                <StudioIcon name="settings" tone="blue" /><span>Settings</span>
              </Link>
              <form action="/api/logout" method="post">
                <button className="sign-out" type="submit">
                  Sign out
                </button>
              </form>
            </>
          )}
          <FullscreenToggle />
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
