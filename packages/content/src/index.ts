export type BuyerType = "public-development" | "private-geospatial" | "government-energy";

export type Project = {
  slug: string;
  title: string;
  status: "prototype" | "research" | "in-development" | "capability" | "unpublished";
  summary: string;
  buyers: BuyerType[];
  published: boolean;
};

export const projects: Project[] = [
  { slug: "ndc-data-explorer", title: "Climate policy data explorer", status: "prototype", summary: "A climate policy dashboard with an emissions map, finance module, and citation-grounded policy assistant.", buyers: ["public-development", "government-energy", "private-geospatial"], published: true },
  { slug: "molokai-footprints", title: "Building-footprint gap review", status: "research", summary: "A human-reviewed computer-vision workflow for finding candidate buildings missing from a reference layer.", buyers: ["public-development", "private-geospatial"], published: true },
  { slug: "cv-scan-satellite", title: "Satellite scanning engine", status: "capability", summary: "A mapping interface for image segmentation, review, and GIS export.", buyers: ["public-development", "private-geospatial"], published: true },
  { slug: "ann-arbor-footprints", title: "Ann Arbor footprint workflow", status: "in-development", summary: "A new geography integration of the building detection and review workflow.", buyers: ["public-development", "private-geospatial"], published: true },
  { slug: "thermalpredict-ai", title: "RGB-to-thermal research", status: "research", summary: "A research model that estimates thermal imagery from drone RGB imagery.", buyers: ["government-energy", "private-geospatial"], published: true },
  { slug: "geotraffic-ai", title: "Geotraffic AI", status: "research", summary: "Traffic analytics and route comparisons with simulation limits stated.", buyers: ["private-geospatial"], published: true },
  { slug: "solartrace", title: "SolarTrace", status: "research", summary: "A research dashboard for solar array detection and modeled photovoltaic waste flows.", buyers: ["public-development", "government-energy"], published: true }
];
