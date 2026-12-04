/**
 * Screen: import data.
 *
 * Where a spreadsheet or document is brought into the system. The file is
 * inspected first and the user is shown how each column was interpreted, so
 * mistakes are caught before anything is saved rather than after.
 */
// Data Ingestion — two modes: Data Pipeline and Quick scan.
import { useEffect, useState, type FormEvent } from "react";
import { CockpitBar } from "@/components/CockpitBar";
import { Card, CardContent } from "@/components/ui/card";
import { Upload, Zap, ShieldCheck } from "lucide-react";
import { FilesIngest } from "@/components/ingest/FilesIngest";
import { ScanReportIngest } from "@/components/ingest/ScanReportIngest";
import { useCurrentRole } from "@/hooks/use-current-role";
import { useOperatorSession } from "@/hooks/use-operator-session";
import { OperatorUnlockError } from "@/lib/operator-session";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function DataIngestion() {
  const [tab, setTab] = useState("scan");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const { canUseIngest } = useCurrentRole();
  const { authenticated, available, configured, unlock, lock, refresh } = useOperatorSession();
  const permittedRole = canUseIngest();

  useEffect(() => {
    if (!permittedRole) return;
    const onFocus = () => { void refresh(); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [permittedRole, refresh]);

  async function submitUnlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const passphrase = new FormData(form).get("passphrase");
    form.reset();
    if (typeof passphrase !== "string" || !passphrase) return;
    setPending(true);
    setError("");
    try {
      await unlock(passphrase);
    } catch (cause) {
      setError(cause instanceof OperatorUnlockError ? cause.message : "Could not reach the operator sign-in service.");
    } finally {
      setPending(false);
    }
  }

  async function submitLock() {
    setPending(true);
    setError("");
    try {
      await lock();
    } catch {
      setError("Could not lock importing. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  if (!permittedRole) {
    return (
      <div className="flex flex-col h-full min-h-0">
        <CockpitBar />
        <div className="p-6 max-w-lg mx-auto text-center space-y-3">
          <h1 className="text-lg font-bold">Data Ingestion</h1>
          <p className="text-sm text-muted-foreground">
            Your current role does not include file ingestion. Switch to MRV Officer, Ministry Delivery Officer, or Admin in the top bar.
          </p>
          <Button asChild variant="outline" size="sm">
            <Link to="/dashboard">Back to Dashboard</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (authenticated !== true || !configured) {
    return (
      <div className="flex flex-col h-full min-h-0">
        <CockpitBar />
        <div className="w-full max-w-lg mx-auto space-y-3 p-6">
          <h1 className="text-lg font-bold">Data Ingestion</h1>
          {authenticated === undefined ? (
            <p role="status" className="text-sm text-muted-foreground">Checking operator access…</p>
          ) : !available ? (
            <div className="space-y-2">
              <p role="status" className="text-sm text-muted-foreground">The operator sign-in service is unavailable.</p>
              <Button type="button" variant="outline" onClick={() => void refresh()}>Check again</Button>
            </div>
          ) : !configured ? (
            <p role="status" className="text-sm text-muted-foreground">
              Importing is not configured. Ask an administrator to set the operator passphrase.
            </p>
          ) : (
            <form onSubmit={submitUnlock} className="space-y-3">
              <h2 className="text-sm font-semibold">Unlock importing</h2>
              <label className="block text-sm font-medium" htmlFor="operator-passphrase">Operator passphrase</label>
              <Input id="operator-passphrase" name="passphrase" type="password" autoComplete="current-password" required maxLength={512} disabled={pending} />
              <Button type="submit" disabled={pending}>{pending ? "Unlocking…" : "Unlock"}</Button>
            </form>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full min-h-0">
      <CockpitBar />
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden">
        <div className="p-4 pb-12 space-y-4 max-w-7xl mx-auto w-full">
          <div>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h1 className="text-lg font-bold text-foreground flex items-center gap-2"><Upload className="h-4 w-4" /> Data Ingestion</h1>
              <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => void submitLock()}>
                {pending ? "Locking…" : "Lock importing"}
              </Button>
            </div>
            {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
            <p className="text-xs text-muted-foreground">Two ways to bring data in. There is a real trade-off between speed and trust — pick the path that fits how ready your data is.</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setTab("scan")}
              className={`text-left rounded-lg border p-3  ${tab === "scan" ? "border-primary bg-primary/5" : "border-border "}`}
            >
              <div className="flex items-center gap-2 mb-1">
                <Zap className="h-4 w-4 text-at-risk" />
                <span className="text-sm font-semibold text-foreground">Quick scan</span>
                <span className="ml-auto text-[10px] uppercase tracking-wide text-muted-foreground">Fast · first look</span>
              </div>
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                Drop in any file and get a plain-language summary of what it contains, what climate topics it touches,
                and how you might use it. Good for a quick first review — not a final verified report.
              </p>
            </button>
            <button
              type="button"
              onClick={() => setTab("files")}
              className={`text-left rounded-lg border p-3  ${tab === "files" ? "border-primary bg-primary/5" : "border-border "}`}
            >
              <div className="flex items-center gap-2 mb-1 flex-wrap">
                <ShieldCheck className="h-4 w-4 text-primary" />
                <span className="text-sm font-semibold text-foreground">Data Pipeline</span>
                <span className="ml-auto text-[10px] uppercase tracking-wide text-muted-foreground">Saved to database</span>
              </div>
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                Upload a spreadsheet — policy catalogs get sensible defaults. Clean, download a filtered CSV, or save to the database.
              </p>
            </button>
          </div>

          <div className="mt-1">
            {tab === "files" && (
              <Card><CardContent className="p-3"><FilesIngest /></CardContent></Card>
            )}
            {tab === "scan" && (
              <Card><CardContent className="p-3"><ScanReportIngest /></CardContent></Card>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
