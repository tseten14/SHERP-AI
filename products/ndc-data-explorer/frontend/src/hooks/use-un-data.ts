/* Load the UNData connection status and source observations for the dashboard. */
import { useQuery } from "@tanstack/react-query";
import { readJson } from "@/lib/api-request";
import { resolveApiHost } from "@/lib/api";

export interface UnDataConnection {
  status: "connected" | "degraded" | "unavailable";
  checkedAt: string;
  documentationUrl: string;
  series: { targetId: string; variableId: string; name: string; source: string; sourceUrl: string; timeseries: { year: number; value: number }[] }[];
}
export function useUnData() {
  return useQuery({
    queryKey: ["cockpit", "undata-connection"],
    queryFn: ({ signal }) => readJson<UnDataConnection>(`${resolveApiHost()}/api/v1/data-sources/undata`, { signal }),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}
