export const insights = [
  {
    slug: "why-building-footprints-go-missing",
    title: "Why building footprints go missing",
    date: "2026-11-22",
    summary:
      "A practical method for working out what a gap between two building layers tells you.",
    sections: [
      [
        "Start with the source layer",
        "A footprint layer reflects its imagery dates, building definition and extraction method. Before running a gap check, review the publisher’s documentation and record the snapshot, coverage and any known exclusions. Draw a sample from areas with different building forms and imagery quality.",
      ],
      [
        "Record the candidate separately",
        "Keep candidate outlines in a different layer. Assign each one an ID, source and model version. Compare with the reference, then inspect permitted imagery. Two footprints can overlap imperfectly because of registration or differences in boundary definitions.",
      ],
      [
        "Count decisions as well as polygons",
        "Record accepted, rejected, edited and pending items. For precision, define the denominator as the sampled candidates with a completed adjudication and report how you treated edits and unresolved cases. To estimate recall, independently check a representative area for buildings the candidate pipeline missed.",
      ],
    ],
    source: {
      title: "Microsoft US Building Footprints dataset and evaluation notes",
      href: "https://github.com/microsoft/USBuildingFootprints",
    },
  },
  {
    slug: "reading-energy-policy-targets",
    title: "Reading energy policy targets in national plans",
    date: "2026-11-22",
    summary:
      "How to keep a policy target, a projection and an emissions estimate distinct in a search result.",
    sections: [
      [
        "Keep the original context",
        "Store the document version, section and page alongside each extracted passage. An NDC may state a target relative to a future baseline and list conditional and unconditional actions. Preserve the baseline year, scenario and any conditions wherever the answer appears.",
      ],
      [
        "Trace a claim back to the page",
        "Show the cited passage next to the answer, including a nearby table heading or footnote where it changes the meaning. Ask a reviewer to check whether the evidence supports the answer and whether the document set covers the question.",
      ],
      [
        "Match units and definitions before joining data",
        "Inventory estimates use provider-defined categories, periods and gas bases. A crosswalk should record many-to-one mappings and unresolved sectors. Keep missing values explicit and give projections their own series so a reader can distinguish them from estimates.",
      ],
    ],
    source: {
      title: "Uganda’s updated NDC, September 2022",
      href: "https://unfccc.int/sites/default/files/NDC/2022-09/Updated%20NDC%20_Uganda_2022%20Final.pdf",
    },
  },
] as const;
