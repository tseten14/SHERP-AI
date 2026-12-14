import Link from "next/link";
import type { Metadata } from "next";
import "@sherpai/tokens/styles.css";
import "@sherpai/tokens/chrome.css";
import "./styles.css";
import "./foundation.css";
import "./atlas.css";
import "./survey.css";
import { HomeHeader } from "@/components/site/home-header";
import { SiteHeader } from "@/components/site/site-header";
import { pageMetadata, siteOrigin } from "@/lib/site";

export const metadata: Metadata = {
  ...pageMetadata(
    "/",
    "SherpAI | Geospatial and energy-data studio",
    "Reviewable maps, energy data tools and GIS-ready outputs for government, development and GIS teams.",
  ),
  title: {
    default: "SherpAI | Geospatial and energy-data studio",
    template: "%s | SherpAI",
  },
  metadataBase: new URL(siteOrigin ?? "http://localhost:3000"),
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{if(localStorage.getItem("theme")==="dark")document.documentElement.classList.add("dark")}catch(e){}})()`,
          }}
        />
      </head>
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <HomeHeader>
          <SiteHeader />
        </HomeHeader>
        <main id="main" tabIndex={-1} aria-label="SherpAI content">
          {children}
        </main>
        <HomeHeader hideOnHome>
          <footer className="studio-links wrap">
            <nav aria-label="Studio resources">
              <Link prefetch={false} href="/capabilities">Capabilities</Link>
              <Link prefetch={false} href="/audiences/mapping">GIS teams</Link>
              <Link prefetch={false} href="/audiences/government">Government</Link>
              <Link prefetch={false} href="/audiences/development">Development</Link>
            </nav>
            <nav aria-label="Site information">
              <Link prefetch={false} href="/accessibility">Accessibility</Link>
              <Link prefetch={false} href="/privacy">Privacy</Link>
              <Link prefetch={false} href="/terms">Terms</Link>
            </nav>
          </footer>
        </HomeHeader>
      </body>
    </html>
  );
}
