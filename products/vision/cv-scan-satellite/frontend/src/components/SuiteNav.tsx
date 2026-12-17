import { Link, NavLink } from "react-router-dom";

export default function SuiteNav() {
  // The SherpAI workspace header already names this tool.
  const embedded = window.self !== window.top;
  return (
    <header className="sherp-bar flex shrink-0 flex-wrap items-center gap-x-5 px-4 py-1">
      {!embedded && (
        <Link to="/" className="sherp-brand min-h-11">
          <span className="sherp-mark" aria-hidden="true" />
          CV Scan Satellite
        </Link>
      )}
      <nav
        aria-label="CV Scan Satellite"
        className="flex min-w-0 flex-wrap items-center gap-1"
      >
        <NavLink to="/" end className="sherp-nav-link">
          Facade Mapper
        </NavLink>
        <NavLink to="/venues" className="sherp-nav-link">
          Venues
        </NavLink>
      </nav>
    </header>
  );
}
