/**
 * Screen: choose a country.
 *
 * The app's front door. Uganda is the country with a full set of data; the
 * others are listed as coming soon. The choice is remembered for the browser
 * session, and everything else in the app is locked until one is made.
 */
import { useMemo, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { COUNTRY_OPTIONS, type CountryCode } from "@/data/countries";
import { useCountry } from "@/context/CountryContext";
import { useCurrentRole } from "@/hooks/use-current-role";
import { LOGIN_AUTH_ENABLED } from "@/lib/auth-config";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { lockOperatorSession } from "@/lib/operator-session";
import { cn } from "@/lib/utils";
import {
  ChevronRight, Lock, Search, LogOut,
} from "lucide-react";
import { toast } from "sonner";

const HIGHLIGHTS = [
  ["Climate TRACE", "Live observed emissions"],
  ["NDC targets", "Progress and gap analysis"],
  ["District views", "A closer look at one place"],
  ["Mitigation", "Measures and funding checks"],
];

export default function CountrySelect() {
  const navigate = useNavigate();
  const { country, selectCountry } = useCountry();
  const { setActiveRole, signOut, user } = useCurrentRole();
  const [query, setQuery] = useState("");
  const [signingOut, setSigningOut] = useState(false);

  const filteredCountries = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return COUNTRY_OPTIONS;
    return COUNTRY_OPTIONS.filter((c) => c.name.toLowerCase().includes(q));
  }, [query]);

  if (country) {
    return <Navigate to="/" replace />;
  }

  const handleSelect = (code: CountryCode, available: boolean) => {
    if (!available) {
      toast.message("This country cockpit is not available yet.", {
        description: "Uganda is fully supported today. More countries will be added later.",
      });
      return;
    }
    selectCountry(code);
    setActiveRole("Admin");
    navigate("/", { replace: true });
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    let importLockFailed = false;
    try { await lockOperatorSession(); } catch { importLockFailed = true; }
    try {
      await signOut();
      navigate("/auth", { replace: true });
      if (importLockFailed) toast.error("Signed out, but import access could not be locked on this device.");
    } catch {
      toast.error("Could not sign out. Please try again.");
      setSigningOut(false);
    }
  };

  return (
    <div className="page-enter relative min-h-screen overflow-x-hidden bg-background">
      <div className="relative z-10 mx-auto flex min-h-screen max-w-6xl flex-col justify-start px-4 py-8 sm:justify-center sm:px-6 sm:py-10 lg:py-14">
        {LOGIN_AUTH_ENABLED && <div className="mb-8 flex items-center justify-end gap-3 sm:mb-10">
          {user?.email && <span className="hidden max-w-[220px] truncate text-xs text-muted-foreground sm:block">{user.email}</span>}
          <Button type="button" variant="outline" size="sm" onClick={() => { void handleSignOut(); }} disabled={signingOut} className="gap-2">
            <LogOut className="h-4 w-4" />{signingOut ? "Signing out…" : "Sign out"}
          </Button>
        </div>}
        <div className="grid items-center gap-10 lg:grid-cols-[1fr,minmax(0,420px)] lg:gap-16">
          <div className="text-center lg:text-left">
            <p className="text-sm text-muted-foreground">UN climate promise · independent emissions estimate</p>
            <h1 className="mt-3 font-display text-4xl font-medium tracking-tight text-foreground sm:text-5xl">
              NDC Data Explorer
            </h1>
            <p className="mt-4 max-w-lg text-base leading-relaxed text-muted-foreground mx-auto lg:mx-0">
              Choose a country. Then see the climate promise, the evidence, and what is still missing.
            </p>
            <ul className="mx-auto mt-8 max-w-md border-t border-border text-left lg:mx-0">
              {HIGHLIGHTS.map(([label, detail], index) => (
                <li key={label} className="motion-item grid gap-1 border-b border-border py-3 sm:grid-cols-[9rem_1fr]" style={{ ["--i" as string]: index }}>
                  <span className="font-medium">{label}</span>
                  <span className="text-sm text-muted-foreground">{detail}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="w-full max-w-md mx-auto lg:max-w-none">
            <Card className="border-border bg-card shadow-none">
              <CardHeader className="pb-3 pt-5">
                <CardTitle className="font-display text-xl font-medium">Select country</CardTitle>
                <CardDescription>
                  Your selection applies for this browser session.
                </CardDescription>
                <div className="relative mt-2 group/search">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground transition-colors group-focus-within/search:text-sidebar-primary" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search countries…"
                    aria-label="Search countries"
                    className="h-11 w-full rounded-md border border-input bg-background pl-9 pr-3 text-base outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
              </CardHeader>
              <CardContent className="pb-5">
                <ul aria-label="Country options" className="grid gap-2 sm:grid-cols-1">
                  {filteredCountries.length === 0 && (
                    <li className="rounded-xl border border-dashed border-border/70 px-4 py-6 text-center text-xs text-muted-foreground">
                      No countries match “{query.trim()}”.
                    </li>
                  )}
                  {filteredCountries.map((c) => (
                    <li
                      key={c.code}
                    >
                      <button
                        type="button"
                        disabled={!c.available}
                        onClick={() => handleSelect(c.code, c.available)}
                        className={cn(
                          "group flex w-full items-center gap-3 border px-3.5 py-3 text-left transition-colors",
                          c.available
                            ? "border-border bg-background hover:border-foreground/40"
                            : "cursor-not-allowed border-border bg-muted/30 opacity-70",
                        )}
                      >
                        <span
                          className={cn("flex h-10 w-10 shrink-0 items-center justify-center text-2xl", !c.available && "grayscale")}
                          aria-hidden
                        >
                          {c.flag}
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="block text-sm font-semibold truncate">{c.name}</span>
                          {!c.available ? (
                            <span className="flex items-center gap-1 text-[10px] text-muted-foreground mt-0.5">
                              <Lock className="h-3 w-3" />
                              Coming soon
                            </span>
                          ) : (
                            <span className="text-[10px] text-sidebar-primary mt-0.5 font-medium">
                              Full cockpit available
                            </span>
                          )}
                        </span>
                        {c.available ? (
                          <Badge className="hidden min-[400px]:inline-flex shrink-0 bg-sidebar-primary/15 text-sidebar-primary border-sidebar-primary/30 hover:bg-sidebar-primary/20 text-[10px]">
                            Available
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="hidden min-[400px]:inline-flex text-[10px] shrink-0 text-muted-foreground">
                            Soon
                          </Badge>
                        )}
                        {c.available && (
                          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-sidebar-primary" />
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>

            <p className="mt-5 text-center text-[11px] text-muted-foreground landing-fade-up landing-stagger-5">
              Need another country?{" "}
              <span className="text-foreground/80">Contact your programme administrator</span> to request onboarding.
            </p>
          </div>
        </div>

        <p className="mt-10 text-center text-[10px] text-muted-foreground/80 landing-fade-up landing-stagger-5">
          Data: Climate TRACE (CC BY 4.0) · NDC alignment: Uganda Updated NDC (2022)
        </p>
      </div>
    </div>
  );
}
