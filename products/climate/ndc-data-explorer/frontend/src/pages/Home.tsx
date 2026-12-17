/** Presents the dashboard landing page and navigation options available to each role. */
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCountry } from "@/context/CountryContext";
import { useCurrentRole } from "@/hooks/use-current-role";
import { isPrimaryNavVisible } from "@/lib/role-capabilities";
import { PRIMARY_NAV } from "@/lib/navigation";

export default function Home() {
  const { country } = useCountry();
  const { activeRole } = useCurrentRole();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const canExplore = isPrimaryNavVisible(activeRole, "/dashboard");
  const canReport = isPrimaryNavVisible(activeRole, "/report");
  const tools = PRIMARY_NAV.filter((item) => item.url !== "/" && isPrimaryNavVisible(activeRole, item.url));
  const [query, setQuery] = useState("");
  const matches = tools.filter(item =>
    (item.title + " " + item.description).toLowerCase().includes(query.trim().toLowerCase()));
  const start = canExplore ? "/district-translator" : canReport ? "/report" : "/my-work";
  const startLabel = canExplore ? "Explore a district" : canReport ? "Report from the field" : "Open Database";

  useEffect(() => {
    if (searchParams.has("target") || searchParams.has("sector")) {
      navigate(`/dashboard?${searchParams.toString()}`, { replace: true });
    }
  }, [navigate, searchParams]);

  return (
    <div className="h-full overflow-y-auto overscroll-contain">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
        <section className="border-b border-border pb-6">
          <div>
            <p className="text-sm text-muted-foreground">Climate commitments and reporting</p>
            <h1 className="mt-3 max-w-xl font-display text-3xl font-semibold leading-tight tracking-tight">
              {country?.name ?? "National"} climate workspace
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-muted-foreground">
              See what {country?.name ?? "the country"} promised, what the evidence can show, and what is still missing.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Button asChild className="h-11 px-5">
                <Link to={start}>{startLabel}</Link>
              </Button>
              {canExplore && <Button asChild variant="outline" className="h-11 px-5">
                <Link to="/dashboard">Open Dashboard</Link>
              </Button>}
            </div>
          </div>

        </section>

        <section aria-labelledby="workspace-tools-heading" className="py-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="workspace-tools-heading" className="font-display text-2xl font-medium tracking-tight">Workspace tools</h2>
            <input type="search" placeholder="Filter tools" aria-label="Filter workspace tools"
              value={query} onChange={event => setQuery(event.target.value)}
              className="min-h-10 w-full rounded border border-border bg-card px-3 text-sm sm:w-64" />
          </div>
          {!matches.length && <p role="status" className="mt-3 text-sm">No matches. Try another name or clear the filter.</p>}
          <ul className="mt-4 border-t border-border">
            {matches.map((item, index) => (
              <li key={item.url} className="motion-item border-b border-border" style={{ ["--i" as string]: Math.min(index, 8) }}>
                <Link to={item.url} className="group grid gap-1 py-4 sm:grid-cols-[14rem_1fr] sm:items-baseline sm:gap-6">
                  <span className="font-medium group-hover:text-primary">{item.title}</span>
                  <span className="text-sm leading-relaxed text-muted-foreground">{item.description}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        {isPrimaryNavVisible(activeRole, "/docs") && (
          <section className="flex flex-col items-start justify-between gap-4 border-t border-border pt-8 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <BookOpen className="mt-1 h-5 w-5 shrink-0" aria-hidden="true" />
              <div>
                <h2 className="font-medium">Methods and coverage</h2>
                <p className="mt-1 text-sm text-muted-foreground">Read about methods, coverage, and how to interpret the results.</p>
              </div>
            </div>
            <Button asChild variant="outline" className="h-10 shrink-0"><Link to="/docs">Read the guide</Link></Button>
          </section>
        )}
      </div>
    </div>
  );
}
