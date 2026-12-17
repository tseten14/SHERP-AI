import { NavLink } from "react-router-dom";

export function Header() {
  // The SherpAI workspace header already names this tool.
  const embedded = window.self !== window.top;
  return (
    <header className="sherp-bar sticky top-0 z-50">
      <div className="geo-main-shell flex min-h-14 flex-wrap items-center justify-between gap-x-4 py-1">
        {!embedded && (
          <NavLink to="/" end className="sherp-brand min-h-11">
            <span className="sherp-mark" aria-hidden="true" />
            Traffic GeoAI
          </NavLink>
        )}
        <nav aria-label="Traffic GeoAI">
          <a href={new URL("../contacts", window.location.origin + import.meta.env.BASE_URL).pathname} className="sherp-nav-link">
            Geocoded Database
          </a>
        </nav>
      </div>
    </header>
  );
}
