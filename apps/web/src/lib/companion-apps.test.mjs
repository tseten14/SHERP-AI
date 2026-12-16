import assert from "node:assert/strict";
import test from "node:test";

process.env.SHERPAI_ENABLE_ANALYSIS ??= "1";
process.env.SHERPAI_DEV_ORIGIN ??= "http://127.0.0.1:3000/";

const { companions, companionUrl, mountedCompanionPath } = await import(
  "./companion-apps.ts"
);

test("integrated mounts preserve each companion entry path", () => {
  const expected = {
    "a2-footprints": "/local-tools/a2-footprints/",
    "cv-scan-satellite": "/local-tools/cv-scan-satellite/",
    "thermalpredict-ai": "/local-tools/thermalpredict-ai/demo",
    "traffic-geoai": "/local-tools/traffic-geoai/traffic/",
    "ndc-data-explorer": "/local-tools/ndc-data-explorer/emissions-map",
    "autonomy-roadmate": "/local-tools/autonomy-roadmate/",
  };
  for (const app of companions) {
    const mount = expected[app.id];
    if (mount === undefined) continue;
    assert.equal(mountedCompanionPath(app), mount, app.id);
  }
  const geoVideo = companions.find((app) => app.id === "geo-video");
  assert.ok(geoVideo);
  assert.equal(mountedCompanionPath(geoVideo), null);
});

test("NDC hosted URLs open the emissions map route", () => {
  const ndc = companions.find((app) => app.id === "ndc-data-explorer");
  assert.ok(ndc);
  assert.equal(
    companionUrl({ ...ndc, url: "https://ndc-data-explorer.vercel.app/" })
      .pathname,
    "/emissions-map",
  );
  assert.equal(
    companionUrl(ndc, { VERCEL: "1", SHERPAI_DEV_ORIGIN: process.env.SHERPAI_DEV_ORIGIN })
      .pathname,
    "/emissions-map",
  );
});