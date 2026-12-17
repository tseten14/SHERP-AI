/**
 * Screen: what information we have, and what we still need.
 *
 * A plain list. It does not contain measurements.
 */
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { PageFrame } from "@/components/PageFrame";
import { DATA_GROUPS, dataMatches, ourData, type DataGroup } from "@/lib/our-data";
import { Input } from "@/components/ui/input";

export default function OurData() {
  const [params] = useSearchParams();
  const [query, setQuery] = useState(params.get("find") ?? "");
  const items = useMemo(() => ourData(), []);
  const needle = query.trim();

  return (
    <PageFrame
      title="Our data"
      lede="See what information we have, and what we still need."
      note="Names of ministries and outside sources are a starting guess. Each country still has to confirm who owns the data."
    >
        <label className="block text-sm font-medium" htmlFor="data-search">Search</label>
        <Input
          id="data-search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Try forest, jobs, or electricity"
          className="mt-2 h-12 text-base"
        />
        <div className="mt-6 space-y-3">
          {DATA_GROUPS.map((group) => {
            const rows = items
              .filter((item) => item.group === group && dataMatches(item, needle))
              .sort((a, b) => Number(b.have) - Number(a.have) || a.name.localeCompare(b.name));
            if (!rows.length) return null;
            return <DataGroupList key={`${group}-${needle.length > 0 ? "open" : "closed"}`} group={group} rows={rows} searching={needle.length > 0} />;
          })}
          {needle && items.every((item) => !dataMatches(item, needle)) && (
            <p className="text-sm text-muted-foreground">Nothing matches that search.</p>
          )}
        </div>
    </PageFrame>
  );
}

function DataGroupList({
  group,
  rows,
  searching,
}: {
  group: DataGroup;
  rows: { id: number; name: string; holder: string; have: boolean }[];
  searching: boolean;
}) {
  const have = rows.filter((row) => row.have).length;
  return (
    <details open={searching || undefined} className="border-b border-border">
      <summary className="cursor-pointer list-none py-4 [&::-webkit-details-marker]:hidden">
        <span className="block font-display text-lg font-medium">{group}</span>
        <span className="mt-1 block text-sm text-muted-foreground">
          {searching ? `${rows.length} match${rows.length === 1 ? "" : "es"}` : `${have} we have · ${rows.length - have} not yet`}
        </span>
      </summary>
      <ul className="motion-panel border-t border-border">
        {rows.map((row) => (
          <li key={row.id} className="grid gap-1 border-b border-border py-3 last:border-b-0 break-words sm:grid-cols-[1fr_auto] sm:items-baseline">
            <p className="font-medium leading-snug">{row.name}<span className="mt-1 block text-sm font-normal text-muted-foreground sm:mt-0 sm:ml-2 sm:inline">{row.holder}</span></p>
            <p className="text-sm">{row.have ? "We have this" : "Not yet"}</p>
          </li>
        ))}
      </ul>
    </details>
  );
}
