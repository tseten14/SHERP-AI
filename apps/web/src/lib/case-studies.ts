import type { ProjectSlug } from "@sherpai/content";

type CaseStudy = {
  scope: string;
  problem: string;
  method: string;
  review: string;
  output: string;
  limits: string;
  sources: { label: string; description: string; href?: string }[];
};

export const caseStudies: Record<ProjectSlug, CaseStudy> = {
  "molokai-footprints": {
    scope:
      "Research workflow developed for Molokaʻi, Hawaiʻi. The public walkthrough uses fictional geometry.",
    problem:
      "A reference map can omit roof outlines. A second layer of candidates gives reviewers a place to start checking coverage.",
    method:
      "The founder contributed to a mapping workflow that places model-derived outlines alongside reference footprints. The project separates the source layer, candidates and review decisions.",
    review:
      "Reviewers compare candidate shapes with imagery, accept or reject them and edit outlines where the evidence supports an adjustment. A candidate’s absence from a reference layer records a gap between layers.",
    output:
      "The project includes a GIS export workflow. The public preview demonstrates the review sequence and supplies a synthetic decision CSV.",
    limits:
      "A gap between layers gives no independent confirmation that a building exists. Imagery date, obscured roofs, reference-layer vintage and the definition of a building affect review. The project record supplies no public evaluation denominator, so this page publishes no accuracy rate or coverage count.",
    sources: [
      {
        label: "Microsoft US Building Footprints",
        href: "https://github.com/microsoft/USBuildingFootprints",
        description:
          "Publisher reference for machine-generated US building polygons, including Hawaiʻi. The study’s exact snapshot and imagery dates are held from this release.",
      },
      {
        label: "SherpAI sample v1",
        href: "/platform",
        description:
          "Original studio illustration. Local x/y in drawing units; fictional geography, no CRS or observation period. No actual footprint data or imagery is reproduced.",
      },
    ],
  },
  "ndc-data-explorer": {
    scope:
      "Prototype tested with Uganda as a study country. This case focuses on the energy-related evidence in a broader national study.",
    problem:
      "Policy targets and emissions estimates often use different baselines, sectors and scopes. A shared interface can expose those choices before a reader compares values.",
    method:
      "The founder contributed to the prototype and to a reproducible 2024 Uganda national export based on the provider’s emissions API v7. The export collects monthly subsector values at national scale, retains the provider taxonomy and converts tonnes to megatonnes using the 100-year CO₂e basis.",
    review:
      "Read policy targets and projections in the original NDC. Use the provider’s sector and subsector definitions to select energy-related records. Keep inventory estimates, targets and projections in separate series. Preserve unknown values, and compare sector mappings, land-use treatment and period before aligning sources.",
    output:
      "A dashboard prototype for exploring estimates and policy sources, and a versioned export pipeline with saved API inputs and reconciliation checks. This case ships the source links and method description.",
    limits:
      "Estimated emissions and officially submitted policy commitments answer different questions. API v7 identifies the interface, while inventory releases can revise historical values. National subsector totals cannot establish district coverage or track a policy’s impact.",
    sources: [
      {
        label: "Uganda’s updated NDC",
        href: "https://unfccc.int/sites/default/files/NDC/2022-09/Updated%20NDC%20_Uganda_2022%20Final.pdf",
        description:
          "Official policy submission, September 2022. National policy planning for 2020–2030, including projections and commitments.",
      },
      {
        label: "Emissions inventory API v7",
        href: "https://api.climatetrace.org/v7/docs/index.html",
        description:
          "Modeled estimates for Uganda, January–December 2024 in the project export. Field co2e_100yr, source units t CO₂e. The release publishes no data rows.",
      },
      {
        label: "Emissions inventory sector methods",
        href: "https://climatetrace.org/sectors",
        description:
          "Provider definitions for sector and subsector boundaries.",
      },
    ],
  },
  "thermalpredict-ai": {
    scope:
      "Research on paired drone RGB and thermal data. Study geography, survey dates, imagery rights and evaluation coverage are pending publication clearance.",
    problem:
      "RGB imagery is common in drone surveys. This project explores which visual patterns a model can reproduce when thermal sensor data is scarce.",
    method:
      "The founder contributed to a research workflow that predicts a false-color thermal image from RGB input and optional metadata. The evaluation path compares an output with an aligned thermal reference of the same scene.",
    review:
      "The research implementation supports PSNR, SSIM and LPIPS when a measured reference is supplied. These describe image similarity. Temperature error requires a separate evaluation with calibrated measurements and known units.",
    output:
      "An inference and comparison workflow. With a matched reference, it can return image similarity metrics. Published results and example image pairs are held pending clearance.",
    limits:
      "Predicted thermal imagery can resemble observed patterns while differing in actual temperature. The public record does not establish performance across sites, weather conditions or sensors.",
    sources: [
      {
        label: "ThermalPredict AI research implementation",
        description:
          "Project README and inference documentation are the basis for these method descriptions. No image, temperature value, metric or recognition claim is reproduced.",
      },
    ],
  },
  "cv-scan-satellite": {
    scope:
      "Project reference for an imagery segmentation interface. No public study area or dataset is supplied.",
    problem:
      "Segmentation produces shapes that need geographic context before a reviewer can judge them.",
    method:
      "The project description covers a founder-built interface for viewing imagery, submitting scans and inspecting resulting candidate segments.",
    review:
      "A reviewer checks each shape against imagery rights, capture date, visible detail and the intended mapping definition.",
    output:
      "The described tool supports a candidate CSV export. This page publishes the workflow description.",
    limits:
      "Coverage and accuracy depend on the imagery and task. No project imagery, live scans or evaluation figures are published here.",
    sources: [
      {
        label: "Satellite scanning project record",
        description:
          "Workflow description supplied in the studio project brief. Data vintage, rights and evaluation records are pending clearance.",
      },
    ],
  },
  "ann-arbor-footprints": {
    scope:
      "Ann Arbor, Michigan. Workflow in development; no completed study period is published.",
    problem:
      "Moving a footprint review pipeline to a new geography changes the data, access constraints and baseline coverage.",
    method:
      "The founder is adapting the scanning and review workflow for a separate geography and data model.",
    review:
      "Scan status describes processing activity. Candidate decisions record the outcome of inspection. Compare both against the planned review area before describing coverage.",
    output:
      "An integration under development. This page publishes its scope and the checks the workflow requires.",
    limits:
      "Imagery access, capture dates, baseline coverage and local review capacity shape what can be delivered.",
    sources: [
      {
        label: "Ann Arbor workflow project record",
        href: "/tools/a2-footprints",
        description:
          "Open Docs in the A2 workspace for the project geography, review workflow and database architecture.",
      },
    ],
  },
  "traffic-routing": {
    scope:
      "Project reference for traffic analysis and a separate route comparison tool. No public geographic or time window is asserted.",
    problem:
      "A route choice can depend on how the network was mapped, how a router scores it and which scenarios someone adds.",
    method:
      "Project records distinguish road and routing inputs from deterministic sample hazards and scores, and from simulated road closures.",
    review:
      "Document the network vintage, routing profile and scenario assumptions before comparing time or distance. Mark missing coverage and check whether both routes use the same network.",
    output:
      "The reference tools explore routes and offer data export. This page describes the distinction between source inputs and scenarios.",
    limits:
      "Simulated closures, sample hazards and route scores cannot establish real-world travel times or road safety. No routing metrics or performance figures ship.",
    sources: [
      {
        label: "Traffic-GeoAI and route assessment project records",
        description:
          "Local README records describe routing behavior and sample signals. Network snapshot, coverage and redistribution rights are pending clearance.",
      },
    ],
  },
  solartrace: {
    scope:
      "Project reference for US solar arrays and PV lifecycle scenarios. No horizon or dated result is published here.",
    problem:
      "Mapped solar installations, inferred arrays and future retirement tonnage describe different things.",
    method:
      "Project records describe using installation-year cohorts to model PV retirements, alongside an imagery-based array detection and review workflow.",
    review:
      "Before comparing estimates, check source coverage and vintage, installation-year completeness, assumed service life, mass conversion and destination assumptions. Report unknown acceptance policies separately.",
    output:
      "A dashboard and review workflow with modeled PV retirement and flow estimates in the source project. This site publishes the workflow description.",
    limits:
      "Modeled routes and tonnage represent a scenario. Observed shipments and verified facility acceptance require separate evidence.",
    sources: [
      {
        label: "SolarTrace project record",
        description:
          "Local README describes source records, derived indicators and modeled flows. Vintage, horizon, units and rights need approval before publication of values.",
      },
    ],
  },
};
