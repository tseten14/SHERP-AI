export type BuyerType =
  "public-development" | "private-geospatial" | "government-energy";
export type ProjectStatus =
  | "Prototype"
  | "Research workflow"
  | "Research"
  | "In development"
  | "Project reference";

type Project<Slug extends string = string> = {
  slug: Slug;
  title: string;
  status: ProjectStatus;
  category: string;
  summary: string;
  buyers: readonly BuyerType[];
  published: boolean;
  featured?: boolean;
};

export const projects = [
  {
    slug: "molokai-footprints",
    title: "Building-footprint gap review",
    status: "Research workflow",
    category: "Mapping and review",
    summary:
      "Compare a reference map with model-generated building candidates and record which shapes a reviewer accepts.",
    buyers: ["public-development", "private-geospatial"],
    published: false,
    featured: false,
  },
  {
    slug: "ndc-data-explorer",
    title: "Energy policy data explorer",
    status: "Prototype",
    category: "Energy policy",
    summary:
      "Bring emissions estimates and policy documents into one view with source context beside each layer.",
    buyers: ["public-development", "government-energy", "private-geospatial"],
    published: true,
    featured: true,
  },
  {
    slug: "thermalpredict-ai",
    title: "RGB-to-thermal research",
    status: "Research",
    category: "Remote sensing",
    summary:
      "Explore how to compare thermal images predicted from drone RGB imagery with paired sensor observations.",
    buyers: ["government-energy", "private-geospatial"],
    published: true,
    featured: true,
  },
  {
    slug: "cv-scan-satellite",
    title: "Satellite scanning engine",
    status: "Project reference",
    category: "Image segmentation",
    summary:
      "A mapping interface for image segmentation, candidate review, and export.",
    buyers: ["public-development", "private-geospatial"],
    published: true,
  },
  {
    slug: "ann-arbor-footprints",
    title: "Ann Arbor footprint workflow",
    status: "In development",
    category: "Mapping and review",
    summary:
      "Adapt a building detection and review workflow to a second study area.",
    buyers: ["public-development", "private-geospatial"],
    published: true,
  },
  {
    slug: "traffic-routing",
    title: "Geotraffic AI",
    status: "Project reference",
    category: "Transport",
    summary:
      "Explore the difference between source road data and simulated route comparisons.",
    buyers: ["private-geospatial"],
    published: true,
  },
  {
    slug: "solartrace",
    title: "SolarTrace",
    status: "Project reference",
    category: "Energy and solar",
    summary:
      "Study how source records, imagery-derived candidates, and modeled PV retirement flows can be kept distinct.",
    buyers: ["public-development", "government-energy"],
    published: true,
  },
] as const satisfies readonly Project[];

export type ProjectSlug = (typeof projects)[number]["slug"];
export const publishedProjects: readonly Project<ProjectSlug>[] =
  projects.filter((project) => project.published);
export const featuredProjects = publishedProjects.filter(
  (project) => project.featured,
);
export function getPublishedProject(slug: string) {
  return publishedProjects.find((project) => project.slug === slug);
}
