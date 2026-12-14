/* Verify UNData parsing and preserve gaps in observed annual series. */
import { describe, expect, it } from "vitest";
import { createUnDataClient, normalizeUnDataObservations, parseMcpResponse } from "./unDataCommons.js";
import { withDemoNationalReports } from "../../config/dashboardDemoReports.js";

describe("UNData MCP integrity", () => {
  it("reads JSON and SSE responses and rejects protocol errors", () => {
    expect(parseMcpResponse('event: message\r\ndata: {"id":2,"result":{"ok":true}}\r\n\r\n', 2)).toEqual({ ok: true });
    expect(parseMcpResponse('{"id":2,"result":{"ok":true}}', 2)).toEqual({ ok: true });
    expect(() => parseMcpResponse('{"id":2,"error":{"message":"failure"}}', 2)).toThrow();
    expect(() => parseMcpResponse('{"id":3,"result":{}}', 2)).toThrow();
  });

  it("keeps source observations without filling missing years or confusing places", () => {
    const payload = { sourceMetadata: { unit: "Percent" }, data: {
      columns: ["date", "value", "observationAbout"],
      rows: [["2025", 11.81, "country/UGA"], ["2020", 12.51, "country/UGA"], ["2025", 90, "country/KEN"], ["2023", null, "country/UGA"], ["2024", Infinity, "country/UGA"]],
    } };
    expect(normalizeUnDataObservations(payload, "country/UGA", 2015, 2025)).toEqual([{ year: 2020, value: 12.51 }, { year: 2025, value: 11.81 }]);
    payload.data.rows.push(["2025", 12, "country/UGA"]);
    expect(() => normalizeUnDataObservations(payload, "country/UGA", 2015, 2025)).toThrow("Ambiguous");
  });

  it("checks discovery, metadata and the source facet before accepting observations", async () => {
    const calls = [];
    const fetchImpl = async (_url, init) => {
      const request = JSON.parse(init.body);
      calls.push(request);
      let result;
      const args = request.params.arguments;
      if (request.method === "initialize") result = { serverInfo: { name: "DC MCP Server" } };
      else if (request.method === "tools/list") result = { tools: ["search_indicators", "get_variable_metadata", "get_observations"].map((name) => ({ name })) };
      else if (request.method === "resources/read") result = { contents: [{ text: "Research playbook" }] };
      else {
        let structuredContent;
        if (request.params.name === "search_indicators") {
          const dcid = args.query.startsWith("forest") ? "undata/sdg/AG_LND_FRST" : "undata/sdg/EG_ACS_ELEC";
          structuredContent = { variables: [{ dcid, placesWithData: ["country/UGA"] }], dcidNameMappings: { "country/UGA": "Uganda" } };
        } else if (request.params.name === "get_variable_metadata") structuredContent = {
          variables: { [args.variable_dcids[0]]: { name: "Test series", facets: [{ id: "facet", provenanceId: "source", properties: { unit: "Percent", observationPeriod: "P1Y" }, scope: { entityCoverage: ["country/UGA"] } }] } },
          provenances: { source: { properties: { source: "United Nations", url: "https://unstats.un.org/sdgs/dataportal" } } },
        };
        else structuredContent = { variable: { dcid: args.variable_dcid }, sourceMetadata: { sourceId: "facet", unit: "Percent", provenanceUrl: "https://unstats.un.org/sdgs/dataportal" }, data: { columns: ["observationAbout", "date", "value"], rows: [["country/UGA", "2025", 11.81]] } };
        result = { structuredContent };
      }
      return { ok: true, text: async () => JSON.stringify({ id: request.id, result }) };
    };
    const client = createUnDataClient({ fetchImpl, now: () => Date.UTC(2026, 9, 20) });
    const [a, b] = await Promise.all([client.getIndicators(), client.getIndicators()]);
    expect(a).toBe(b);
    expect(a.status).toBe("connected");
    expect(a.series).toHaveLength(2);
    expect(calls.filter((request) => request.method === "initialize")).toHaveLength(1);
    expect(calls.findIndex((request) => request.method === "resources/read")).toBeLessThan(calls.findIndex((request) => request.params.name === "search_indicators"));
    for (const request of calls.filter((request) => request.params.name === "get_observations")) expect(request.params.arguments.source_override).toBe("facet");
    await client.getIndicators();
    expect(calls.filter((request) => request.method === "initialize")).toHaveLength(1);
  });

  it("reports an outage without fabricating observations", async () => {
    const client = createUnDataClient({ fetchImpl: async () => { throw new Error("offline"); } });
    const result = await client.getIndicators();
    expect(result.status).toBe("unavailable");
    expect(result.series).toEqual([]);
  });

  it("marks all dummy national reports and preserves the original source panel", () => {
    const panel = { t3: { meta: { targetId: "t3", isValidated: true }, timeseries: [{ year: 2024, value: 2000 }] } };
    const result = withDemoNationalReports(panel, 2015, 2025);
    for (const id of ["t1", "t3"]) {
      expect(result[id].meta.isDemo).toBe(true);
      expect(result[id].meta.isValidated).toBe(false);
      expect(result[id].meta.sourceType).toBe("synthetic");
    }
    expect(panel.t3.meta.isValidated).toBe(true);
    expect(panel.t3.timeseries).toEqual([{ year: 2024, value: 2000 }]);
  });
});
