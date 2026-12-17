import { useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { Menu, X } from "lucide-react";

const navItems = [
  { label: "Home", path: "/" },
  { label: "Demo", path: "/demo" },
  { label: "Dataset", path: "/dataset" },
  { label: "Architecture", path: "/architecture" },
  { label: "Docs", path: "/docs" },
];

export default function Navbar() {
  const [mobileOpen, setMobileOpen] = useState(false);
  // The SherpAI workspace header already names this tool.
  const embedded = window.self !== window.top;

  return (
    <header className="sherp-bar fixed inset-x-0 top-0 z-50">
      <div className="container mx-auto flex min-h-16 flex-wrap items-center justify-between gap-x-4 px-4">
        {!embedded && (
          <Link
            to="/"
            className="sherp-brand"
            onClick={() => setMobileOpen(false)}
          >
            <span className="sherp-mark" aria-hidden="true" />
            ThermalPredict AI
          </Link>
        )}
        <button
          type="button"
          onClick={() => setMobileOpen(!mobileOpen)}
          aria-label="Project navigation"
          aria-controls="thermal-navigation"
          aria-expanded={mobileOpen}
          className="inline-grid h-11 w-11 place-items-center md:hidden"
        >
          {mobileOpen ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
        </button>
        <nav
          id="thermal-navigation"
          aria-label="ThermalPredict AI"
          className={`${mobileOpen ? "flex" : "hidden"} w-full flex-col gap-1 pb-3 md:flex md:w-auto md:flex-row md:pb-0`}
        >
          {navItems.map(({ path, label }) => (
            <NavLink
              key={path}
              to={path}
              end
              className="sherp-nav-link"
              onClick={() => setMobileOpen(false)}
            >
              {label}
            </NavLink>
          ))}
        </nav>
      </div>
    </header>
  );
}
