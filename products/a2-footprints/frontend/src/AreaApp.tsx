import { lazy, Suspense } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { AREAS, DEFAULT_AREA } from "./areas";
import { setApiArea } from "./lib/apiClient";

const App = lazy(() => import("./App"));
const ConfirmedBuildingsMap = lazy(() => import("./components/ConfirmedBuildingsMap"));

export default function AreaApp() {
  const { pathname } = useLocation();
  const area = AREAS[DEFAULT_AREA];
  const base = "/" + area.slug;
  const isMap = pathname === base || pathname === base + "/";
  const resources = ["/docs", "/database", "/arcgis"];
  if (!isMap && !["/review", ...resources].some((suffix) => pathname === base + suffix)) {
    return <Navigate to={resources.includes(pathname) ? base + pathname : base} replace />;
  }
  document.title = area.label;
  setApiArea(area.slug);
  return (
    <Suspense fallback={<p className="docs-loading">Loading workspace…</p>}>
      {isMap ? <ConfirmedBuildingsMap area={area} /> : <App area={area} />}
    </Suspense>
  );
}
