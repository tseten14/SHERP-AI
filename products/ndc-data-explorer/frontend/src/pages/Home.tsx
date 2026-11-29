/** Presents the dashboard landing page and navigation options available to each role. */
import { useEffect } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, BookOpen } from "lucide-react";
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
        <section className="grid gap-10 border-b border-border pb-10 lg:grid-cols-[1.3fr_0.7fr] lg:gap-16">
          <div>
            <p className="text-sm text-muted-foreground">{country?.flag ? `${country.flag} ` : ""}{country?.name ?? "National"} climate workspace</p>
            <h1 className="mt-3 max-w-xl font-display text-4xl font-medium leading-[1.15] tracking-tight sm:text-5xl">
              Climate evidence. Clearer decisions.
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-muted-foreground">
              See what {country?.name ?? "the country"} promised, what the evidence can show, and what is still missing.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Button asChild className="h-11 px-5">
                <Link to={start}>{startLabel}<ArrowRight className="h-4 w-4" /></Link>
              </Button>
              {canExplore && <Button asChild variant="outline" className="h-11 px-5">
                <Link to="/dashboard">Open Dashboard</Link>
              </Button>}
            </div>
          </div>
          <ol className="space-y-5 lg:pt-8">
            {[
              ["Understand the commitment", "Start with national targets and sector-level progress."],
              ["Look closer at a place", "Select a district to examine mapped sources."],
              ["Take the evidence with you", "Export insights with their sources, units, and coverage notes."],
            ].map(([title, description], index) => (
              <li key={title} className="motion-item grid grid-cols-[2rem_1fr] gap-3" style={{ ["--i" as string]: index + 1 }}>
                <span className="font-display text-lg text-muted-foreground">{index + 1}</span>
                <div>
                  <h2 className="font-medium">{title}</h2>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{description}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="workspace-tools-heading" className="py-10">
          <h2 id="workspace-tools-heading" className="font-display text-2xl font-medium tracking-tight">Your tools, in one place.</h2>
          <ul className="mt-4 border-t border-border">
            {tools.map((item, index) => (
              <li key={item.url} className="motion-item border-b border-border" style={{ ["--i" as string]: Math.min(index, 8) }}>
                <Link to={item.url} className="group grid gap-1 py-4 sm:grid-cols-[14rem_1fr_auto] sm:items-baseline sm:gap-6">
                  <span className="font-medium group-hover:text-primary">{item.title}</span>
                  <span className="text-sm leading-relaxed text-muted-foreground">{item.description}</span>
                  <ArrowRight className="hidden h-4 w-4 text-muted-foreground transition-transform duration-200 group-hover:translate-x-1 sm:block" aria-hidden="true" />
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
                <h2 className="font-medium">Know what the data can and cannot tell you.</h2>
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
