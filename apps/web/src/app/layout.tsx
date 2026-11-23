import type { Metadata } from "next";
import "@sherpai/tokens/styles.css";
import "./styles.css";
import "./foundation.css";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
export const metadata: Metadata = {
  title: { default: "SHERP-AI | Geospatial intelligence", template: "%s | SHERP-AI" },
  description: "Geospatial AI and climate data tools that help teams find gaps, review evidence, and put data to work.",
  openGraph: { type: "website", siteName: "SHERP-AI" }
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const organization={"@context":"https://schema.org","@type":"Organization",name:"SHERP-AI",description:"Geospatial AI and climate-data tools for reviewable decisions."};
  return <html lang="en" suppressHydrationWarning><body><script type="application/ld+json" dangerouslySetInnerHTML={{__html:JSON.stringify(organization)}}/><a className="skip-link" href="#main">Skip to content</a><SiteHeader /><main id="main">{children}</main><SiteFooter /></body></html>;
}
