import assert from "node:assert/strict";
import test from "node:test";

process.env.VERCEL = "1";
delete process.env.SHERPAI_ENABLE_ANALYSIS;
delete process.env.NEXT_PUBLIC_ANALYSIS_TOOLS;
delete process.env.NEXT_PUBLIC_THERMALPREDICT_URL;
delete process.env.NEXT_PUBLIC_TRAFFIC_GEOAI_URL;
delete process.env.NEXT_PUBLIC_AUTONOMY_ROADMATE_URL;
delete process.env.NEXT_PUBLIC_NDC_EXPLORER_URL;

const { companions, companionUrl } = await import("./companion-apps.ts");

test("the hosted workspace lists analysis tools that do not use SAM", () => {
  const ids = companions.map((app) => app.id);
  assert.deepEqual(ids, [
    "thermalpredict-ai",
    "traffic-geoai",
    "ndc-data-explorer",
    "autonomy-roadmate",
  ]);
  for (const id of ["a2-footprints", "cv-scan-satellite", "geo-video"]) {
    assert.equal(ids.includes(id), false);
  }
  const emissions = companions.find((app) => app.id === "ndc-data-explorer");
  assert.equal(companionUrl(emissions).pathname, "/emissions-map");
  for (const app of companions) {
    const url = companionUrl(app);
    assert.equal(url.protocol, "https:");
    assert.equal(["localhost", "127.0.0.1"].includes(url.hostname), false);
  }
});
