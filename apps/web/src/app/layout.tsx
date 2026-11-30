import type { Metadata } from "next";
import "@sherpai/tokens/styles.css";
import "@sherpai/tokens/chrome.css";
import "./styles.css";
import "./foundation.css";
import "./atlas.css";
import "./survey.css";
import { HomeHeader } from "@/components/home-header";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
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
    <html lang="en">
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <HomeHeader>
          <SiteHeader />
        </HomeHeader>
        <main id="main" tabIndex={-1}>
          {children}
        </main>
        <SiteFooter />
      </body>
    </html>
  );
}
