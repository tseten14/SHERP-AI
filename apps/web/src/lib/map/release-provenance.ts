type Release = {
  sources?: string[];
  built_on?: string;
  osm_timestamp?: string;
  osm_sha256?: string;
  input_sha256?: Record<string, string>;
  height_release?: string;
};

const records: Record<string, [string, string, string, string]> = {
  osm: [
    "OpenStreetMap contributors",
    "mapped",
    "https://www.openstreetmap.org/copyright",
    "Coverage, surveyed dates and tag completeness vary by feature.",
  ],
  ann_arbor_trees: [
    "City of Ann Arbor street trees",
    "inventory",
    "https://data.a2gov.org/@city-of-ann-arbor/street-trees",
    "Public street tree inventory covers a subset of all vegetation.",
  ],
  ann_arbor_parks: [
    "City of Ann Arbor park amenities",
    "inventory",
    "https://data.a2gov.org/@city-of-ann-arbor/park-amenities",
    "Park assets represent the published inventory snapshot.",
  ],
  epa_frs: [
    "US EPA Facility Registry Service",
    "inventory",
    "https://www.epa.gov/frs",
    "Reported facility coordinates can be representative points.",
  ],
  usgs_3dep: [
    "USGS 3DEP lidar",
    "derived",
    "https://www.usgs.gov/3d-elevation-program",
    "Only covered buildings with qualifying lidar returns receive derived heights.",
  ],
};

export function releaseProvenance(release: Release) {
  return (release.sources ?? []).map((id) => {
    const [publisher, kind, url, limitations] = records[id] ?? [
      id,
      "unclassified",
      null,
      "Source-specific accuracy is unassessed.",
    ];
    return {
      id,
      publisher,
      kind,
      url,
      limitations,
      coordinateReference: "WGS 84 longitude, latitude (OGC:CRS84)",
      builtOn: release.built_on ?? null,
      sourceSnapshot: id === "osm" ? (release.osm_timestamp ?? null) : null,
      sourceDigest:
        id === "osm"
          ? (release.osm_sha256 ?? null)
          : (release.input_sha256?.[id] ?? null),
      heightRelease:
        id === "usgs_3dep" ? (release.height_release ?? null) : null,
      acquisitionDate: null,
      horizontalAccuracyMeters: null,
      spatialResolutionMeters: null,
      confidence: null,
      positionalValidation:
        "No independent positional evaluation recorded in this manifest.",
    };
  });
}
