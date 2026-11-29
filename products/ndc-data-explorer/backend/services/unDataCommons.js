/** Read-only UN System Data Commons MCP client. No credentials or invented observations. */
export const UNDATA_MCP_URL = "https://unsd-datacommons.gcp.un-icc.cloud/mcp";
export const UNDATA_GUIDE_URL = "https://projects.officialstatistics.org/undata2/undatacommons-mcp/what-the-server-does/";
const PROTOCOL = "2025-06-18";
const RESEARCH_PLAYBOOK = "skill://data-commons-researcher/SKILL.md";
// Selected from live discovery on 2026-10-20; each refresh verifies them again.
const SERIES = [
  { targetId: "t2", query: "forest area proportion total land area", variable: "undata/sdg/AG_LND_FRST" },
  { targetId: "t10", query: "access electricity proportion population", variable: "undata/sdg/EG_ACS_ELEC" },
];

export function parseMcpResponse(raw, id) {
  const messages = raw.trimStart().startsWith("{")
    ? [JSON.parse(raw)]
    : raw.split(/\r?\n\r?\n/).flatMap((event) => {
      const data = event.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trimStart()).join("\n");
      return data ? [JSON.parse(data)] : [];
    });
  const message = messages.find((item) => item.id === id);
  if (!message || message.error) throw new Error("UNData MCP request failed");
  return message.result;
}

function toolPayload(result) {
  if (result?.isError) throw new Error("UNData tool returned an error");
  const payload = result?.structuredContent ?? JSON.parse(result?.content?.find((c) => c.type === "text")?.text ?? "null");
  if (!payload || (payload.status && payload.status !== "SUCCESS")) throw new Error("Invalid UNData tool response");
  return payload;
}

export function normalizeUnDataObservations(payload, place, since, to) {
  const columns = payload.data?.columns ?? [];
  const [entityIndex, dateIndex, valueIndex] = ["observationAbout", "date", "value"].map((name) => columns.indexOf(name));
  if ([entityIndex, dateIndex, valueIndex].some((index) => index < 0)) throw new Error("Missing UNData observation columns");
  if (payload.sourceMetadata?.unit !== "Percent") throw new Error("Unexpected UNData unit");
  const points = new Map();
  for (const row of payload.data.rows ?? []) {
    if (row[entityIndex] !== place || !/^\d{4}$/.test(String(row[dateIndex]))) continue;
    const year = Number(row[dateIndex]);
    const value = row[valueIndex];
    if (year < since || year > to || typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100) continue;
    if (points.has(year) && points.get(year) !== value) throw new Error("Ambiguous UNData observation year");
    points.set(year, value);
  }
  if (!points.size) throw new Error("No UNData observations for Uganda in this period");
  return [...points].sort(([a], [b]) => a - b).map(([year, value]) => ({ year, value }));
}

export function createUnDataClient({ fetchImpl = fetch, now = () => Date.now() } = {}) {
  let cached;
  let expires = 0;
  let pending;
  let requestId = 0;
  async function rpc(method, params = {}) {
    const id = ++requestId;
    const response = await fetchImpl(UNDATA_MCP_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": PROTOCOL },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) throw new Error(`UNData MCP HTTP ${response.status}`);
    const raw = await response.text();
    if (raw.length > 2_000_000) throw new Error("UNData response too large");
    return parseMcpResponse(raw, id);
  }
  const callTool = async (name, args) => toolPayload(await rpc("tools/call", { name, arguments: args }));
  async function retrieve(spec, since, to) {
    const search = await callTool("search_indicators", { query: spec.query, places: ["Uganda"], include_topics: false, per_search_limit: 10 });
    const variable = search.variables?.find((item) => item.dcid === spec.variable);
    const place = variable?.placesWithData?.find((dcid) => search.dcidNameMappings?.[dcid] === "Uganda");
    if (!place) throw new Error("UNData discovery did not confirm this Uganda series");
    const metadata = await callTool("get_variable_metadata", { variable_dcids: [variable.dcid], entity_dcids: [place] });
    const info = metadata.variables?.[variable.dcid];
    const facets = info?.facets?.filter((facet) => facet.properties?.unit === "Percent" && facet.properties?.observationPeriod === "P1Y" && facet.scope?.entityCoverage?.includes(place));
    if (facets?.length !== 1) throw new Error("UNData requires an unambiguous annual percentage source");
    const facet = facets[0];
    const provenance = metadata.provenances?.[facet.provenanceId]?.properties;
    if (!provenance?.source || !/^https:\/\//.test(provenance.url ?? "")) throw new Error("UNData provenance is missing");
    const observations = await callTool("get_observations", { variable_dcid: variable.dcid, place_dcid: place, source_override: facet.id, date: "range", date_range_start: String(since), date_range_end: String(to) });
    if (observations.variable?.dcid !== variable.dcid || observations.sourceMetadata?.sourceId !== facet.id || observations.sourceMetadata?.provenanceUrl !== provenance.url) throw new Error("UNData observation source does not match the assessed series");
    return {
      targetId: spec.targetId, variableId: variable.dcid, placeId: place,
      name: info.name, unit: "Percent", source: provenance.source,
      sourceUrl: provenance.url, sourceId: facet.id,
      timeseries: normalizeUnDataObservations(observations, place, since, to),
    };
  }
  async function refresh() {
    const checkedAt = new Date(now()).toISOString();
    const base = { name: "UNData Commons", endpoint: UNDATA_MCP_URL, documentationUrl: UNDATA_GUIDE_URL, checkedAt, geography: "Uganda · national", series: [], errors: [] };
    try {
      const initialized = await rpc("initialize", { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: "ndc-data-explorer", version: "1.0.0" } });
      const tools = await rpc("tools/list");
      if (!["search_indicators", "get_variable_metadata", "get_observations"].every((name) => tools.tools?.some((tool) => tool.name === name))) throw new Error("Required UNData tools unavailable");
      const resource = await rpc("resources/read", { uri: RESEARCH_PLAYBOOK });
      if (!resource.contents?.some((item) => item.text?.length)) throw new Error("UNData research playbook unavailable");
      const to = new Date(now()).getUTCFullYear() - 1;
      const results = await Promise.allSettled(SERIES.map((spec) => retrieve(spec, 2015, to)));
      const series = results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
      const errors = results.flatMap((result, index) => result.status === "rejected" ? [{ targetId: SERIES[index].targetId, message: "Live observations unavailable; existing reported data retained." }] : []);
      return { ...base, status: series.length === SERIES.length ? "connected" : "degraded", server: initialized.serverInfo, series, errors };
    } catch {
      return { ...base, status: "unavailable", errors: [{ message: "UNData MCP is unavailable; existing reported data retained." }] };
    }
  }
  return {
    async getIndicators() {
      if (cached && now() < expires) return cached;
      if (!pending) pending = refresh().then((result) => {
        cached = result;
        expires = now() + (result.status === "connected" ? 3_600_000 : 60_000);
        return result;
      }).finally(() => { pending = undefined; });
      return pending;
    },
  };
}

export const unDataCommons = createUnDataClient();
