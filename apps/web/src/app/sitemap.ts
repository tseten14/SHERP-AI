import type { MetadataRoute } from "next";
import { publishedProjects } from "@sherpai/content";
import { indexable, siteOrigin } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  if (!indexable) return [];
  return [
    "/",
    "/map",
    "/work",
    "/capabilities",
    "/approach",
    "/privacy",
    "/accessibility",
    "/audiences/development",
    "/audiences/mapping",
    "/audiences/government",
    ...publishedProjects.map(({ slug }) => `/work/${slug}`),
  ].map((path) => ({ url: `${siteOrigin}${path}` }));
}
