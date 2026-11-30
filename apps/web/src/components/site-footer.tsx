import Link from "next/link";
import { Wordmark } from "./site-header";
import { studioEmail, studioProfile } from "@/lib/studio-contact";

const exploreLinks = [
  { href: "/map", label: "Map" },
  { href: "/work", label: "Work" },
  { href: "/capabilities", label: "Capabilities" },
  { href: "/approach", label: "Approach" },
  { href: "/about", label: "About" },
  { href: "/insights", label: "Insights" },
] as const;

export function SiteFooter() {
  const year = new Date().getFullYear();
  const email = studioEmail();

  return (
    <footer className="site-footer">
      <div className="wrap footer-shell">
        <div className="footer-grid">
          <div className="footer-brand">
            <Wordmark />
            <p className="footer-tagline">{studioProfile.tagline}</p>
            <p className="footer-summary">{studioProfile.scope}</p>
          </div>
          <div className="footer-col">
            <h2 className="footer-heading">Explore</h2>
            <nav aria-label="Footer explore" className="footer-links">
              {exploreLinks.map((item) =>
                item.href === "/map" ? (
                  <a key={item.href} href={item.href}>
                    {item.label}
                  </a>
                ) : (
                  <Link key={item.href} href={item.href}>
                    {item.label}
                  </Link>
                ),
              )}
            </nav>
          </div>
          <div className="footer-col">
            <h2 className="footer-heading">Contact</h2>
            <address className="footer-contact">
              <p>
                <span className="data-label">Email</span>
                <a href={`mailto:${email}`}>{email}</a>
              </p>
              <p>
                <span className="data-label">Studio</span>
                {studioProfile.location}
              </p>
              <p>
                <span className="data-label">Focus</span>
                Geospatial engineering, energy data, applied remote sensing
              </p>
            </address>
          </div>
          <div className="footer-col">
            <h2 className="footer-heading">Legal</h2>
            <nav aria-label="Footer legal" className="footer-links">
              <Link href="/privacy">Privacy</Link>
              <Link href="/accessibility">Accessibility</Link>
              <Link href="/terms">Terms</Link>
            </nav>
          </div>
        </div>
        <div className="footer-meta">
          <p>
            © {year} {studioProfile.name}. Methods, sources and limits are
            documented on each case study.
          </p>
        </div>
      </div>
    </footer>
  );
}
